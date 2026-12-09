// The web viewer's device configurations: how many servos each robot has, the
// joints its servos drive, where its description is, and how it stands. They
// are re-exported here so that the repository keeps one description of each
// robot. The types are written out in devices.d.mts: the configurations are
// typed against the viewer's own modules, which this package does not have.
export {
  ELROBOT_MOTOR_COUNT,
  elrobotBasePos,
  elrobotBaseRpy,
  elrobotFollowerJointNames,
  resolveElrobotJointNames,
  resolveElrobotUrdfPath,
} from '../../../station-viewer/src/devices/elrobot/config.ts';
export { SO101_MOTOR_COUNT, so101BasePos, so101BaseRpy, so101JointNames, resolveSo101UrdfPath } from '../../../station-viewer/src/devices/so101/config.ts';
