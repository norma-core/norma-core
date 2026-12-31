//! Tests of the check model (`check.rs`, `geometry.rs`).

use super::check::CheckConfig;
use super::geometry::*;
use super::world::{supply_profiles, Rng, World};
use crate::auto_calibrate::elrobot_model::*;

fn check_world(profile: usize, seed: u64, cfg: CheckConfig) -> World {
    let mut world = World::new(supply_profiles()[profile].clone(), seed);
    world.enable_check(cfg, seed);
    world
}

#[test]
fn check_geometry_matches_the_kinematic_model() {
    for variant in [ArmVariant::Follower, ArmVariant::Leader] {
        let g = arm_geom(variant);
        let m = ArmModel::new(variant);
        // The base stands on the table plane z = 0.
        assert!(
            g.bodies[0].min_z.abs() < 0.0005,
            "base bottom at {}",
            g.bodies[0].min_z
        );
        for (b, body) in g.bodies.iter().enumerate() {
            assert!(
                !body.spheres.is_empty() && !body.hull.is_empty(),
                "{:?} body {} has no shape",
                variant,
                b
            );
            assert!(
                (body.urdf_mass - m.bodies[b].mass).abs() < 1e-4,
                "{:?} body {} mass",
                variant,
                b
            );
            // (The model puts the leader trigger's centre of mass on its axis.)
            if !(variant == ArmVariant::Leader && b == 8) {
                let d = norm(sub(body.urdf_com, m.bodies[b].com));
                assert!(
                    d < 0.001,
                    "{:?} body {} centre of mass is {} m off",
                    variant,
                    b,
                    d
                );
            }
            for (i, row) in body.inertia.iter().enumerate() {
                assert!(row[i] >= 0.0);
            }
        }
    }
}

#[test]
fn check_gravity_torques_match_the_kinematic_model() {
    // Rigid gears, nominal masses: the static gravity torques of the rigid-body dynamics
    // must be the ones of `elrobot_model::gravity_torques`.
    for (profile, seed) in [(0, 11), (1, 12)] {
        let world = check_world(profile, seed, CheckConfig::ideal());
        let c = world.check.as_ref().unwrap();
        let mut rng = Rng(seed);
        for _ in 0..50 {
            let mut q = [0.0; JOINTS];
            for (i, v) in q.iter_mut().enumerate() {
                *v = rng.range(world.model.joints[i].lower, world.model.joints[i].upper);
            }
            let d = c.dynamics(&world.model, &world.model.fk(&q), &[0.0; JOINTS]);
            let expected = world.model.gravity_torques(&q);
            for i in 0..JOINTS {
                assert!(
                    (d.gravity[i] - expected[i]).abs() < 1e-9,
                    "joint {}: {} vs {}",
                    i + 1,
                    d.gravity[i],
                    expected[i]
                );
                assert!(d.coriolis[i].abs() < 1e-12);
                for j in 0..JOINTS {
                    assert!((d.mass[i][j] - d.mass[j][i]).abs() < 1e-12);
                }
                assert!(d.mass[i][i] > 0.0);
            }
        }
    }
}

#[test]
fn check_held_arm_carries_gravity_through_the_gear() {
    // Rigid gears, no friction: at rest the gear torque on every link is minus gravity.
    let mut cfg = CheckConfig::ideal();
    cfg.friction = false;
    let mut world = check_world(0, 2, cfg);
    for i in 0..JOINTS {
        world.hold_here(i);
    }
    world.advance(3.0);
    assert!(world.metrics.fell.is_none());
    let expected = world.model.gravity_torques(&world.q);
    let c = world.check.as_ref().unwrap();
    for i in 0..JOINTS {
        assert!(
            (c.spring_torque[i] + expected[i]).abs() < 0.003 + 0.02 * expected[i].abs(),
            "joint {}: gear {} gravity {}",
            i + 1,
            c.spring_torque[i],
            expected[i]
        );
    }
}

#[test]
fn check_held_arm_stays_and_shows_gravity_in_the_load() {
    let mut world = check_world(0, 2, CheckConfig::full());
    for i in 0..JOINTS {
        world.hold_here(i);
    }
    world.advance(2.0);
    assert!(world.metrics.fell.is_none());
    assert!(world.q[3].abs() < 0.06, "forearm sagged to {}", world.q[3]);
    assert!(world.servos[3].duty.abs() > 0.05);
    assert!(world.servos[0].duty.abs() < 0.03);
    // The encoder is on the motor side: it differs from the link by play and wind-up only.
    let c = world.check.as_ref().unwrap();
    for i in 0..JOINTS {
        let gap = (world.theta[i] - world.q[i]).abs();
        assert!(
            gap <= c.backlash_half[i] + 1.0 / c.gear_k[i] + 1e-6,
            "joint {} gap {}",
            i + 1,
            gap
        );
    }
    // Present Load of motor 4 shows the duty (see `present_load`), within the read noise.
    world.sample_registers(3);
    let reg = crate::protocol::RamRegister::PresentLoad.address() as usize;
    let raw = u16::from_le_bytes([world.servos[3].reg[reg], world.servos[3].reg[reg + 1]]);
    let load = crate::auto_calibrate::elrobot_any_pose::present_load(raw) as f64;
    assert!(
        (load - world.servos[3].duty * 1000.0).abs() < 40.0,
        "load {} duty {}",
        load,
        world.servos[3].duty
    );
}

#[test]
fn check_free_arm_falls_and_comes_to_rest_on_the_table() {
    let mut world = check_world(0, 1, CheckConfig::full());
    world.advance(2.0);
    assert!(world.metrics.fell.is_some(), "a free arm must fall");
    for _ in 0..20 {
        if world.at_rest() {
            break;
        }
        world.advance(0.5);
    }
    assert!(world.at_rest(), "still moving: {:?}", world.qd);
    let model = world.model.clone();
    let q = world.q;
    let (table, pairs) = world.check.as_mut().unwrap().overlaps(&model, &q);
    assert!(table > 0.0, "the arm must lie on the table");
    assert!(table < 0.002, "sunk {} m into the table", table);
    assert!(
        pairs.iter().all(|p| p.2 < 0.002),
        "parts inside each other: {:?}",
        pairs
    );
    // Sticking friction: a lying arm does not creep.
    world.advance(5.0);
    for i in 0..JOINTS {
        assert!(
            (world.q[i] - q[i]).abs() < 1e-3,
            "joint {} crept by {}",
            i + 1,
            world.q[i] - q[i]
        );
    }
}

#[test]
fn check_energy_is_conserved_without_friction() {
    // No friction, damping, contacts or stops, motors off: a swinging arm keeps its energy.
    let cfg = CheckConfig {
        friction: false,
        contacts: false,
        stops: false,
        ..CheckConfig::ideal()
    };
    let mut world = check_world(0, 5, cfg);
    world.q = [0.3, 0.9, -0.4, 0.5, 0.2, -0.3, 0.1, 0.4];
    world.theta = world.q;
    let start = world.check_energy();
    let mut drift: f64 = 0.0;
    for _ in 0..20 {
        world.advance(0.1);
        drift = drift.max((world.check_energy() - start).abs());
    }
    let moved: f64 = world.qd.iter().map(|v| v.abs()).sum();
    assert!(moved > 0.5, "the arm should be swinging: {:?}", world.qd);
    // Scale: the potential energy of the arm spans about 1 J.
    assert!(
        drift < 0.02,
        "energy drifted by {} J (start {} J)",
        drift,
        start
    );
}

#[test]
fn check_table_friction_sticks_then_slides() {
    // The arm lies on the table; motor 1 (base yaw) is switched on and told to turn. With a
    // weak torque limit the friction of the table holds the arm, with full torque it slides.
    let mut world = check_world(
        0,
        4,
        CheckConfig {
            spread: false,
            bus_faults: false,
            ..CheckConfig::full()
        },
    );
    world.q = [0.0, 1.45, 0.3, 0.2, 0.0, 0.0, 0.0, 0.0];
    world.theta = world.q;
    world.advance(4.0);
    assert!(world.at_rest());
    let lying = world.q[0];
    let goal = crate::protocol::RamRegister::GoalPosition.address();
    let limit = crate::protocol::RamRegister::TorqueLimit.address();
    world.hold_here(0);
    let target = (world.displayed(0) + 300.0).rem_euclid(4096.0) as u16;
    world.poke16(0, limit, 30);
    world.poke16(0, goal, target);
    world.advance(2.0);
    let held = (world.q[0] - lying).abs();
    world.poke16(0, limit, 1000);
    world.advance(2.0);
    let slid = (world.q[0] - lying).abs();
    assert!(held < 0.02, "the arm slid with 3 % torque: {}", held);
    assert!(
        slid > 0.2,
        "the arm did not slide with full torque: {}",
        slid
    );
}

/// Prints how the mesh shapes compare with the capsules of the kinematic model.
#[test]
#[ignore]
fn check_overlap_report() {
    for (variant, profile) in [(ArmVariant::Follower, 0), (ArmVariant::Leader, 1)] {
        let g = arm_geom(variant);
        let total: usize = g.bodies.iter().map(|b| b.spheres.len()).sum();
        println!("{:?}: {} spheres", variant, total);
        let mut world = check_world(profile, 1, CheckConfig::ideal());
        let model = world.model.clone();
        let c = world.check.as_mut().unwrap();
        let (t, pairs) = c.overlaps(&model, &[0.0; JOINTS]);
        println!("  zero pose: table {:.4} pairs {:?}", t, pairs);
        let mut rng = Rng(7);
        let mut worst: std::collections::BTreeMap<(usize, usize), (f64, usize)> =
            Default::default();
        let (mut n, mut table_n, mut table_worst) = (0, 0, 0.0f64);
        while n < 4000 {
            let mut q = [0.0; JOINTS];
            for (i, v) in q.iter_mut().enumerate() {
                let jd = &model.joints[i];
                *v = rng.range(jd.lower + 0.03, jd.upper - 0.03);
            }
            if model.clearance(&q) <= 0.003 {
                continue;
            }
            n += 1;
            let (t, pairs) = c.overlaps(&model, &q);
            if t > 0.0005 {
                table_n += 1;
                table_worst = table_worst.max(t);
            }
            for (a, b, pen) in pairs {
                if pen > 0.0005 {
                    let e = worst.entry((a, b)).or_default();
                    e.0 = e.0.max(pen);
                    e.1 += 1;
                }
            }
        }
        println!(
            "  capsule-clear random poses: {} of {} overlap the table (worst {:.4})",
            table_n, n, table_worst
        );
        for ((a, b), (pen, count)) in worst {
            println!("  pair {}-{}: {} poses, worst {:.4}", a, b, count, pen);
        }
    }
}
