import {
  airgradient_open_air_o_1pst,
  arduino_nicla_sense_env,
  arduino_nicla_sense_me,
  dmesg,
  drivers,
  hikmicro,
  ina226,
  motors_mirroring,
  normfs,
  normvla,
  pwm_output,
  st3215,
  sysinfo,
  usbvideo,
  vesc_trampa,
  victron_smartsolar_mppt,
  wifi_lamp,
  yahboom_dogzilla_lite,
} from './proto/proto.js';
import { leaveOut, type LeftOut } from './fields.js';

/** A decoded queue payload. The shape depends on the queue; see the .proto files. */
export type Decoded = object;

/** What a decoding leaves out: parts of a payload that are large, and that a reader has no use for. */
export interface DecodeOptions {
  /**
   * Read the system entry's list of processes and of users (`EnvelopeData.processes`,
   * `users`). They are left out unless asked for: on a real station the two are
   * hundreds of messages with names and command lines, most of the entry's bytes
   * and nine tenths of the work of decoding it, in every frame and in every
   * sample of history, and no signal of a console's comes from them.
   */
  systemLists?: boolean;
}

/** Fields of the system entry left out unless asked for (`sysinfo.proto`): under `Envelope.data` (10), `users` (10) and `processes` (15). */
const SYSTEM_LISTS: LeftOut = new Map([[10, new Map([[10, null], [15, null]])]]);

/** The arm's inference queue. The station names it this, or the same under a prefix: `/<hash>/inference/normvla`. */
const NORMVLA_QUEUE = 'inference/normvla';

/** True for a queue that carries inference frames (`normvla.Frame`): one set of joints for one robot. */
export function isNormvlaQueue(queueId: string): boolean {
  return queueId === NORMVLA_QUEUE || queueId.endsWith(`/${NORMVLA_QUEUE}`);
}

/** Decodes one queue entry, leaving out what the options leave out. Throws when the payload does not match its queue type. */
export function decodeQueueData(
  queueId: string,
  type: drivers.QueueDataType,
  data: Uint8Array,
  options: DecodeOptions = {},
): Decoded {
  switch (type) {
    case drivers.QueueDataType.QDT_ST3215_INFERENCE:
      return st3215.InferenceState.decode(data);
    case drivers.QueueDataType.QDT_ST3215_SERIAL_TX:
      return st3215.TxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_ST3215_SERIAL_RX:
      return st3215.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_ST3215_META:
      return st3215.MetaEnvelope.decode(data);
    case drivers.QueueDataType.QDT_VESC_TRAMPA_INFERENCE:
      return vesc_trampa.InferenceState.decode(data);
    case drivers.QueueDataType.QDT_VESC_TRAMPA_SERIAL_RX:
      return vesc_trampa.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_VESC_TRAMPA_SERIAL_TX:
      return vesc_trampa.TxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_USB_VIDEO_TX:
      return usbvideo.TxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_USB_VIDEO_RX:
      return usbvideo.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_HIKMICRO_THERMAL:
      return hikmicro.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_MOTOR_MIRRORING_RX:
      return motors_mirroring.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_NORMFS_CONNECTIONS:
      return normfs.connections.Event.decode(data);
    case drivers.QueueDataType.QDT_SYSTEM:
      return sysinfo.Envelope.decode(options.systemLists ? data : leaveOut(data, SYSTEM_LISTS));
    case drivers.QueueDataType.QDT_ARDUINO_NICLA_SENSE_ENV_RX:
      return arduino_nicla_sense_env.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_ARDUINO_NICLA_SENSE_ME_RX:
      return arduino_nicla_sense_me.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_INA226_RX:
      return ina226.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_AIRGRADIENT_OPEN_AIR_O_1PST_RX:
      return airgradient_open_air_o_1pst.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_VICTRON_SMARTSOLAR_MPPT_RX:
      return victron_smartsolar_mppt.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_DMESG_RX:
      return dmesg.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE:
      return yahboom_dogzilla_lite.InferenceState.decode(data);
    case drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_SERIAL_RX:
      return yahboom_dogzilla_lite.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_SERIAL_TX:
      return yahboom_dogzilla_lite.TxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_PWM_OUTPUT_RX:
      return pwm_output.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_PWM_OUTPUT_TX:
      return pwm_output.TxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_WIFI_LAMP_RX:
      return wifi_lamp.RxEnvelope.decode(data);
    case drivers.QueueDataType.QDT_WIFI_LAMP_TX:
      return wifi_lamp.TxEnvelope.decode(data);
    default:
      if (isNormvlaQueue(queueId)) {
        return normvla.Frame.decode(data);
      }
  }
  throw new Error(`queue ${queueId} has no decoder for data type ${type}`);
}
