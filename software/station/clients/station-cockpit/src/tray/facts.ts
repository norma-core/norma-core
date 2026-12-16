/**
 * A site as the tray tells it, read from the console: its connection, its
 * buses, Motion, and whether its servos are moving. Read each time the tray
 * looks, which is twice a second; nothing here is kept.
 */
import { busesOf } from '../bench/motion.ts';
import type { StationFacts } from '../bench/facts.ts';
import type { SiteModel } from '../console/site.svelte.ts';
import type { SiteFacts } from './view.ts';

/** How fast a servo turns, in its own units, before it is taken to be moving: the motion guard's word for it. */
const TURNING = 10;

/** Whether a station's servos are turning under their own torque: driven, by the console or by something else (a leader arm). A servo moved by hand has its torque off. */
export function turningOf(facts: StationFacts): boolean {
  return busesOf(facts).some((bus) => bus.motors.some((motor) => motor.live !== null && motor.live.torque && (motor.live.moving || Math.abs(motor.live.velocity) > TURNING)));
}

export function siteFacts(site: SiteModel, running: ReadonlySet<string>): SiteFacts {
  const word = site.statusInput().word;
  const connected = word === 'live' || word === 'paused' || word === 'waiting';
  const facts = site.session.bench.facts;
  const dogzillas = site.session.bench.resolved.robots.filter((robot) => robot.dogzilla !== null).map((robot) => robot.label);
  return {
    id: site.id,
    label: site.label || site.id,
    connected,
    word,
    buses: busesOf(facts).map((bus) => bus.motors.length),
    ...(dogzillas.length > 0 ? { dogzillas } : {}),
    allowed: site.motionAllowed,
    moving: running.has(site.id) ? 'console' : connected && turningOf(facts) ? 'station' : null,
  };
}
