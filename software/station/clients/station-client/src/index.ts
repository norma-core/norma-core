/**
 * @normacore/station-client
 *
 * A headless TypeScript client for NormaCore station. It speaks the NormFS
 * WebSocket protocol that every station serves, so the same code works against
 * a station on this machine or one on a robot across the network. It has no
 * dependency on the DOM or Node, and runs on the main thread, in a Web Worker
 * and in tests alike.
 */

export { Emitter, type Unsubscribe } from './emitter.js';
export {
  bytesToId,
  idToBytes,
  idToNumber,
  idToUintN,
  longToBigint,
  sameBytes,
} from './ids.js';
export {
  Transport,
  browserSocketFactory,
  type SocketFactory,
  type SocketLike,
  type TransportEvents,
  type TransportStatus,
} from './transport.js';
export {
  CLIENT_VERSION,
  NormFsClient,
  NormFsError,
  ReadStream,
  encodeClientRequest,
  normFsErrorCode,
  type NormFsErrorCode,
  type ReadEntry,
  type ReadEvents,
  type ReadRequest,
} from './normfs.js';
export { TimeSync, type TimeSyncState } from './time-sync.js';
export { decodeQueueData, isNormvlaQueue, type DecodeOptions, type Decoded } from './decoders.js';
export { leaveOut, type LeftOut } from './fields.js';
export {
  BULK_QUEUE_TYPES,
  parseFrame,
  type Frame,
  type FrameEntry,
  type ParseFrameOptions,
} from './frame.js';
export { extractSignals, pickSignal, type ExtractOptions, type Signal } from './signals.js';
export {
  renderThermalFrame,
  y16Plane,
  sensorSize,
  DEFAULT_SENSOR,
  THERMAL_PALETTES,
  type SensorSize,
  type ThermalFrameData,
  type ThermalPalette,
  type ThermalRenderResult,
} from './thermal/frame.js';
export {
  ThermalStream,
  type ThermalDevice,
  type ThermalEvents,
  type ThermalFrameEvent,
  type ThermalOptions,
  type ThermalState,
  type ThermalStatus,
  type ThermalTimings,
} from './thermal/stream.js';
export {
  INFERENCE_STATES_QUEUE,
  LiveFeed,
  type LiveEvents,
  type LiveOptions,
} from './live.js';
export {
  STARTUPS_QUEUE,
  History,
  type IndexEntry,
  type QueuePointer,
  type StartupMarker,
} from './history.js';
export {
  InvalidStationAddress,
  isMeshInvite,
  parseStationAddress,
  toWebUrl,
  type StationEndpoint,
} from './url.js';
export {
  StationClient,
  type StationClientOptions,
  type StationEvents,
  type StationProblem,
  type StationProblemKind,
  type StationStats,
  type StationStatus,
} from './client.js';
export {
  CameraStream,
  isVp8Envelope,
  keyframeOf,
  webCodecsVp8,
  type CameraEvents,
  type CameraFrame,
  type CameraInfo,
  type CameraOptions,
  type CameraState,
  type CameraStatus,
  type CameraTimings,
  type ChainDecoder,
  type DecoderApi,
  type Picture,
} from './camera.js';
export {
  CAPTURE_COMMANDS_TAKEN_QUEUE,
  CAPTURE_EVENTS_QUEUE,
  captureCommandPack,
  captureFormatOf,
  captureFormatSaid,
  readCaptureCommand,
  readCaptureEntry,
  sameCaptureFormat,
  type CaptureAsked,
  type CaptureCommandTaken,
  type CaptureEntry,
  type CaptureEntryKind,
  type CaptureFormat,
  type CaptureMode,
} from './capture.js';
export {
  kinematicsModels,
  kinematicsPack,
  kinematicsQueues,
  poseKinematics,
  readKinematicsModels,
  solveKinematics,
  type KinematicsAsked,
  type KinematicsAvoid,
  type KinematicsJoint,
  type KinematicsModel,
  type KinematicsOutcome,
  type KinematicsPoseAsked,
  type KinematicsQueues,
  type KinematicsResult,
  type KinematicsStation,
  type KinematicsStatus,
  type KinematicsTiming,
} from './kinematics.js';
export { commands, drivers, frame, inference, normfs, startups, usbvideo } from './proto/proto.js';
// Payload messages, for anything that has to encode what a station records. The mock station does.
export { hikmicro, ina226, kinematics, normvla, st3215, sysinfo, wifi_lamp, yahboom_dogzilla_lite } from './proto/proto.js';
