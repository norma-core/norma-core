# Fin Ray fingers for the norma-core parallel jaw gripper (ElRobot / SO-101)

## Files

| File | Material | Qty | Notes |
|---|---|---|---|
| [`Jaw_FinRay_Mount_PLA.stl`](../STL/finray/Jaw_FinRay_Mount_PLA.stl) | PLA | 2 | Original jaw, unchanged above the finger; finger replaced by a socket |
| [`FinRay_Finger_TPU_standard.stl`](../STL/finray/FinRay_Finger_TPU_standard.stl) | TPU 95A | 2 | Default. Already in print orientation (flat side down) |
| [`FinRay_Finger_TPU_stiff.stl`](../STL/finray/FinRay_Finger_TPU_stiff.stl) | TPU 95A | 2 | Thicker walls. Use if the standard one is too floppy |
| [`STEP/finray/*.step`](../STEP/finray) | - | - | Same parts for editing in Fusion/Onshape |

Hardware: 4x M3 screws, **8 or 10 mm long** (socket or button head), and 4x M3 hex nuts (5.5 mm across flats).
**Do not use M3x12 or longer.** The tip would come out through the gripping face. If you only have 12 mm screws, put 2 mm of washers under each head.

## What was kept identical (verified in CAD against the official assembly)

- Everything above the old finger is unchanged: the carriage, the rack, the rails and the logo. The volume above Z = 43.1 matches the original exactly.
- The gripping face is in the same plane as the original finger face. Fully closed, the two fingers touch at exactly the same jaw position as before, so the motor calibration range is unchanged.
- The fingertip is at the same height (same table clearance, same tool point).
- No new collisions anywhere in the travel. I checked fully open, half closed and fully closed against the base, gear, camera mounts and the other jaw, and the overlaps are identical to the original part's.
- Both jaws use the same part, as in the original design.

## Printing

**PLA jaw:** use the official jaw settings. That means 0.2 mm layers, **6 walls**, 15% infill, auto tree supports and an outer brim. The orientation is the same as the official file: the socket sits on the bed with its opening down. The pocket roof is a 45 degree gable, so no support is needed inside it. The screw holes are teardrop-shaped.

**TPU finger:** TPU 95A, 0.2 mm layers, **100% infill** (the part is only 4 cm3), 20-25 mm/s, little or no retraction, fan about 50%, no supports. Print it in the orientation given: the flat side down, the ribs vertical, and the small crush ribs on top. A direct-drive extruder is strongly preferred. Dry the TPU if it pops or strings.

## Assembly

1. Before removing the old jaws, set the gripper fully open, disable torque, and mark the gear and both racks.
2. Swap the old jaws for the new PLA jaws, putting them back at the marked tooth position. Check that both jaws are the same distance from the centre.
3. Drop one M3 nut into each slot at the top of the TPU tongue. The nut sits on a corner and cannot spin.
4. With the tongue pointing up, push the finger into the socket until the TPU foot sits flat against the socket rim. The fit is snug on purpose: small crush ribs take up printer tolerance. If it is far too tight, shave the crush ribs with a knife. If it is loose, put a layer of tape on the front of the tongue.
5. Insert the screws from the back of the socket and tighten until **snug**. Too tight squeezes the TPU and does not help.
6. With torque off, move the jaws by hand through the full range. The fingers should meet flat in the middle when closed.
7. With a low torque limit, open and close slowly, re-run the gripper calibration, then restore the torque limit.

## Things to know

- **Fully closed:** the TPU faces touch over their full length, just like the old PLA fingers did. If the servo hums when fully closed with nothing in the jaws, set the closed limit a little more open.
- **Thin flat objects:** the tip is 2 mm thick with a straight front face, so you can still pinch flat objects off the table.
- **Simulation:** the URDF in `hardware/elrobot/simulation` still uses the old jaw meshes. Teleop is not affected. Update the mesh if you plan grasps in simulation.
- **Datasets:** record demonstrations after the swap. The camera sees different fingers now.
- **Tuning:** if the standard finger is too soft, try the stiff variant (thicker walls and ribs).
