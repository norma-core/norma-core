// The web viewer's device configurations, which give each robot's motor order.
// They are re-exported here so that the sample station has no copy of them. The
// types are written out in viewer-devices.d.mts: the configurations are typed
// against the viewer's own modules, which this package does not have.
export { elrobotFollowerJointNames } from '../../station-viewer/src/devices/elrobot/config.ts';
export { so101JointNames } from '../../station-viewer/src/devices/so101/config.ts';
