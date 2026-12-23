import * as $protobuf from "protobufjs";
import Long = require("long");
/** Namespace commands. */
export namespace commands {

    /** Properties of a DriverCommand. */
    interface IDriverCommand {

        /** DriverCommand commandId */
        commandId?: (Uint8Array|null);

        /** DriverCommand type */
        type?: (drivers.StationCommandType|null);

        /** DriverCommand body */
        body?: (Uint8Array|null);
    }

    /** Represents a DriverCommand. */
    class DriverCommand implements IDriverCommand {

        /**
         * Constructs a new DriverCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: commands.IDriverCommand);

        /** DriverCommand commandId. */
        public commandId: Uint8Array;

        /** DriverCommand type. */
        public type: drivers.StationCommandType;

        /** DriverCommand body. */
        public body: Uint8Array;

        /**
         * Creates a new DriverCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns DriverCommand instance
         */
        public static create(properties?: commands.IDriverCommand): commands.DriverCommand;

        /**
         * Encodes the specified DriverCommand message. Does not implicitly {@link commands.DriverCommand.verify|verify} messages.
         * @param message DriverCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: commands.IDriverCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified DriverCommand message, length delimited. Does not implicitly {@link commands.DriverCommand.verify|verify} messages.
         * @param message DriverCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: commands.IDriverCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a DriverCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns DriverCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): commands.DriverCommand;

        /**
         * Decodes a DriverCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns DriverCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): commands.DriverCommand;

        /**
         * Verifies a DriverCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a DriverCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns DriverCommand
         */
        public static fromObject(object: { [k: string]: any }): commands.DriverCommand;

        /**
         * Creates a plain object from a DriverCommand message. Also converts values to other types if specified.
         * @param message DriverCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: commands.DriverCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this DriverCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for DriverCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a StationCommandsPack. */
    interface IStationCommandsPack {

        /** StationCommandsPack inferenceStateId */
        inferenceStateId?: (Uint8Array|null);

        /** StationCommandsPack packId */
        packId?: (Uint8Array|null);

        /** StationCommandsPack commands */
        commands?: (commands.IDriverCommand[]|null);

        /** StationCommandsPack tags */
        tags?: (string[]|null);
    }

    /** Represents a StationCommandsPack. */
    class StationCommandsPack implements IStationCommandsPack {

        /**
         * Constructs a new StationCommandsPack.
         * @param [properties] Properties to set
         */
        constructor(properties?: commands.IStationCommandsPack);

        /** StationCommandsPack inferenceStateId. */
        public inferenceStateId: Uint8Array;

        /** StationCommandsPack packId. */
        public packId: Uint8Array;

        /** StationCommandsPack commands. */
        public commands: commands.IDriverCommand[];

        /** StationCommandsPack tags. */
        public tags: string[];

        /**
         * Creates a new StationCommandsPack instance using the specified properties.
         * @param [properties] Properties to set
         * @returns StationCommandsPack instance
         */
        public static create(properties?: commands.IStationCommandsPack): commands.StationCommandsPack;

        /**
         * Encodes the specified StationCommandsPack message. Does not implicitly {@link commands.StationCommandsPack.verify|verify} messages.
         * @param message StationCommandsPack message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: commands.IStationCommandsPack, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified StationCommandsPack message, length delimited. Does not implicitly {@link commands.StationCommandsPack.verify|verify} messages.
         * @param message StationCommandsPack message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: commands.IStationCommandsPack, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a StationCommandsPack message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns StationCommandsPack
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): commands.StationCommandsPack;

        /**
         * Decodes a StationCommandsPack message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns StationCommandsPack
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): commands.StationCommandsPack;

        /**
         * Verifies a StationCommandsPack message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a StationCommandsPack message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns StationCommandsPack
         */
        public static fromObject(object: { [k: string]: any }): commands.StationCommandsPack;

        /**
         * Creates a plain object from a StationCommandsPack message. Also converts values to other types if specified.
         * @param message StationCommandsPack
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: commands.StationCommandsPack, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this StationCommandsPack to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for StationCommandsPack
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace drivers. */
export namespace drivers {

    /** QueueDataType enum. */
    enum QueueDataType {
        QDT_SYSTEM = 0,
        QDT_STATION_COMMANDS = 1,
        QDT_STATION_STARTUPS = 2,
        QDT_INFERENCE_TAGS_RX = 3,
        QDT_NORMFS_CONNECTIONS = 4,
        QDT_ST3215_SERIAL_TX = 10,
        QDT_ST3215_SERIAL_RX = 11,
        QDT_ST3215_META = 12,
        QDT_ST3215_INFERENCE = 13,
        QDT_VESC_TRAMPA_SERIAL_RX = 14,
        QDT_VESC_TRAMPA_SERIAL_TX = 15,
        QDT_VESC_TRAMPA_INFERENCE = 16,
        QDT_FFMPEG_VIDEO_STREAM_RX = 20,
        QDT_USB_VIDEO_FRAMES = 21,
        QDT_INFERENCE_FRAMES = 22,
        QDT_HIKMICRO_THERMAL = 23,
        QDT_USB_VIDEO_TX = 24,
        QDT_USB_VIDEO_RX = 25,
        QDT_MOTOR_MIRRORING_MODES = 30,
        QDT_MOTOR_MIRRORING_RX = 32,
        QDT_YAHBOOM_DOGZILLA_LITE_SERIAL_TX = 40,
        QDT_YAHBOOM_DOGZILLA_LITE_SERIAL_RX = 41,
        QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE = 42,
        QDT_ARDUINO_NICLA_SENSE_ENV_TX = 50,
        QDT_ARDUINO_NICLA_SENSE_ENV_RX = 51,
        QDT_INA226_RX = 52,
        QDT_AIRGRADIENT_OPEN_AIR_O_1PST_RX = 53,
        QDT_VICTRON_SMARTSOLAR_MPPT_RX = 54,
        QDT_PWM_OUTPUT_TX = 55,
        QDT_PWM_OUTPUT_RX = 56,
        QDT_DMESG_RX = 57,
        QDT_ARDUINO_NICLA_SENSE_ME_RX = 59,
        QDT_WIFI_LAMP_TX = 60,
        QDT_WIFI_LAMP_RX = 61,
        QDT_KINEMATICS_RESULTS = 62,
        QDT_KINEMATICS_MODELS = 63
    }

    /** StationCommandType enum. */
    enum StationCommandType {
        STC_ST3215_COMMAND = 0,
        STC_MOTOR_MIRRORING_COMMAND = 1,
        STC_INFERENCE_TAG_COMMAND = 2,
        STC_YAHBOOM_DOGZILLA_LITE_COMMAND = 3,
        STC_VESC_TRAMPA_COMMAND = 4,
        STC_ARDUINO_NICLA_SENSE_ENV_COMMAND = 5,
        STC_PWM_OUTPUT_COMMAND = 6,
        STC_USB_VIDEO_COMMAND = 7,
        STC_WIFI_LAMP_COMMAND = 8,
        STC_KINEMATICS_COMMAND = 9
    }
}

/** Namespace inference. */
export namespace inference {

    /** Properties of an InferenceRx. */
    interface IInferenceRx {

        /** InferenceRx localStampNs */
        localStampNs?: (Long|null);

        /** InferenceRx monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** InferenceRx appStartId */
        appStartId?: (Long|null);

        /** InferenceRx entries */
        entries?: (inference.InferenceRx.IEntry[]|null);
    }

    /** Represents an InferenceRx. */
    class InferenceRx implements IInferenceRx {

        /**
         * Constructs a new InferenceRx.
         * @param [properties] Properties to set
         */
        constructor(properties?: inference.IInferenceRx);

        /** InferenceRx localStampNs. */
        public localStampNs: Long;

        /** InferenceRx monotonicStampNs. */
        public monotonicStampNs: Long;

        /** InferenceRx appStartId. */
        public appStartId: Long;

        /** InferenceRx entries. */
        public entries: inference.InferenceRx.IEntry[];

        /**
         * Creates a new InferenceRx instance using the specified properties.
         * @param [properties] Properties to set
         * @returns InferenceRx instance
         */
        public static create(properties?: inference.IInferenceRx): inference.InferenceRx;

        /**
         * Encodes the specified InferenceRx message. Does not implicitly {@link inference.InferenceRx.verify|verify} messages.
         * @param message InferenceRx message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: inference.IInferenceRx, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified InferenceRx message, length delimited. Does not implicitly {@link inference.InferenceRx.verify|verify} messages.
         * @param message InferenceRx message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: inference.IInferenceRx, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an InferenceRx message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns InferenceRx
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): inference.InferenceRx;

        /**
         * Decodes an InferenceRx message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns InferenceRx
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): inference.InferenceRx;

        /**
         * Verifies an InferenceRx message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an InferenceRx message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns InferenceRx
         */
        public static fromObject(object: { [k: string]: any }): inference.InferenceRx;

        /**
         * Creates a plain object from an InferenceRx message. Also converts values to other types if specified.
         * @param message InferenceRx
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: inference.InferenceRx, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this InferenceRx to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for InferenceRx
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    namespace InferenceRx {

        /** Properties of an Entry. */
        interface IEntry {

            /** Entry queue */
            queue?: (string|null);

            /** Entry ptr */
            ptr?: (Uint8Array|null);

            /** Entry type */
            type?: (drivers.QueueDataType|null);
        }

        /** Represents an Entry. */
        class Entry implements IEntry {

            /**
             * Constructs a new Entry.
             * @param [properties] Properties to set
             */
            constructor(properties?: inference.InferenceRx.IEntry);

            /** Entry queue. */
            public queue: string;

            /** Entry ptr. */
            public ptr: Uint8Array;

            /** Entry type. */
            public type: drivers.QueueDataType;

            /**
             * Creates a new Entry instance using the specified properties.
             * @param [properties] Properties to set
             * @returns Entry instance
             */
            public static create(properties?: inference.InferenceRx.IEntry): inference.InferenceRx.Entry;

            /**
             * Encodes the specified Entry message. Does not implicitly {@link inference.InferenceRx.Entry.verify|verify} messages.
             * @param message Entry message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encode(message: inference.InferenceRx.IEntry, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Encodes the specified Entry message, length delimited. Does not implicitly {@link inference.InferenceRx.Entry.verify|verify} messages.
             * @param message Entry message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encodeDelimited(message: inference.InferenceRx.IEntry, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Decodes an Entry message from the specified reader or buffer.
             * @param reader Reader or buffer to decode from
             * @param [length] Message length if known beforehand
             * @returns Entry
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): inference.InferenceRx.Entry;

            /**
             * Decodes an Entry message from the specified reader or buffer, length delimited.
             * @param reader Reader or buffer to decode from
             * @returns Entry
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): inference.InferenceRx.Entry;

            /**
             * Verifies an Entry message.
             * @param message Plain object to verify
             * @returns `null` if valid, otherwise the reason why it is not
             */
            public static verify(message: { [k: string]: any }): (string|null);

            /**
             * Creates an Entry message from a plain object. Also converts values to their respective internal types.
             * @param object Plain object
             * @returns Entry
             */
            public static fromObject(object: { [k: string]: any }): inference.InferenceRx.Entry;

            /**
             * Creates a plain object from an Entry message. Also converts values to other types if specified.
             * @param message Entry
             * @param [options] Conversion options
             * @returns Plain object
             */
            public static toObject(message: inference.InferenceRx.Entry, options?: $protobuf.IConversionOptions): { [k: string]: any };

            /**
             * Converts this Entry to JSON.
             * @returns JSON object
             */
            public toJSON(): { [k: string]: any };

            /**
             * Gets the default type url for Entry
             * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
             * @returns The default type url
             */
            public static getTypeUrl(typeUrlPrefix?: string): string;
        }
    }
}

/** Namespace startups. */
export namespace startups {

    /** Properties of a StationStartup. */
    interface IStationStartup {

        /** StationStartup monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** StationStartup localStampNs */
        localStampNs?: (Long|null);

        /** StationStartup appStartId */
        appStartId?: (Long|null);

        /** StationStartup stationUuid */
        stationUuid?: (Uint8Array|null);

        /** StationStartup version */
        version?: (string|null);

        /** StationStartup gitHash */
        gitHash?: (string|null);

        /** StationStartup inferenceQueuePtr */
        inferenceQueuePtr?: (Uint8Array|null);
    }

    /** Represents a StationStartup. */
    class StationStartup implements IStationStartup {

        /**
         * Constructs a new StationStartup.
         * @param [properties] Properties to set
         */
        constructor(properties?: startups.IStationStartup);

        /** StationStartup monotonicStampNs. */
        public monotonicStampNs: Long;

        /** StationStartup localStampNs. */
        public localStampNs: Long;

        /** StationStartup appStartId. */
        public appStartId: Long;

        /** StationStartup stationUuid. */
        public stationUuid: Uint8Array;

        /** StationStartup version. */
        public version: string;

        /** StationStartup gitHash. */
        public gitHash: string;

        /** StationStartup inferenceQueuePtr. */
        public inferenceQueuePtr: Uint8Array;

        /**
         * Creates a new StationStartup instance using the specified properties.
         * @param [properties] Properties to set
         * @returns StationStartup instance
         */
        public static create(properties?: startups.IStationStartup): startups.StationStartup;

        /**
         * Encodes the specified StationStartup message. Does not implicitly {@link startups.StationStartup.verify|verify} messages.
         * @param message StationStartup message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: startups.IStationStartup, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified StationStartup message, length delimited. Does not implicitly {@link startups.StationStartup.verify|verify} messages.
         * @param message StationStartup message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: startups.IStationStartup, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a StationStartup message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns StationStartup
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): startups.StationStartup;

        /**
         * Decodes a StationStartup message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns StationStartup
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): startups.StationStartup;

        /**
         * Verifies a StationStartup message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a StationStartup message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns StationStartup
         */
        public static fromObject(object: { [k: string]: any }): startups.StationStartup;

        /**
         * Creates a plain object from a StationStartup message. Also converts values to other types if specified.
         * @param message StationStartup
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: startups.StationStartup, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this StationStartup to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for StationStartup
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace inference_tags. */
export namespace inference_tags {

    /** CommandType enum. */
    enum CommandType {
        CT_ADD_TAG = 0,
        CT_REMOVE_TAG = 1
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope type */
        type?: (inference_tags.CommandType|null);

        /** RxEnvelope inferenceQueuePtr */
        inferenceQueuePtr?: (Uint8Array|null);

        /** RxEnvelope tag */
        tag?: (string|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: inference_tags.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope type. */
        public type: inference_tags.CommandType;

        /** RxEnvelope inferenceQueuePtr. */
        public inferenceQueuePtr: Uint8Array;

        /** RxEnvelope tag. */
        public tag: string;

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: inference_tags.IRxEnvelope): inference_tags.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link inference_tags.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: inference_tags.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link inference_tags.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: inference_tags.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): inference_tags.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): inference_tags.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): inference_tags.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: inference_tags.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Command. */
    interface ICommand {

        /** Command type */
        type?: (inference_tags.CommandType|null);

        /** Command inferenceQueuePtr */
        inferenceQueuePtr?: (Uint8Array|null);

        /** Command tag */
        tag?: (string|null);
    }

    /** Represents a Command. */
    class Command implements ICommand {

        /**
         * Constructs a new Command.
         * @param [properties] Properties to set
         */
        constructor(properties?: inference_tags.ICommand);

        /** Command type. */
        public type: inference_tags.CommandType;

        /** Command inferenceQueuePtr. */
        public inferenceQueuePtr: Uint8Array;

        /** Command tag. */
        public tag: string;

        /**
         * Creates a new Command instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Command instance
         */
        public static create(properties?: inference_tags.ICommand): inference_tags.Command;

        /**
         * Encodes the specified Command message. Does not implicitly {@link inference_tags.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: inference_tags.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Command message, length delimited. Does not implicitly {@link inference_tags.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: inference_tags.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Command message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): inference_tags.Command;

        /**
         * Decodes a Command message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): inference_tags.Command;

        /**
         * Verifies a Command message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Command message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Command
         */
        public static fromObject(object: { [k: string]: any }): inference_tags.Command;

        /**
         * Creates a plain object from a Command message. Also converts values to other types if specified.
         * @param message Command
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: inference_tags.Command, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Command to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Command
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace kinematics. */
export namespace kinematics {

    /** Avoid enum. */
    enum Avoid {
        A_DEFAULT = 0,
        A_NONE = 1,
        A_SELF = 2,
        A_SELF_AND_TABLE = 3
    }

    /** Status enum. */
    enum Status {
        S_UNKNOWN = 0,
        S_CONVERGED = 1,
        S_COLLISION = 2,
        S_NO_CONVERGENCE = 3,
        S_NUMERIC_FAILURE = 4,
        S_REJECTED = 5,
        S_BUSY = 6,
        S_POSE = 7
    }

    /** JointKind enum. */
    enum JointKind {
        JK_UNSUPPORTED = 0,
        JK_FIXED = 1,
        JK_REVOLUTE = 2,
        JK_PRISMATIC = 3
    }

    /** Properties of a Command. */
    interface ICommand {

        /** Command modelId */
        modelId?: (string|null);

        /** Command positionM */
        positionM?: (number[]|null);

        /** Command quaternionXyzw */
        quaternionXyzw?: (number[]|null);

        /** Command seed */
        seed?: (number[]|null);

        /** Command start */
        start?: (number[]|null);

        /** Command avoid */
        avoid?: (kinematics.Avoid|null);

        /** Command toolOffsetM */
        toolOffsetM?: (number[]|null);

        /** Command joints */
        joints?: (number[]|null);
    }

    /** Represents a Command. */
    class Command implements ICommand {

        /**
         * Constructs a new Command.
         * @param [properties] Properties to set
         */
        constructor(properties?: kinematics.ICommand);

        /** Command modelId. */
        public modelId: string;

        /** Command positionM. */
        public positionM: number[];

        /** Command quaternionXyzw. */
        public quaternionXyzw: number[];

        /** Command seed. */
        public seed: number[];

        /** Command start. */
        public start: number[];

        /** Command avoid. */
        public avoid: kinematics.Avoid;

        /** Command toolOffsetM. */
        public toolOffsetM: number[];

        /** Command joints. */
        public joints: number[];

        /**
         * Creates a new Command instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Command instance
         */
        public static create(properties?: kinematics.ICommand): kinematics.Command;

        /**
         * Encodes the specified Command message. Does not implicitly {@link kinematics.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: kinematics.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Command message, length delimited. Does not implicitly {@link kinematics.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: kinematics.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Command message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): kinematics.Command;

        /**
         * Decodes a Command message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): kinematics.Command;

        /**
         * Verifies a Command message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Command message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Command
         */
        public static fromObject(object: { [k: string]: any }): kinematics.Command;

        /**
         * Creates a plain object from a Command message. Also converts values to other types if specified.
         * @param message Command
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: kinematics.Command, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Command to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Command
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Result. */
    interface IResult {

        /** Result monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** Result localStampNs */
        localStampNs?: (Long|null);

        /** Result appStartId */
        appStartId?: (Long|null);

        /** Result commandId */
        commandId?: (Uint8Array|null);

        /** Result modelId */
        modelId?: (string|null);

        /** Result status */
        status?: (kinematics.Status|null);

        /** Result error */
        error?: (string|null);

        /** Result joints */
        joints?: (number[]|null);

        /** Result positionErrorM */
        positionErrorM?: (number|null);

        /** Result angleErrorRad */
        angleErrorRad?: (number|null);

        /** Result iterations */
        iterations?: (number|null);

        /** Result collisionChecked */
        collisionChecked?: (boolean|null);

        /** Result pathChecked */
        pathChecked?: (boolean|null);

        /** Result collision */
        collision?: (string[]|null);

        /** Result collisionAt */
        collisionAt?: (number|null);

        /** Result positionM */
        positionM?: (number[]|null);

        /** Result quaternionXyzw */
        quaternionXyzw?: (number[]|null);
    }

    /** Represents a Result. */
    class Result implements IResult {

        /**
         * Constructs a new Result.
         * @param [properties] Properties to set
         */
        constructor(properties?: kinematics.IResult);

        /** Result monotonicStampNs. */
        public monotonicStampNs: Long;

        /** Result localStampNs. */
        public localStampNs: Long;

        /** Result appStartId. */
        public appStartId: Long;

        /** Result commandId. */
        public commandId: Uint8Array;

        /** Result modelId. */
        public modelId: string;

        /** Result status. */
        public status: kinematics.Status;

        /** Result error. */
        public error: string;

        /** Result joints. */
        public joints: number[];

        /** Result positionErrorM. */
        public positionErrorM?: (number|null);

        /** Result angleErrorRad. */
        public angleErrorRad?: (number|null);

        /** Result iterations. */
        public iterations: number;

        /** Result collisionChecked. */
        public collisionChecked: boolean;

        /** Result pathChecked. */
        public pathChecked: boolean;

        /** Result collision. */
        public collision: string[];

        /** Result collisionAt. */
        public collisionAt?: (number|null);

        /** Result positionM. */
        public positionM: number[];

        /** Result quaternionXyzw. */
        public quaternionXyzw: number[];

        /**
         * Creates a new Result instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Result instance
         */
        public static create(properties?: kinematics.IResult): kinematics.Result;

        /**
         * Encodes the specified Result message. Does not implicitly {@link kinematics.Result.verify|verify} messages.
         * @param message Result message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: kinematics.IResult, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Result message, length delimited. Does not implicitly {@link kinematics.Result.verify|verify} messages.
         * @param message Result message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: kinematics.IResult, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Result message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Result
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): kinematics.Result;

        /**
         * Decodes a Result message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Result
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): kinematics.Result;

        /**
         * Verifies a Result message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Result message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Result
         */
        public static fromObject(object: { [k: string]: any }): kinematics.Result;

        /**
         * Creates a plain object from a Result message. Also converts values to other types if specified.
         * @param message Result
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: kinematics.Result, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Result to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Result
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Joint. */
    interface IJoint {

        /** Joint name */
        name?: (string|null);

        /** Joint kind */
        kind?: (kinematics.JointKind|null);

        /** Joint lower */
        lower?: (number|null);

        /** Joint upper */
        upper?: (number|null);
    }

    /** Represents a Joint. */
    class Joint implements IJoint {

        /**
         * Constructs a new Joint.
         * @param [properties] Properties to set
         */
        constructor(properties?: kinematics.IJoint);

        /** Joint name. */
        public name: string;

        /** Joint kind. */
        public kind: kinematics.JointKind;

        /** Joint lower. */
        public lower: number;

        /** Joint upper. */
        public upper: number;

        /**
         * Creates a new Joint instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Joint instance
         */
        public static create(properties?: kinematics.IJoint): kinematics.Joint;

        /**
         * Encodes the specified Joint message. Does not implicitly {@link kinematics.Joint.verify|verify} messages.
         * @param message Joint message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: kinematics.IJoint, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Joint message, length delimited. Does not implicitly {@link kinematics.Joint.verify|verify} messages.
         * @param message Joint message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: kinematics.IJoint, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Joint message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Joint
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): kinematics.Joint;

        /**
         * Decodes a Joint message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Joint
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): kinematics.Joint;

        /**
         * Verifies a Joint message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Joint message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Joint
         */
        public static fromObject(object: { [k: string]: any }): kinematics.Joint;

        /**
         * Creates a plain object from a Joint message. Also converts values to other types if specified.
         * @param message Joint
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: kinematics.Joint, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Joint to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Joint
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Model. */
    interface IModel {

        /** Model id */
        id?: (string|null);

        /** Model name */
        name?: (string|null);

        /** Model baseLink */
        baseLink?: (string|null);

        /** Model tipLink */
        tipLink?: (string|null);

        /** Model collisionChecked */
        collisionChecked?: (boolean|null);

        /** Model joints */
        joints?: (kinematics.IJoint[]|null);

        /** Model urdf */
        urdf?: (string|null);

        /** Model tipPointM */
        tipPointM?: (number[]|null);

        /** Model comment */
        comment?: (string|null);

        /** Model webPath */
        webPath?: (string|null);

        /** Model collisionWebPath */
        collisionWebPath?: (string|null);
    }

    /** Represents a Model. */
    class Model implements IModel {

        /**
         * Constructs a new Model.
         * @param [properties] Properties to set
         */
        constructor(properties?: kinematics.IModel);

        /** Model id. */
        public id: string;

        /** Model name. */
        public name: string;

        /** Model baseLink. */
        public baseLink: string;

        /** Model tipLink. */
        public tipLink: string;

        /** Model collisionChecked. */
        public collisionChecked: boolean;

        /** Model joints. */
        public joints: kinematics.IJoint[];

        /** Model urdf. */
        public urdf: string;

        /** Model tipPointM. */
        public tipPointM: number[];

        /** Model comment. */
        public comment: string;

        /** Model webPath. */
        public webPath: string;

        /** Model collisionWebPath. */
        public collisionWebPath: string;

        /**
         * Creates a new Model instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Model instance
         */
        public static create(properties?: kinematics.IModel): kinematics.Model;

        /**
         * Encodes the specified Model message. Does not implicitly {@link kinematics.Model.verify|verify} messages.
         * @param message Model message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: kinematics.IModel, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Model message, length delimited. Does not implicitly {@link kinematics.Model.verify|verify} messages.
         * @param message Model message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: kinematics.IModel, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Model message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Model
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): kinematics.Model;

        /**
         * Decodes a Model message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Model
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): kinematics.Model;

        /**
         * Verifies a Model message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Model message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Model
         */
        public static fromObject(object: { [k: string]: any }): kinematics.Model;

        /**
         * Creates a plain object from a Model message. Also converts values to other types if specified.
         * @param message Model
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: kinematics.Model, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Model to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Model
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** ModelEventType enum. */
    enum ModelEventType {
        MET_ADD = 0,
        MET_REMOVE = 1
    }

    /** Properties of a ModelEvent. */
    interface IModelEvent {

        /** ModelEvent monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** ModelEvent localStampNs */
        localStampNs?: (Long|null);

        /** ModelEvent appStartId */
        appStartId?: (Long|null);

        /** ModelEvent type */
        type?: (kinematics.ModelEventType|null);

        /** ModelEvent model */
        model?: (kinematics.IModel|null);
    }

    /** Represents a ModelEvent. */
    class ModelEvent implements IModelEvent {

        /**
         * Constructs a new ModelEvent.
         * @param [properties] Properties to set
         */
        constructor(properties?: kinematics.IModelEvent);

        /** ModelEvent monotonicStampNs. */
        public monotonicStampNs: Long;

        /** ModelEvent localStampNs. */
        public localStampNs: Long;

        /** ModelEvent appStartId. */
        public appStartId: Long;

        /** ModelEvent type. */
        public type: kinematics.ModelEventType;

        /** ModelEvent model. */
        public model?: (kinematics.IModel|null);

        /**
         * Creates a new ModelEvent instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ModelEvent instance
         */
        public static create(properties?: kinematics.IModelEvent): kinematics.ModelEvent;

        /**
         * Encodes the specified ModelEvent message. Does not implicitly {@link kinematics.ModelEvent.verify|verify} messages.
         * @param message ModelEvent message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: kinematics.IModelEvent, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ModelEvent message, length delimited. Does not implicitly {@link kinematics.ModelEvent.verify|verify} messages.
         * @param message ModelEvent message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: kinematics.IModelEvent, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ModelEvent message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ModelEvent
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): kinematics.ModelEvent;

        /**
         * Decodes a ModelEvent message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ModelEvent
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): kinematics.ModelEvent;

        /**
         * Verifies a ModelEvent message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ModelEvent message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ModelEvent
         */
        public static fromObject(object: { [k: string]: any }): kinematics.ModelEvent;

        /**
         * Creates a plain object from a ModelEvent message. Also converts values to other types if specified.
         * @param message ModelEvent
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: kinematics.ModelEvent, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ModelEvent to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ModelEvent
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace st3215. */
export namespace st3215 {

    /** ST3215SignalType enum. */
    enum ST3215SignalType {
        ST3215_SIGNAL_TYPE_UNSPECIFIED = 0,
        ST3215_BUS_CONNECT = 1,
        ST3215_BUS_DISCONNECT = 2,
        ST3215_DRIVE_CONNECT = 3,
        ST3215_DRIVE_DISCONNECT = 4,
        ST3215_DRIVE_STATE = 6,
        ST3215_COMMAND = 7,
        ST3215_COMMAND_SUCCESS = 8,
        ST3215_ERROR = 9,
        ST3215_COMMAND_REJECTED = 11,
        ST3215_COMMAND_FAILED = 12,
        ST3215_PORT_STUCK = 13
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope signalType */
        signalType?: (st3215.ST3215SignalType|null);

        /** RxEnvelope bus */
        bus?: (st3215.IST3215Bus|null);

        /** RxEnvelope motorId */
        motorId?: (number|null);

        /** RxEnvelope data */
        data?: (Uint8Array|null);

        /** RxEnvelope command */
        command?: (st3215.ITxEnvelope|null);

        /** RxEnvelope error */
        error?: (st3215.IST3215Error|null);

        /** RxEnvelope portStuck */
        portStuck?: (st3215.IST3215PortStuck|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope signalType. */
        public signalType: st3215.ST3215SignalType;

        /** RxEnvelope bus. */
        public bus?: (st3215.IST3215Bus|null);

        /** RxEnvelope motorId. */
        public motorId: number;

        /** RxEnvelope data. */
        public data: Uint8Array;

        /** RxEnvelope command. */
        public command?: (st3215.ITxEnvelope|null);

        /** RxEnvelope error. */
        public error?: (st3215.IST3215Error|null);

        /** RxEnvelope portStuck. */
        public portStuck?: (st3215.IST3215PortStuck|null);

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: st3215.IRxEnvelope): st3215.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link st3215.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link st3215.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): st3215.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a TxEnvelope. */
    interface ITxEnvelope {

        /** TxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** TxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** TxEnvelope appStartId */
        appStartId?: (Long|null);

        /** TxEnvelope targetBusSerial */
        targetBusSerial?: (string|null);

        /** TxEnvelope commandId */
        commandId?: (Uint8Array|null);

        /** TxEnvelope write */
        write?: (st3215.IST3215WriteCommand|null);

        /** TxEnvelope regWrite */
        regWrite?: (st3215.IST3215RegWriteCommand|null);

        /** TxEnvelope action */
        action?: (st3215.IST3215ActionCommand|null);

        /** TxEnvelope reset */
        reset?: (st3215.IST3215ResetCommand|null);

        /** TxEnvelope resetCalibration */
        resetCalibration?: (st3215.IResetCalibrationCommand|null);

        /** TxEnvelope freezeCalibration */
        freezeCalibration?: (st3215.IFreezeCalibrationCommand|null);

        /** TxEnvelope syncWrite */
        syncWrite?: (st3215.IST3215SyncWriteCommand|null);

        /** TxEnvelope autoCalibrate */
        autoCalibrate?: (st3215.IAutoCalibrateCommand|null);

        /** TxEnvelope stopAutoCalibrate */
        stopAutoCalibrate?: (st3215.IStopAutoCalibrateCommand|null);
    }

    /** Represents a TxEnvelope. */
    class TxEnvelope implements ITxEnvelope {

        /**
         * Constructs a new TxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.ITxEnvelope);

        /** TxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** TxEnvelope localStampNs. */
        public localStampNs: Long;

        /** TxEnvelope appStartId. */
        public appStartId: Long;

        /** TxEnvelope targetBusSerial. */
        public targetBusSerial: string;

        /** TxEnvelope commandId. */
        public commandId: Uint8Array;

        /** TxEnvelope write. */
        public write?: (st3215.IST3215WriteCommand|null);

        /** TxEnvelope regWrite. */
        public regWrite?: (st3215.IST3215RegWriteCommand|null);

        /** TxEnvelope action. */
        public action?: (st3215.IST3215ActionCommand|null);

        /** TxEnvelope reset. */
        public reset?: (st3215.IST3215ResetCommand|null);

        /** TxEnvelope resetCalibration. */
        public resetCalibration?: (st3215.IResetCalibrationCommand|null);

        /** TxEnvelope freezeCalibration. */
        public freezeCalibration?: (st3215.IFreezeCalibrationCommand|null);

        /** TxEnvelope syncWrite. */
        public syncWrite?: (st3215.IST3215SyncWriteCommand|null);

        /** TxEnvelope autoCalibrate. */
        public autoCalibrate?: (st3215.IAutoCalibrateCommand|null);

        /** TxEnvelope stopAutoCalibrate. */
        public stopAutoCalibrate?: (st3215.IStopAutoCalibrateCommand|null);

        /**
         * Creates a new TxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TxEnvelope instance
         */
        public static create(properties?: st3215.ITxEnvelope): st3215.TxEnvelope;

        /**
         * Encodes the specified TxEnvelope message. Does not implicitly {@link st3215.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TxEnvelope message, length delimited. Does not implicitly {@link st3215.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.TxEnvelope;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.TxEnvelope;

        /**
         * Verifies a TxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): st3215.TxEnvelope;

        /**
         * Creates a plain object from a TxEnvelope message. Also converts values to other types if specified.
         * @param message TxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.TxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for TxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a MetaEnvelope. */
    interface IMetaEnvelope {

        /** MetaEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** MetaEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** MetaEnvelope appStartId */
        appStartId?: (Long|null);

        /** MetaEnvelope type */
        type?: (st3215.MetaEnvelopeType|null);

        /** MetaEnvelope rxUintnPtr */
        rxUintnPtr?: (Uint8Array|null);

        /** MetaEnvelope busSerial */
        busSerial?: (string|null);

        /** MetaEnvelope arcs */
        arcs?: (st3215.IMotorArc[]|null);
    }

    /** Represents a MetaEnvelope. */
    class MetaEnvelope implements IMetaEnvelope {

        /**
         * Constructs a new MetaEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IMetaEnvelope);

        /** MetaEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** MetaEnvelope localStampNs. */
        public localStampNs: Long;

        /** MetaEnvelope appStartId. */
        public appStartId: Long;

        /** MetaEnvelope type. */
        public type: st3215.MetaEnvelopeType;

        /** MetaEnvelope rxUintnPtr. */
        public rxUintnPtr: Uint8Array;

        /** MetaEnvelope busSerial. */
        public busSerial: string;

        /** MetaEnvelope arcs. */
        public arcs: st3215.IMotorArc[];

        /**
         * Creates a new MetaEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns MetaEnvelope instance
         */
        public static create(properties?: st3215.IMetaEnvelope): st3215.MetaEnvelope;

        /**
         * Encodes the specified MetaEnvelope message. Does not implicitly {@link st3215.MetaEnvelope.verify|verify} messages.
         * @param message MetaEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IMetaEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified MetaEnvelope message, length delimited. Does not implicitly {@link st3215.MetaEnvelope.verify|verify} messages.
         * @param message MetaEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IMetaEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a MetaEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns MetaEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.MetaEnvelope;

        /**
         * Decodes a MetaEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns MetaEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.MetaEnvelope;

        /**
         * Verifies a MetaEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a MetaEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns MetaEnvelope
         */
        public static fromObject(object: { [k: string]: any }): st3215.MetaEnvelope;

        /**
         * Creates a plain object from a MetaEnvelope message. Also converts values to other types if specified.
         * @param message MetaEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.MetaEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this MetaEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for MetaEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** CommandResult enum. */
    enum CommandResult {
        CR_PROCESSING = 0,
        CR_SUCCESS = 1,
        CR_REJECTED = 2,
        CR_FAILED = 3
    }

    /** Properties of an InferenceCommandState. */
    interface IInferenceCommandState {

        /** InferenceCommandState command */
        command?: (st3215.ITxEnvelope|null);

        /** InferenceCommandState result */
        result?: (st3215.CommandResult|null);
    }

    /** Represents an InferenceCommandState. */
    class InferenceCommandState implements IInferenceCommandState {

        /**
         * Constructs a new InferenceCommandState.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IInferenceCommandState);

        /** InferenceCommandState command. */
        public command?: (st3215.ITxEnvelope|null);

        /** InferenceCommandState result. */
        public result: st3215.CommandResult;

        /**
         * Creates a new InferenceCommandState instance using the specified properties.
         * @param [properties] Properties to set
         * @returns InferenceCommandState instance
         */
        public static create(properties?: st3215.IInferenceCommandState): st3215.InferenceCommandState;

        /**
         * Encodes the specified InferenceCommandState message. Does not implicitly {@link st3215.InferenceCommandState.verify|verify} messages.
         * @param message InferenceCommandState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IInferenceCommandState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified InferenceCommandState message, length delimited. Does not implicitly {@link st3215.InferenceCommandState.verify|verify} messages.
         * @param message InferenceCommandState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IInferenceCommandState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an InferenceCommandState message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns InferenceCommandState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.InferenceCommandState;

        /**
         * Decodes an InferenceCommandState message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns InferenceCommandState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.InferenceCommandState;

        /**
         * Verifies an InferenceCommandState message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an InferenceCommandState message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns InferenceCommandState
         */
        public static fromObject(object: { [k: string]: any }): st3215.InferenceCommandState;

        /**
         * Creates a plain object from an InferenceCommandState message. Also converts values to other types if specified.
         * @param message InferenceCommandState
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.InferenceCommandState, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this InferenceCommandState to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for InferenceCommandState
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an AutoCalibrationState. */
    interface IAutoCalibrationState {

        /** AutoCalibrationState status */
        status?: (st3215.AutoCalibrationState.Status|null);

        /** AutoCalibrationState currentStep */
        currentStep?: (number|null);

        /** AutoCalibrationState totalSteps */
        totalSteps?: (number|null);

        /** AutoCalibrationState currentPhase */
        currentPhase?: (string|null);

        /** AutoCalibrationState errorMessage */
        errorMessage?: (string|null);
    }

    /** Represents an AutoCalibrationState. */
    class AutoCalibrationState implements IAutoCalibrationState {

        /**
         * Constructs a new AutoCalibrationState.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IAutoCalibrationState);

        /** AutoCalibrationState status. */
        public status: st3215.AutoCalibrationState.Status;

        /** AutoCalibrationState currentStep. */
        public currentStep: number;

        /** AutoCalibrationState totalSteps. */
        public totalSteps: number;

        /** AutoCalibrationState currentPhase. */
        public currentPhase: string;

        /** AutoCalibrationState errorMessage. */
        public errorMessage: string;

        /**
         * Creates a new AutoCalibrationState instance using the specified properties.
         * @param [properties] Properties to set
         * @returns AutoCalibrationState instance
         */
        public static create(properties?: st3215.IAutoCalibrationState): st3215.AutoCalibrationState;

        /**
         * Encodes the specified AutoCalibrationState message. Does not implicitly {@link st3215.AutoCalibrationState.verify|verify} messages.
         * @param message AutoCalibrationState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IAutoCalibrationState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified AutoCalibrationState message, length delimited. Does not implicitly {@link st3215.AutoCalibrationState.verify|verify} messages.
         * @param message AutoCalibrationState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IAutoCalibrationState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an AutoCalibrationState message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns AutoCalibrationState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.AutoCalibrationState;

        /**
         * Decodes an AutoCalibrationState message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns AutoCalibrationState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.AutoCalibrationState;

        /**
         * Verifies an AutoCalibrationState message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an AutoCalibrationState message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns AutoCalibrationState
         */
        public static fromObject(object: { [k: string]: any }): st3215.AutoCalibrationState;

        /**
         * Creates a plain object from an AutoCalibrationState message. Also converts values to other types if specified.
         * @param message AutoCalibrationState
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.AutoCalibrationState, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this AutoCalibrationState to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for AutoCalibrationState
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    namespace AutoCalibrationState {

        /** Status enum. */
        enum Status {
            IDLE = 0,
            IN_PROGRESS = 1,
            DONE = 2,
            FAILED = 3,
            STOPPED = 4
        }
    }

    /** Properties of an InferenceState. */
    interface IInferenceState {

        /** InferenceState lastInferenceQueuePtr */
        lastInferenceQueuePtr?: (Uint8Array|null);

        /** InferenceState buses */
        buses?: (st3215.InferenceState.IBusState[]|null);
    }

    /** Represents an InferenceState. */
    class InferenceState implements IInferenceState {

        /**
         * Constructs a new InferenceState.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IInferenceState);

        /** InferenceState lastInferenceQueuePtr. */
        public lastInferenceQueuePtr: Uint8Array;

        /** InferenceState buses. */
        public buses: st3215.InferenceState.IBusState[];

        /**
         * Creates a new InferenceState instance using the specified properties.
         * @param [properties] Properties to set
         * @returns InferenceState instance
         */
        public static create(properties?: st3215.IInferenceState): st3215.InferenceState;

        /**
         * Encodes the specified InferenceState message. Does not implicitly {@link st3215.InferenceState.verify|verify} messages.
         * @param message InferenceState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IInferenceState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified InferenceState message, length delimited. Does not implicitly {@link st3215.InferenceState.verify|verify} messages.
         * @param message InferenceState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IInferenceState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an InferenceState message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns InferenceState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.InferenceState;

        /**
         * Decodes an InferenceState message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns InferenceState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.InferenceState;

        /**
         * Verifies an InferenceState message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an InferenceState message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns InferenceState
         */
        public static fromObject(object: { [k: string]: any }): st3215.InferenceState;

        /**
         * Creates a plain object from an InferenceState message. Also converts values to other types if specified.
         * @param message InferenceState
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.InferenceState, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this InferenceState to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for InferenceState
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    namespace InferenceState {

        /** Properties of a MotorState. */
        interface IMotorState {

            /** MotorState id */
            id?: (number|null);

            /** MotorState rxPointer */
            rxPointer?: (Uint8Array|null);

            /** MotorState monotonicStampNs */
            monotonicStampNs?: (Long|null);

            /** MotorState systemStampNs */
            systemStampNs?: (Long|null);

            /** MotorState appStartId */
            appStartId?: (Long|null);

            /** MotorState state */
            state?: (Uint8Array|null);

            /** MotorState error */
            error?: (st3215.IST3215Error|null);

            /** MotorState rangeMin */
            rangeMin?: (number|null);

            /** MotorState rangeMax */
            rangeMax?: (number|null);

            /** MotorState rangeFreezed */
            rangeFreezed?: (boolean|null);

            /** MotorState lastCommand */
            lastCommand?: (st3215.IInferenceCommandState|null);
        }

        /** Represents a MotorState. */
        class MotorState implements IMotorState {

            /**
             * Constructs a new MotorState.
             * @param [properties] Properties to set
             */
            constructor(properties?: st3215.InferenceState.IMotorState);

            /** MotorState id. */
            public id: number;

            /** MotorState rxPointer. */
            public rxPointer: Uint8Array;

            /** MotorState monotonicStampNs. */
            public monotonicStampNs: Long;

            /** MotorState systemStampNs. */
            public systemStampNs: Long;

            /** MotorState appStartId. */
            public appStartId: Long;

            /** MotorState state. */
            public state: Uint8Array;

            /** MotorState error. */
            public error?: (st3215.IST3215Error|null);

            /** MotorState rangeMin. */
            public rangeMin: number;

            /** MotorState rangeMax. */
            public rangeMax: number;

            /** MotorState rangeFreezed. */
            public rangeFreezed: boolean;

            /** MotorState lastCommand. */
            public lastCommand?: (st3215.IInferenceCommandState|null);

            /**
             * Creates a new MotorState instance using the specified properties.
             * @param [properties] Properties to set
             * @returns MotorState instance
             */
            public static create(properties?: st3215.InferenceState.IMotorState): st3215.InferenceState.MotorState;

            /**
             * Encodes the specified MotorState message. Does not implicitly {@link st3215.InferenceState.MotorState.verify|verify} messages.
             * @param message MotorState message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encode(message: st3215.InferenceState.IMotorState, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Encodes the specified MotorState message, length delimited. Does not implicitly {@link st3215.InferenceState.MotorState.verify|verify} messages.
             * @param message MotorState message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encodeDelimited(message: st3215.InferenceState.IMotorState, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Decodes a MotorState message from the specified reader or buffer.
             * @param reader Reader or buffer to decode from
             * @param [length] Message length if known beforehand
             * @returns MotorState
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.InferenceState.MotorState;

            /**
             * Decodes a MotorState message from the specified reader or buffer, length delimited.
             * @param reader Reader or buffer to decode from
             * @returns MotorState
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.InferenceState.MotorState;

            /**
             * Verifies a MotorState message.
             * @param message Plain object to verify
             * @returns `null` if valid, otherwise the reason why it is not
             */
            public static verify(message: { [k: string]: any }): (string|null);

            /**
             * Creates a MotorState message from a plain object. Also converts values to their respective internal types.
             * @param object Plain object
             * @returns MotorState
             */
            public static fromObject(object: { [k: string]: any }): st3215.InferenceState.MotorState;

            /**
             * Creates a plain object from a MotorState message. Also converts values to other types if specified.
             * @param message MotorState
             * @param [options] Conversion options
             * @returns Plain object
             */
            public static toObject(message: st3215.InferenceState.MotorState, options?: $protobuf.IConversionOptions): { [k: string]: any };

            /**
             * Converts this MotorState to JSON.
             * @returns JSON object
             */
            public toJSON(): { [k: string]: any };

            /**
             * Gets the default type url for MotorState
             * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
             * @returns The default type url
             */
            public static getTypeUrl(typeUrlPrefix?: string): string;
        }

        /** Properties of a BusState. */
        interface IBusState {

            /** BusState bus */
            bus?: (st3215.IST3215Bus|null);

            /** BusState monotonicStampNs */
            monotonicStampNs?: (Long|null);

            /** BusState systemStampNs */
            systemStampNs?: (Long|null);

            /** BusState appStartId */
            appStartId?: (Long|null);

            /** BusState motors */
            motors?: (st3215.InferenceState.IMotorState[]|null);

            /** BusState autoCalibration */
            autoCalibration?: (st3215.IAutoCalibrationState|null);
        }

        /** Represents a BusState. */
        class BusState implements IBusState {

            /**
             * Constructs a new BusState.
             * @param [properties] Properties to set
             */
            constructor(properties?: st3215.InferenceState.IBusState);

            /** BusState bus. */
            public bus?: (st3215.IST3215Bus|null);

            /** BusState monotonicStampNs. */
            public monotonicStampNs: Long;

            /** BusState systemStampNs. */
            public systemStampNs: Long;

            /** BusState appStartId. */
            public appStartId: Long;

            /** BusState motors. */
            public motors: st3215.InferenceState.IMotorState[];

            /** BusState autoCalibration. */
            public autoCalibration?: (st3215.IAutoCalibrationState|null);

            /**
             * Creates a new BusState instance using the specified properties.
             * @param [properties] Properties to set
             * @returns BusState instance
             */
            public static create(properties?: st3215.InferenceState.IBusState): st3215.InferenceState.BusState;

            /**
             * Encodes the specified BusState message. Does not implicitly {@link st3215.InferenceState.BusState.verify|verify} messages.
             * @param message BusState message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encode(message: st3215.InferenceState.IBusState, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Encodes the specified BusState message, length delimited. Does not implicitly {@link st3215.InferenceState.BusState.verify|verify} messages.
             * @param message BusState message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encodeDelimited(message: st3215.InferenceState.IBusState, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Decodes a BusState message from the specified reader or buffer.
             * @param reader Reader or buffer to decode from
             * @param [length] Message length if known beforehand
             * @returns BusState
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.InferenceState.BusState;

            /**
             * Decodes a BusState message from the specified reader or buffer, length delimited.
             * @param reader Reader or buffer to decode from
             * @returns BusState
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.InferenceState.BusState;

            /**
             * Verifies a BusState message.
             * @param message Plain object to verify
             * @returns `null` if valid, otherwise the reason why it is not
             */
            public static verify(message: { [k: string]: any }): (string|null);

            /**
             * Creates a BusState message from a plain object. Also converts values to their respective internal types.
             * @param object Plain object
             * @returns BusState
             */
            public static fromObject(object: { [k: string]: any }): st3215.InferenceState.BusState;

            /**
             * Creates a plain object from a BusState message. Also converts values to other types if specified.
             * @param message BusState
             * @param [options] Conversion options
             * @returns Plain object
             */
            public static toObject(message: st3215.InferenceState.BusState, options?: $protobuf.IConversionOptions): { [k: string]: any };

            /**
             * Converts this BusState to JSON.
             * @returns JSON object
             */
            public toJSON(): { [k: string]: any };

            /**
             * Gets the default type url for BusState
             * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
             * @returns The default type url
             */
            public static getTypeUrl(typeUrlPrefix?: string): string;
        }
    }

    /** Properties of a Command. */
    interface ICommand {

        /** Command targetBusSerial */
        targetBusSerial?: (string|null);

        /** Command write */
        write?: (st3215.IST3215WriteCommand|null);

        /** Command regWrite */
        regWrite?: (st3215.IST3215RegWriteCommand|null);

        /** Command action */
        action?: (st3215.IST3215ActionCommand|null);

        /** Command reset */
        reset?: (st3215.IST3215ResetCommand|null);

        /** Command resetCalibration */
        resetCalibration?: (st3215.IResetCalibrationCommand|null);

        /** Command freezeCalibration */
        freezeCalibration?: (st3215.IFreezeCalibrationCommand|null);

        /** Command syncWrite */
        syncWrite?: (st3215.IST3215SyncWriteCommand|null);

        /** Command autoCalibrate */
        autoCalibrate?: (st3215.IAutoCalibrateCommand|null);

        /** Command stopAutoCalibrate */
        stopAutoCalibrate?: (st3215.IStopAutoCalibrateCommand|null);
    }

    /** Represents a Command. */
    class Command implements ICommand {

        /**
         * Constructs a new Command.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.ICommand);

        /** Command targetBusSerial. */
        public targetBusSerial: string;

        /** Command write. */
        public write?: (st3215.IST3215WriteCommand|null);

        /** Command regWrite. */
        public regWrite?: (st3215.IST3215RegWriteCommand|null);

        /** Command action. */
        public action?: (st3215.IST3215ActionCommand|null);

        /** Command reset. */
        public reset?: (st3215.IST3215ResetCommand|null);

        /** Command resetCalibration. */
        public resetCalibration?: (st3215.IResetCalibrationCommand|null);

        /** Command freezeCalibration. */
        public freezeCalibration?: (st3215.IFreezeCalibrationCommand|null);

        /** Command syncWrite. */
        public syncWrite?: (st3215.IST3215SyncWriteCommand|null);

        /** Command autoCalibrate. */
        public autoCalibrate?: (st3215.IAutoCalibrateCommand|null);

        /** Command stopAutoCalibrate. */
        public stopAutoCalibrate?: (st3215.IStopAutoCalibrateCommand|null);

        /**
         * Creates a new Command instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Command instance
         */
        public static create(properties?: st3215.ICommand): st3215.Command;

        /**
         * Encodes the specified Command message. Does not implicitly {@link st3215.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Command message, length delimited. Does not implicitly {@link st3215.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Command message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.Command;

        /**
         * Decodes a Command message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.Command;

        /**
         * Verifies a Command message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Command message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Command
         */
        public static fromObject(object: { [k: string]: any }): st3215.Command;

        /**
         * Creates a plain object from a Command message. Also converts values to other types if specified.
         * @param message Command
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.Command, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Command to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Command
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ResetCalibrationCommand. */
    interface IResetCalibrationCommand {

        /** ResetCalibrationCommand reset */
        reset?: (boolean|null);
    }

    /** Represents a ResetCalibrationCommand. */
    class ResetCalibrationCommand implements IResetCalibrationCommand {

        /**
         * Constructs a new ResetCalibrationCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IResetCalibrationCommand);

        /** ResetCalibrationCommand reset. */
        public reset: boolean;

        /**
         * Creates a new ResetCalibrationCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ResetCalibrationCommand instance
         */
        public static create(properties?: st3215.IResetCalibrationCommand): st3215.ResetCalibrationCommand;

        /**
         * Encodes the specified ResetCalibrationCommand message. Does not implicitly {@link st3215.ResetCalibrationCommand.verify|verify} messages.
         * @param message ResetCalibrationCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IResetCalibrationCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ResetCalibrationCommand message, length delimited. Does not implicitly {@link st3215.ResetCalibrationCommand.verify|verify} messages.
         * @param message ResetCalibrationCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IResetCalibrationCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ResetCalibrationCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ResetCalibrationCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.ResetCalibrationCommand;

        /**
         * Decodes a ResetCalibrationCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ResetCalibrationCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.ResetCalibrationCommand;

        /**
         * Verifies a ResetCalibrationCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ResetCalibrationCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ResetCalibrationCommand
         */
        public static fromObject(object: { [k: string]: any }): st3215.ResetCalibrationCommand;

        /**
         * Creates a plain object from a ResetCalibrationCommand message. Also converts values to other types if specified.
         * @param message ResetCalibrationCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.ResetCalibrationCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ResetCalibrationCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ResetCalibrationCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a FreezeCalibrationCommand. */
    interface IFreezeCalibrationCommand {

        /** FreezeCalibrationCommand freeze */
        freeze?: (boolean|null);

        /** FreezeCalibrationCommand arcs */
        arcs?: (st3215.IFreezeMotorArc[]|null);
    }

    /** Represents a FreezeCalibrationCommand. */
    class FreezeCalibrationCommand implements IFreezeCalibrationCommand {

        /**
         * Constructs a new FreezeCalibrationCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IFreezeCalibrationCommand);

        /** FreezeCalibrationCommand freeze. */
        public freeze: boolean;

        /** FreezeCalibrationCommand arcs. */
        public arcs: st3215.IFreezeMotorArc[];

        /**
         * Creates a new FreezeCalibrationCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns FreezeCalibrationCommand instance
         */
        public static create(properties?: st3215.IFreezeCalibrationCommand): st3215.FreezeCalibrationCommand;

        /**
         * Encodes the specified FreezeCalibrationCommand message. Does not implicitly {@link st3215.FreezeCalibrationCommand.verify|verify} messages.
         * @param message FreezeCalibrationCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IFreezeCalibrationCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified FreezeCalibrationCommand message, length delimited. Does not implicitly {@link st3215.FreezeCalibrationCommand.verify|verify} messages.
         * @param message FreezeCalibrationCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IFreezeCalibrationCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a FreezeCalibrationCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns FreezeCalibrationCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.FreezeCalibrationCommand;

        /**
         * Decodes a FreezeCalibrationCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns FreezeCalibrationCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.FreezeCalibrationCommand;

        /**
         * Verifies a FreezeCalibrationCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a FreezeCalibrationCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns FreezeCalibrationCommand
         */
        public static fromObject(object: { [k: string]: any }): st3215.FreezeCalibrationCommand;

        /**
         * Creates a plain object from a FreezeCalibrationCommand message. Also converts values to other types if specified.
         * @param message FreezeCalibrationCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.FreezeCalibrationCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this FreezeCalibrationCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for FreezeCalibrationCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a FreezeMotorArc. */
    interface IFreezeMotorArc {

        /** FreezeMotorArc motorId */
        motorId?: (number|null);

        /** FreezeMotorArc minAngle */
        minAngle?: (number|null);

        /** FreezeMotorArc maxAngle */
        maxAngle?: (number|null);

        /** FreezeMotorArc midpoint */
        midpoint?: (number|null);
    }

    /** Represents a FreezeMotorArc. */
    class FreezeMotorArc implements IFreezeMotorArc {

        /**
         * Constructs a new FreezeMotorArc.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IFreezeMotorArc);

        /** FreezeMotorArc motorId. */
        public motorId: number;

        /** FreezeMotorArc minAngle. */
        public minAngle: number;

        /** FreezeMotorArc maxAngle. */
        public maxAngle: number;

        /** FreezeMotorArc midpoint. */
        public midpoint: number;

        /**
         * Creates a new FreezeMotorArc instance using the specified properties.
         * @param [properties] Properties to set
         * @returns FreezeMotorArc instance
         */
        public static create(properties?: st3215.IFreezeMotorArc): st3215.FreezeMotorArc;

        /**
         * Encodes the specified FreezeMotorArc message. Does not implicitly {@link st3215.FreezeMotorArc.verify|verify} messages.
         * @param message FreezeMotorArc message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IFreezeMotorArc, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified FreezeMotorArc message, length delimited. Does not implicitly {@link st3215.FreezeMotorArc.verify|verify} messages.
         * @param message FreezeMotorArc message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IFreezeMotorArc, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a FreezeMotorArc message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns FreezeMotorArc
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.FreezeMotorArc;

        /**
         * Decodes a FreezeMotorArc message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns FreezeMotorArc
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.FreezeMotorArc;

        /**
         * Verifies a FreezeMotorArc message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a FreezeMotorArc message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns FreezeMotorArc
         */
        public static fromObject(object: { [k: string]: any }): st3215.FreezeMotorArc;

        /**
         * Creates a plain object from a FreezeMotorArc message. Also converts values to other types if specified.
         * @param message FreezeMotorArc
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.FreezeMotorArc, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this FreezeMotorArc to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for FreezeMotorArc
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an AutoCalibrateCommand. */
    interface IAutoCalibrateCommand {

        /** AutoCalibrateCommand calibrate */
        calibrate?: (boolean|null);
    }

    /** Represents an AutoCalibrateCommand. */
    class AutoCalibrateCommand implements IAutoCalibrateCommand {

        /**
         * Constructs a new AutoCalibrateCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IAutoCalibrateCommand);

        /** AutoCalibrateCommand calibrate. */
        public calibrate: boolean;

        /**
         * Creates a new AutoCalibrateCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns AutoCalibrateCommand instance
         */
        public static create(properties?: st3215.IAutoCalibrateCommand): st3215.AutoCalibrateCommand;

        /**
         * Encodes the specified AutoCalibrateCommand message. Does not implicitly {@link st3215.AutoCalibrateCommand.verify|verify} messages.
         * @param message AutoCalibrateCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IAutoCalibrateCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified AutoCalibrateCommand message, length delimited. Does not implicitly {@link st3215.AutoCalibrateCommand.verify|verify} messages.
         * @param message AutoCalibrateCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IAutoCalibrateCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an AutoCalibrateCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns AutoCalibrateCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.AutoCalibrateCommand;

        /**
         * Decodes an AutoCalibrateCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns AutoCalibrateCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.AutoCalibrateCommand;

        /**
         * Verifies an AutoCalibrateCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an AutoCalibrateCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns AutoCalibrateCommand
         */
        public static fromObject(object: { [k: string]: any }): st3215.AutoCalibrateCommand;

        /**
         * Creates a plain object from an AutoCalibrateCommand message. Also converts values to other types if specified.
         * @param message AutoCalibrateCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.AutoCalibrateCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this AutoCalibrateCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for AutoCalibrateCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a StopAutoCalibrateCommand. */
    interface IStopAutoCalibrateCommand {

        /** StopAutoCalibrateCommand stop */
        stop?: (boolean|null);
    }

    /** Represents a StopAutoCalibrateCommand. */
    class StopAutoCalibrateCommand implements IStopAutoCalibrateCommand {

        /**
         * Constructs a new StopAutoCalibrateCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IStopAutoCalibrateCommand);

        /** StopAutoCalibrateCommand stop. */
        public stop: boolean;

        /**
         * Creates a new StopAutoCalibrateCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns StopAutoCalibrateCommand instance
         */
        public static create(properties?: st3215.IStopAutoCalibrateCommand): st3215.StopAutoCalibrateCommand;

        /**
         * Encodes the specified StopAutoCalibrateCommand message. Does not implicitly {@link st3215.StopAutoCalibrateCommand.verify|verify} messages.
         * @param message StopAutoCalibrateCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IStopAutoCalibrateCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified StopAutoCalibrateCommand message, length delimited. Does not implicitly {@link st3215.StopAutoCalibrateCommand.verify|verify} messages.
         * @param message StopAutoCalibrateCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IStopAutoCalibrateCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a StopAutoCalibrateCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns StopAutoCalibrateCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.StopAutoCalibrateCommand;

        /**
         * Decodes a StopAutoCalibrateCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns StopAutoCalibrateCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.StopAutoCalibrateCommand;

        /**
         * Verifies a StopAutoCalibrateCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a StopAutoCalibrateCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns StopAutoCalibrateCommand
         */
        public static fromObject(object: { [k: string]: any }): st3215.StopAutoCalibrateCommand;

        /**
         * Creates a plain object from a StopAutoCalibrateCommand message. Also converts values to other types if specified.
         * @param message StopAutoCalibrateCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.StopAutoCalibrateCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this StopAutoCalibrateCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for StopAutoCalibrateCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ST3215Bus. */
    interface IST3215Bus {

        /** ST3215Bus portName */
        portName?: (string|null);

        /** ST3215Bus vid */
        vid?: (number|null);

        /** ST3215Bus pid */
        pid?: (number|null);

        /** ST3215Bus serialNumber */
        serialNumber?: (string|null);

        /** ST3215Bus manufacturer */
        manufacturer?: (string|null);

        /** ST3215Bus product */
        product?: (string|null);

        /** ST3215Bus portBaudRate */
        portBaudRate?: (number|null);
    }

    /** Represents a ST3215Bus. */
    class ST3215Bus implements IST3215Bus {

        /**
         * Constructs a new ST3215Bus.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IST3215Bus);

        /** ST3215Bus portName. */
        public portName: string;

        /** ST3215Bus vid. */
        public vid: number;

        /** ST3215Bus pid. */
        public pid: number;

        /** ST3215Bus serialNumber. */
        public serialNumber: string;

        /** ST3215Bus manufacturer. */
        public manufacturer: string;

        /** ST3215Bus product. */
        public product: string;

        /** ST3215Bus portBaudRate. */
        public portBaudRate: number;

        /**
         * Creates a new ST3215Bus instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ST3215Bus instance
         */
        public static create(properties?: st3215.IST3215Bus): st3215.ST3215Bus;

        /**
         * Encodes the specified ST3215Bus message. Does not implicitly {@link st3215.ST3215Bus.verify|verify} messages.
         * @param message ST3215Bus message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IST3215Bus, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ST3215Bus message, length delimited. Does not implicitly {@link st3215.ST3215Bus.verify|verify} messages.
         * @param message ST3215Bus message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IST3215Bus, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ST3215Bus message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ST3215Bus
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.ST3215Bus;

        /**
         * Decodes a ST3215Bus message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ST3215Bus
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.ST3215Bus;

        /**
         * Verifies a ST3215Bus message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ST3215Bus message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ST3215Bus
         */
        public static fromObject(object: { [k: string]: any }): st3215.ST3215Bus;

        /**
         * Creates a plain object from a ST3215Bus message. Also converts values to other types if specified.
         * @param message ST3215Bus
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.ST3215Bus, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ST3215Bus to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ST3215Bus
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ST3215SignalData. */
    interface IST3215SignalData {

        /** ST3215SignalData portName */
        portName?: (string|null);

        /** ST3215SignalData motorId */
        motorId?: (number|null);

        /** ST3215SignalData type */
        type?: (st3215.ST3215SignalType|null);

        /** ST3215SignalData baudRate */
        baudRate?: (number|null);

        /** ST3215SignalData data */
        data?: (Uint8Array|null);
    }

    /** Represents a ST3215SignalData. */
    class ST3215SignalData implements IST3215SignalData {

        /**
         * Constructs a new ST3215SignalData.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IST3215SignalData);

        /** ST3215SignalData portName. */
        public portName: string;

        /** ST3215SignalData motorId. */
        public motorId: number;

        /** ST3215SignalData type. */
        public type: st3215.ST3215SignalType;

        /** ST3215SignalData baudRate. */
        public baudRate: number;

        /** ST3215SignalData data. */
        public data: Uint8Array;

        /**
         * Creates a new ST3215SignalData instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ST3215SignalData instance
         */
        public static create(properties?: st3215.IST3215SignalData): st3215.ST3215SignalData;

        /**
         * Encodes the specified ST3215SignalData message. Does not implicitly {@link st3215.ST3215SignalData.verify|verify} messages.
         * @param message ST3215SignalData message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IST3215SignalData, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ST3215SignalData message, length delimited. Does not implicitly {@link st3215.ST3215SignalData.verify|verify} messages.
         * @param message ST3215SignalData message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IST3215SignalData, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ST3215SignalData message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ST3215SignalData
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.ST3215SignalData;

        /**
         * Decodes a ST3215SignalData message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ST3215SignalData
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.ST3215SignalData;

        /**
         * Verifies a ST3215SignalData message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ST3215SignalData message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ST3215SignalData
         */
        public static fromObject(object: { [k: string]: any }): st3215.ST3215SignalData;

        /**
         * Creates a plain object from a ST3215SignalData message. Also converts values to other types if specified.
         * @param message ST3215SignalData
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.ST3215SignalData, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ST3215SignalData to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ST3215SignalData
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ST3215WriteCommand. */
    interface IST3215WriteCommand {

        /** ST3215WriteCommand motorId */
        motorId?: (number|null);

        /** ST3215WriteCommand address */
        address?: (number|null);

        /** ST3215WriteCommand value */
        value?: (Uint8Array|null);
    }

    /** Represents a ST3215WriteCommand. */
    class ST3215WriteCommand implements IST3215WriteCommand {

        /**
         * Constructs a new ST3215WriteCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IST3215WriteCommand);

        /** ST3215WriteCommand motorId. */
        public motorId: number;

        /** ST3215WriteCommand address. */
        public address: number;

        /** ST3215WriteCommand value. */
        public value: Uint8Array;

        /**
         * Creates a new ST3215WriteCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ST3215WriteCommand instance
         */
        public static create(properties?: st3215.IST3215WriteCommand): st3215.ST3215WriteCommand;

        /**
         * Encodes the specified ST3215WriteCommand message. Does not implicitly {@link st3215.ST3215WriteCommand.verify|verify} messages.
         * @param message ST3215WriteCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IST3215WriteCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ST3215WriteCommand message, length delimited. Does not implicitly {@link st3215.ST3215WriteCommand.verify|verify} messages.
         * @param message ST3215WriteCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IST3215WriteCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ST3215WriteCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ST3215WriteCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.ST3215WriteCommand;

        /**
         * Decodes a ST3215WriteCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ST3215WriteCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.ST3215WriteCommand;

        /**
         * Verifies a ST3215WriteCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ST3215WriteCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ST3215WriteCommand
         */
        public static fromObject(object: { [k: string]: any }): st3215.ST3215WriteCommand;

        /**
         * Creates a plain object from a ST3215WriteCommand message. Also converts values to other types if specified.
         * @param message ST3215WriteCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.ST3215WriteCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ST3215WriteCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ST3215WriteCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ST3215RegWriteCommand. */
    interface IST3215RegWriteCommand {

        /** ST3215RegWriteCommand motorId */
        motorId?: (number|null);

        /** ST3215RegWriteCommand address */
        address?: (number|null);

        /** ST3215RegWriteCommand value */
        value?: (Uint8Array|null);
    }

    /** Represents a ST3215RegWriteCommand. */
    class ST3215RegWriteCommand implements IST3215RegWriteCommand {

        /**
         * Constructs a new ST3215RegWriteCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IST3215RegWriteCommand);

        /** ST3215RegWriteCommand motorId. */
        public motorId: number;

        /** ST3215RegWriteCommand address. */
        public address: number;

        /** ST3215RegWriteCommand value. */
        public value: Uint8Array;

        /**
         * Creates a new ST3215RegWriteCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ST3215RegWriteCommand instance
         */
        public static create(properties?: st3215.IST3215RegWriteCommand): st3215.ST3215RegWriteCommand;

        /**
         * Encodes the specified ST3215RegWriteCommand message. Does not implicitly {@link st3215.ST3215RegWriteCommand.verify|verify} messages.
         * @param message ST3215RegWriteCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IST3215RegWriteCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ST3215RegWriteCommand message, length delimited. Does not implicitly {@link st3215.ST3215RegWriteCommand.verify|verify} messages.
         * @param message ST3215RegWriteCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IST3215RegWriteCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ST3215RegWriteCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ST3215RegWriteCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.ST3215RegWriteCommand;

        /**
         * Decodes a ST3215RegWriteCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ST3215RegWriteCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.ST3215RegWriteCommand;

        /**
         * Verifies a ST3215RegWriteCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ST3215RegWriteCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ST3215RegWriteCommand
         */
        public static fromObject(object: { [k: string]: any }): st3215.ST3215RegWriteCommand;

        /**
         * Creates a plain object from a ST3215RegWriteCommand message. Also converts values to other types if specified.
         * @param message ST3215RegWriteCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.ST3215RegWriteCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ST3215RegWriteCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ST3215RegWriteCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ST3215ActionCommand. */
    interface IST3215ActionCommand {

        /** ST3215ActionCommand motorId */
        motorId?: (number|null);
    }

    /** Represents a ST3215ActionCommand. */
    class ST3215ActionCommand implements IST3215ActionCommand {

        /**
         * Constructs a new ST3215ActionCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IST3215ActionCommand);

        /** ST3215ActionCommand motorId. */
        public motorId: number;

        /**
         * Creates a new ST3215ActionCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ST3215ActionCommand instance
         */
        public static create(properties?: st3215.IST3215ActionCommand): st3215.ST3215ActionCommand;

        /**
         * Encodes the specified ST3215ActionCommand message. Does not implicitly {@link st3215.ST3215ActionCommand.verify|verify} messages.
         * @param message ST3215ActionCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IST3215ActionCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ST3215ActionCommand message, length delimited. Does not implicitly {@link st3215.ST3215ActionCommand.verify|verify} messages.
         * @param message ST3215ActionCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IST3215ActionCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ST3215ActionCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ST3215ActionCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.ST3215ActionCommand;

        /**
         * Decodes a ST3215ActionCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ST3215ActionCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.ST3215ActionCommand;

        /**
         * Verifies a ST3215ActionCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ST3215ActionCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ST3215ActionCommand
         */
        public static fromObject(object: { [k: string]: any }): st3215.ST3215ActionCommand;

        /**
         * Creates a plain object from a ST3215ActionCommand message. Also converts values to other types if specified.
         * @param message ST3215ActionCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.ST3215ActionCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ST3215ActionCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ST3215ActionCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ST3215SyncWriteCommand. */
    interface IST3215SyncWriteCommand {

        /** ST3215SyncWriteCommand address */
        address?: (number|null);

        /** ST3215SyncWriteCommand motors */
        motors?: (st3215.ST3215SyncWriteCommand.IMotorWrite[]|null);
    }

    /** Represents a ST3215SyncWriteCommand. */
    class ST3215SyncWriteCommand implements IST3215SyncWriteCommand {

        /**
         * Constructs a new ST3215SyncWriteCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IST3215SyncWriteCommand);

        /** ST3215SyncWriteCommand address. */
        public address: number;

        /** ST3215SyncWriteCommand motors. */
        public motors: st3215.ST3215SyncWriteCommand.IMotorWrite[];

        /**
         * Creates a new ST3215SyncWriteCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ST3215SyncWriteCommand instance
         */
        public static create(properties?: st3215.IST3215SyncWriteCommand): st3215.ST3215SyncWriteCommand;

        /**
         * Encodes the specified ST3215SyncWriteCommand message. Does not implicitly {@link st3215.ST3215SyncWriteCommand.verify|verify} messages.
         * @param message ST3215SyncWriteCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IST3215SyncWriteCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ST3215SyncWriteCommand message, length delimited. Does not implicitly {@link st3215.ST3215SyncWriteCommand.verify|verify} messages.
         * @param message ST3215SyncWriteCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IST3215SyncWriteCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ST3215SyncWriteCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ST3215SyncWriteCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.ST3215SyncWriteCommand;

        /**
         * Decodes a ST3215SyncWriteCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ST3215SyncWriteCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.ST3215SyncWriteCommand;

        /**
         * Verifies a ST3215SyncWriteCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ST3215SyncWriteCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ST3215SyncWriteCommand
         */
        public static fromObject(object: { [k: string]: any }): st3215.ST3215SyncWriteCommand;

        /**
         * Creates a plain object from a ST3215SyncWriteCommand message. Also converts values to other types if specified.
         * @param message ST3215SyncWriteCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.ST3215SyncWriteCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ST3215SyncWriteCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ST3215SyncWriteCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    namespace ST3215SyncWriteCommand {

        /** Properties of a MotorWrite. */
        interface IMotorWrite {

            /** MotorWrite motorId */
            motorId?: (number|null);

            /** MotorWrite value */
            value?: (Uint8Array|null);
        }

        /** Represents a MotorWrite. */
        class MotorWrite implements IMotorWrite {

            /**
             * Constructs a new MotorWrite.
             * @param [properties] Properties to set
             */
            constructor(properties?: st3215.ST3215SyncWriteCommand.IMotorWrite);

            /** MotorWrite motorId. */
            public motorId: number;

            /** MotorWrite value. */
            public value: Uint8Array;

            /**
             * Creates a new MotorWrite instance using the specified properties.
             * @param [properties] Properties to set
             * @returns MotorWrite instance
             */
            public static create(properties?: st3215.ST3215SyncWriteCommand.IMotorWrite): st3215.ST3215SyncWriteCommand.MotorWrite;

            /**
             * Encodes the specified MotorWrite message. Does not implicitly {@link st3215.ST3215SyncWriteCommand.MotorWrite.verify|verify} messages.
             * @param message MotorWrite message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encode(message: st3215.ST3215SyncWriteCommand.IMotorWrite, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Encodes the specified MotorWrite message, length delimited. Does not implicitly {@link st3215.ST3215SyncWriteCommand.MotorWrite.verify|verify} messages.
             * @param message MotorWrite message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encodeDelimited(message: st3215.ST3215SyncWriteCommand.IMotorWrite, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Decodes a MotorWrite message from the specified reader or buffer.
             * @param reader Reader or buffer to decode from
             * @param [length] Message length if known beforehand
             * @returns MotorWrite
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.ST3215SyncWriteCommand.MotorWrite;

            /**
             * Decodes a MotorWrite message from the specified reader or buffer, length delimited.
             * @param reader Reader or buffer to decode from
             * @returns MotorWrite
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.ST3215SyncWriteCommand.MotorWrite;

            /**
             * Verifies a MotorWrite message.
             * @param message Plain object to verify
             * @returns `null` if valid, otherwise the reason why it is not
             */
            public static verify(message: { [k: string]: any }): (string|null);

            /**
             * Creates a MotorWrite message from a plain object. Also converts values to their respective internal types.
             * @param object Plain object
             * @returns MotorWrite
             */
            public static fromObject(object: { [k: string]: any }): st3215.ST3215SyncWriteCommand.MotorWrite;

            /**
             * Creates a plain object from a MotorWrite message. Also converts values to other types if specified.
             * @param message MotorWrite
             * @param [options] Conversion options
             * @returns Plain object
             */
            public static toObject(message: st3215.ST3215SyncWriteCommand.MotorWrite, options?: $protobuf.IConversionOptions): { [k: string]: any };

            /**
             * Converts this MotorWrite to JSON.
             * @returns JSON object
             */
            public toJSON(): { [k: string]: any };

            /**
             * Gets the default type url for MotorWrite
             * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
             * @returns The default type url
             */
            public static getTypeUrl(typeUrlPrefix?: string): string;
        }
    }

    /** Properties of a ST3215ResetCommand. */
    interface IST3215ResetCommand {

        /** ST3215ResetCommand portName */
        portName?: (string|null);

        /** ST3215ResetCommand motorId */
        motorId?: (number|null);
    }

    /** Represents a ST3215ResetCommand. */
    class ST3215ResetCommand implements IST3215ResetCommand {

        /**
         * Constructs a new ST3215ResetCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IST3215ResetCommand);

        /** ST3215ResetCommand portName. */
        public portName: string;

        /** ST3215ResetCommand motorId. */
        public motorId: number;

        /**
         * Creates a new ST3215ResetCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ST3215ResetCommand instance
         */
        public static create(properties?: st3215.IST3215ResetCommand): st3215.ST3215ResetCommand;

        /**
         * Encodes the specified ST3215ResetCommand message. Does not implicitly {@link st3215.ST3215ResetCommand.verify|verify} messages.
         * @param message ST3215ResetCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IST3215ResetCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ST3215ResetCommand message, length delimited. Does not implicitly {@link st3215.ST3215ResetCommand.verify|verify} messages.
         * @param message ST3215ResetCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IST3215ResetCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ST3215ResetCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ST3215ResetCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.ST3215ResetCommand;

        /**
         * Decodes a ST3215ResetCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ST3215ResetCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.ST3215ResetCommand;

        /**
         * Verifies a ST3215ResetCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ST3215ResetCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ST3215ResetCommand
         */
        public static fromObject(object: { [k: string]: any }): st3215.ST3215ResetCommand;

        /**
         * Creates a plain object from a ST3215ResetCommand message. Also converts values to other types if specified.
         * @param message ST3215ResetCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.ST3215ResetCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ST3215ResetCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ST3215ResetCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** MetaEnvelopeType enum. */
    enum MetaEnvelopeType {
        MET_UNKNOWN = 0,
        MET_RESET_CALIBRATION = 1,
        MET_FREEZE_CALIBRATION = 2
    }

    /** Properties of a MotorArc. */
    interface IMotorArc {

        /** MotorArc motorId */
        motorId?: (number|null);

        /** MotorArc minAngle */
        minAngle?: (number|null);

        /** MotorArc maxAngle */
        maxAngle?: (number|null);

        /** MotorArc rangeFreezed */
        rangeFreezed?: (boolean|null);

        /** MotorArc positions */
        positions?: (number[]|null);
    }

    /** Represents a MotorArc. */
    class MotorArc implements IMotorArc {

        /**
         * Constructs a new MotorArc.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IMotorArc);

        /** MotorArc motorId. */
        public motorId: number;

        /** MotorArc minAngle. */
        public minAngle: number;

        /** MotorArc maxAngle. */
        public maxAngle: number;

        /** MotorArc rangeFreezed. */
        public rangeFreezed: boolean;

        /** MotorArc positions. */
        public positions: number[];

        /**
         * Creates a new MotorArc instance using the specified properties.
         * @param [properties] Properties to set
         * @returns MotorArc instance
         */
        public static create(properties?: st3215.IMotorArc): st3215.MotorArc;

        /**
         * Encodes the specified MotorArc message. Does not implicitly {@link st3215.MotorArc.verify|verify} messages.
         * @param message MotorArc message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IMotorArc, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified MotorArc message, length delimited. Does not implicitly {@link st3215.MotorArc.verify|verify} messages.
         * @param message MotorArc message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IMotorArc, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a MotorArc message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns MotorArc
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.MotorArc;

        /**
         * Decodes a MotorArc message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns MotorArc
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.MotorArc;

        /**
         * Verifies a MotorArc message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a MotorArc message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns MotorArc
         */
        public static fromObject(object: { [k: string]: any }): st3215.MotorArc;

        /**
         * Creates a plain object from a MotorArc message. Also converts values to other types if specified.
         * @param message MotorArc
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.MotorArc, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this MotorArc to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for MotorArc
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ST3215PortStuck. */
    interface IST3215PortStuck {

        /** ST3215PortStuck operation */
        operation?: (st3215.ST3215PortStuck.Operation|null);

        /** ST3215PortStuck waitedMs */
        waitedMs?: (number|null);

        /** ST3215PortStuck otherPorts */
        otherPorts?: (string[]|null);

        /** ST3215PortStuck description */
        description?: (string|null);
    }

    /** Represents a ST3215PortStuck. */
    class ST3215PortStuck implements IST3215PortStuck {

        /**
         * Constructs a new ST3215PortStuck.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IST3215PortStuck);

        /** ST3215PortStuck operation. */
        public operation: st3215.ST3215PortStuck.Operation;

        /** ST3215PortStuck waitedMs. */
        public waitedMs: number;

        /** ST3215PortStuck otherPorts. */
        public otherPorts: string[];

        /** ST3215PortStuck description. */
        public description: string;

        /**
         * Creates a new ST3215PortStuck instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ST3215PortStuck instance
         */
        public static create(properties?: st3215.IST3215PortStuck): st3215.ST3215PortStuck;

        /**
         * Encodes the specified ST3215PortStuck message. Does not implicitly {@link st3215.ST3215PortStuck.verify|verify} messages.
         * @param message ST3215PortStuck message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IST3215PortStuck, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ST3215PortStuck message, length delimited. Does not implicitly {@link st3215.ST3215PortStuck.verify|verify} messages.
         * @param message ST3215PortStuck message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IST3215PortStuck, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ST3215PortStuck message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ST3215PortStuck
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.ST3215PortStuck;

        /**
         * Decodes a ST3215PortStuck message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ST3215PortStuck
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.ST3215PortStuck;

        /**
         * Verifies a ST3215PortStuck message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ST3215PortStuck message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ST3215PortStuck
         */
        public static fromObject(object: { [k: string]: any }): st3215.ST3215PortStuck;

        /**
         * Creates a plain object from a ST3215PortStuck message. Also converts values to other types if specified.
         * @param message ST3215PortStuck
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.ST3215PortStuck, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ST3215PortStuck to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ST3215PortStuck
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    namespace ST3215PortStuck {

        /** Operation enum. */
        enum Operation {
            PSO_UNKNOWN = 0,
            PSO_OPEN = 1,
            PSO_CLOSE = 2
        }
    }

    /** Properties of a ST3215Error. */
    interface IST3215Error {

        /** ST3215Error kind */
        kind?: (st3215.ST3215Error.ST3215ErrorKind|null);

        /** ST3215Error commandPacket */
        commandPacket?: (Uint8Array|null);

        /** ST3215Error responsePacket */
        responsePacket?: (Uint8Array|null);

        /** ST3215Error description */
        description?: (string|null);

        /** ST3215Error servo */
        servo?: (st3215.ST3215Error.ServoErrorType[]|null);
    }

    /** Represents a ST3215Error. */
    class ST3215Error implements IST3215Error {

        /**
         * Constructs a new ST3215Error.
         * @param [properties] Properties to set
         */
        constructor(properties?: st3215.IST3215Error);

        /** ST3215Error kind. */
        public kind: st3215.ST3215Error.ST3215ErrorKind;

        /** ST3215Error commandPacket. */
        public commandPacket: Uint8Array;

        /** ST3215Error responsePacket. */
        public responsePacket: Uint8Array;

        /** ST3215Error description. */
        public description: string;

        /** ST3215Error servo. */
        public servo: st3215.ST3215Error.ServoErrorType[];

        /**
         * Creates a new ST3215Error instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ST3215Error instance
         */
        public static create(properties?: st3215.IST3215Error): st3215.ST3215Error;

        /**
         * Encodes the specified ST3215Error message. Does not implicitly {@link st3215.ST3215Error.verify|verify} messages.
         * @param message ST3215Error message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: st3215.IST3215Error, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ST3215Error message, length delimited. Does not implicitly {@link st3215.ST3215Error.verify|verify} messages.
         * @param message ST3215Error message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: st3215.IST3215Error, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ST3215Error message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ST3215Error
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): st3215.ST3215Error;

        /**
         * Decodes a ST3215Error message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ST3215Error
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): st3215.ST3215Error;

        /**
         * Verifies a ST3215Error message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ST3215Error message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ST3215Error
         */
        public static fromObject(object: { [k: string]: any }): st3215.ST3215Error;

        /**
         * Creates a plain object from a ST3215Error message. Also converts values to other types if specified.
         * @param message ST3215Error
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: st3215.ST3215Error, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ST3215Error to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ST3215Error
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    namespace ST3215Error {

        /** ServoErrorType enum. */
        enum ServoErrorType {
            SET_INSTRUCTION = 0,
            SET_OVERLOAD = 1,
            SET_CHECKSUM = 2,
            SET_RANGE = 3,
            SET_OVERHEAT = 4,
            SET_ANGLE_LIMIT = 5,
            SET_VOLTAGE = 6
        }

        /** ST3215ErrorKind enum. */
        enum ST3215ErrorKind {
            SEK_IO = 0,
            SEK_INVALID_HEADER = 1,
            SEK_INVALID_CHECKSUM = 2,
            SEK_SERVO_ERROR = 3,
            SEK_MOTOR_ID_ERROR = 4,
            SEK_INVALID_DATA = 5,
            SEK_TIMEOUT = 6
        }
    }
}

/** Namespace vesc_trampa. */
export namespace vesc_trampa {

    /** VescTrampaSignalType enum. */
    enum VescTrampaSignalType {
        VESC_TRAMPA_SIGNAL_TYPE_UNSPECIFIED = 0,
        VESC_TRAMPA_BOARD_CONNECT = 1,
        VESC_TRAMPA_BOARD_DISCONNECT = 2,
        VESC_TRAMPA_BOARD_PACKET = 3,
        VESC_TRAMPA_COMMAND = 4,
        VESC_TRAMPA_COMMAND_SUCCESS = 5,
        VESC_TRAMPA_COMMAND_REJECTED = 6,
        VESC_TRAMPA_COMMAND_FAILED = 7,
        VESC_TRAMPA_COMMAND_DONE = 8
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope signalType */
        signalType?: (vesc_trampa.VescTrampaSignalType|null);

        /** RxEnvelope board */
        board?: (vesc_trampa.IVescTrampaBoard|null);

        /** RxEnvelope boardPacket */
        boardPacket?: (vesc_trampa.IVescTrampaBoardPacket|null);

        /** RxEnvelope command */
        command?: (vesc_trampa.ITxEnvelope|null);

        /** RxEnvelope error */
        error?: (string|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: vesc_trampa.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope signalType. */
        public signalType: vesc_trampa.VescTrampaSignalType;

        /** RxEnvelope board. */
        public board?: (vesc_trampa.IVescTrampaBoard|null);

        /** RxEnvelope boardPacket. */
        public boardPacket?: (vesc_trampa.IVescTrampaBoardPacket|null);

        /** RxEnvelope command. */
        public command?: (vesc_trampa.ITxEnvelope|null);

        /** RxEnvelope error. */
        public error: string;

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: vesc_trampa.IRxEnvelope): vesc_trampa.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link vesc_trampa.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: vesc_trampa.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link vesc_trampa.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: vesc_trampa.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): vesc_trampa.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): vesc_trampa.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): vesc_trampa.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: vesc_trampa.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a TxEnvelope. */
    interface ITxEnvelope {

        /** TxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** TxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** TxEnvelope appStartId */
        appStartId?: (Long|null);

        /** TxEnvelope targetBoardUuid */
        targetBoardUuid?: (Uint8Array|null);

        /** TxEnvelope commandId */
        commandId?: (Uint8Array|null);

        /** TxEnvelope motorMode */
        motorMode?: (vesc_trampa.IVescTrampaMotorModeCommand|null);

        /** TxEnvelope boardCommands */
        boardCommands?: (vesc_trampa.IVescTrampaBoardCommand[]|null);
    }

    /** Represents a TxEnvelope. */
    class TxEnvelope implements ITxEnvelope {

        /**
         * Constructs a new TxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: vesc_trampa.ITxEnvelope);

        /** TxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** TxEnvelope localStampNs. */
        public localStampNs: Long;

        /** TxEnvelope appStartId. */
        public appStartId: Long;

        /** TxEnvelope targetBoardUuid. */
        public targetBoardUuid: Uint8Array;

        /** TxEnvelope commandId. */
        public commandId: Uint8Array;

        /** TxEnvelope motorMode. */
        public motorMode?: (vesc_trampa.IVescTrampaMotorModeCommand|null);

        /** TxEnvelope boardCommands. */
        public boardCommands: vesc_trampa.IVescTrampaBoardCommand[];

        /**
         * Creates a new TxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TxEnvelope instance
         */
        public static create(properties?: vesc_trampa.ITxEnvelope): vesc_trampa.TxEnvelope;

        /**
         * Encodes the specified TxEnvelope message. Does not implicitly {@link vesc_trampa.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: vesc_trampa.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TxEnvelope message, length delimited. Does not implicitly {@link vesc_trampa.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: vesc_trampa.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): vesc_trampa.TxEnvelope;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): vesc_trampa.TxEnvelope;

        /**
         * Verifies a TxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): vesc_trampa.TxEnvelope;

        /**
         * Creates a plain object from a TxEnvelope message. Also converts values to other types if specified.
         * @param message TxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: vesc_trampa.TxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for TxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Command. */
    interface ICommand {

        /** Command targetBoardUuid */
        targetBoardUuid?: (Uint8Array|null);

        /** Command motorMode */
        motorMode?: (vesc_trampa.IVescTrampaMotorModeCommand|null);

        /** Command boardCommands */
        boardCommands?: (vesc_trampa.IVescTrampaBoardCommand[]|null);
    }

    /** Represents a Command. */
    class Command implements ICommand {

        /**
         * Constructs a new Command.
         * @param [properties] Properties to set
         */
        constructor(properties?: vesc_trampa.ICommand);

        /** Command targetBoardUuid. */
        public targetBoardUuid: Uint8Array;

        /** Command motorMode. */
        public motorMode?: (vesc_trampa.IVescTrampaMotorModeCommand|null);

        /** Command boardCommands. */
        public boardCommands: vesc_trampa.IVescTrampaBoardCommand[];

        /**
         * Creates a new Command instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Command instance
         */
        public static create(properties?: vesc_trampa.ICommand): vesc_trampa.Command;

        /**
         * Encodes the specified Command message. Does not implicitly {@link vesc_trampa.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: vesc_trampa.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Command message, length delimited. Does not implicitly {@link vesc_trampa.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: vesc_trampa.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Command message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): vesc_trampa.Command;

        /**
         * Decodes a Command message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): vesc_trampa.Command;

        /**
         * Verifies a Command message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Command message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Command
         */
        public static fromObject(object: { [k: string]: any }): vesc_trampa.Command;

        /**
         * Creates a plain object from a Command message. Also converts values to other types if specified.
         * @param message Command
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: vesc_trampa.Command, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Command to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Command
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a VescTrampaBoardCommand. */
    interface IVescTrampaBoardCommand {

        /** VescTrampaBoardCommand payload */
        payload?: (Uint8Array|null);

        /** VescTrampaBoardCommand responseExpected */
        responseExpected?: (boolean|null);

        /** VescTrampaBoardCommand durationMs */
        durationMs?: (number|null);

        /** VescTrampaBoardCommand motorModeAfter */
        motorModeAfter?: (vesc_trampa.IVescTrampaMotorModeCommand|null);
    }

    /** Represents a VescTrampaBoardCommand. */
    class VescTrampaBoardCommand implements IVescTrampaBoardCommand {

        /**
         * Constructs a new VescTrampaBoardCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: vesc_trampa.IVescTrampaBoardCommand);

        /** VescTrampaBoardCommand payload. */
        public payload: Uint8Array;

        /** VescTrampaBoardCommand responseExpected. */
        public responseExpected: boolean;

        /** VescTrampaBoardCommand durationMs. */
        public durationMs: number;

        /** VescTrampaBoardCommand motorModeAfter. */
        public motorModeAfter?: (vesc_trampa.IVescTrampaMotorModeCommand|null);

        /**
         * Creates a new VescTrampaBoardCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns VescTrampaBoardCommand instance
         */
        public static create(properties?: vesc_trampa.IVescTrampaBoardCommand): vesc_trampa.VescTrampaBoardCommand;

        /**
         * Encodes the specified VescTrampaBoardCommand message. Does not implicitly {@link vesc_trampa.VescTrampaBoardCommand.verify|verify} messages.
         * @param message VescTrampaBoardCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: vesc_trampa.IVescTrampaBoardCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified VescTrampaBoardCommand message, length delimited. Does not implicitly {@link vesc_trampa.VescTrampaBoardCommand.verify|verify} messages.
         * @param message VescTrampaBoardCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: vesc_trampa.IVescTrampaBoardCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a VescTrampaBoardCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns VescTrampaBoardCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): vesc_trampa.VescTrampaBoardCommand;

        /**
         * Decodes a VescTrampaBoardCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns VescTrampaBoardCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): vesc_trampa.VescTrampaBoardCommand;

        /**
         * Verifies a VescTrampaBoardCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a VescTrampaBoardCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns VescTrampaBoardCommand
         */
        public static fromObject(object: { [k: string]: any }): vesc_trampa.VescTrampaBoardCommand;

        /**
         * Creates a plain object from a VescTrampaBoardCommand message. Also converts values to other types if specified.
         * @param message VescTrampaBoardCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: vesc_trampa.VescTrampaBoardCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this VescTrampaBoardCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for VescTrampaBoardCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** VescTrampaMotorMode enum. */
    enum VescTrampaMotorMode {
        VESC_TRAMPA_MOTOR_MODE_UNSPECIFIED = 0,
        VESC_TRAMPA_MOTOR_MODE_HOLD = 1
    }

    /** Properties of a VescTrampaMotorModeCommand. */
    interface IVescTrampaMotorModeCommand {

        /** VescTrampaMotorModeCommand mode */
        mode?: (vesc_trampa.VescTrampaMotorMode|null);
    }

    /** Represents a VescTrampaMotorModeCommand. */
    class VescTrampaMotorModeCommand implements IVescTrampaMotorModeCommand {

        /**
         * Constructs a new VescTrampaMotorModeCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: vesc_trampa.IVescTrampaMotorModeCommand);

        /** VescTrampaMotorModeCommand mode. */
        public mode: vesc_trampa.VescTrampaMotorMode;

        /**
         * Creates a new VescTrampaMotorModeCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns VescTrampaMotorModeCommand instance
         */
        public static create(properties?: vesc_trampa.IVescTrampaMotorModeCommand): vesc_trampa.VescTrampaMotorModeCommand;

        /**
         * Encodes the specified VescTrampaMotorModeCommand message. Does not implicitly {@link vesc_trampa.VescTrampaMotorModeCommand.verify|verify} messages.
         * @param message VescTrampaMotorModeCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: vesc_trampa.IVescTrampaMotorModeCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified VescTrampaMotorModeCommand message, length delimited. Does not implicitly {@link vesc_trampa.VescTrampaMotorModeCommand.verify|verify} messages.
         * @param message VescTrampaMotorModeCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: vesc_trampa.IVescTrampaMotorModeCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a VescTrampaMotorModeCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns VescTrampaMotorModeCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): vesc_trampa.VescTrampaMotorModeCommand;

        /**
         * Decodes a VescTrampaMotorModeCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns VescTrampaMotorModeCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): vesc_trampa.VescTrampaMotorModeCommand;

        /**
         * Verifies a VescTrampaMotorModeCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a VescTrampaMotorModeCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns VescTrampaMotorModeCommand
         */
        public static fromObject(object: { [k: string]: any }): vesc_trampa.VescTrampaMotorModeCommand;

        /**
         * Creates a plain object from a VescTrampaMotorModeCommand message. Also converts values to other types if specified.
         * @param message VescTrampaMotorModeCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: vesc_trampa.VescTrampaMotorModeCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this VescTrampaMotorModeCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for VescTrampaMotorModeCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a VescTrampaBoardPacket. */
    interface IVescTrampaBoardPacket {

        /** VescTrampaBoardPacket startByte */
        startByte?: (number|null);

        /** VescTrampaBoardPacket payloadLen */
        payloadLen?: (number|null);

        /** VescTrampaBoardPacket commandId */
        commandId?: (number|null);

        /** VescTrampaBoardPacket payload */
        payload?: (Uint8Array|null);

        /** VescTrampaBoardPacket crc */
        crc?: (number|null);

        /** VescTrampaBoardPacket endByte */
        endByte?: (number|null);
    }

    /** Represents a VescTrampaBoardPacket. */
    class VescTrampaBoardPacket implements IVescTrampaBoardPacket {

        /**
         * Constructs a new VescTrampaBoardPacket.
         * @param [properties] Properties to set
         */
        constructor(properties?: vesc_trampa.IVescTrampaBoardPacket);

        /** VescTrampaBoardPacket startByte. */
        public startByte: number;

        /** VescTrampaBoardPacket payloadLen. */
        public payloadLen: number;

        /** VescTrampaBoardPacket commandId. */
        public commandId: number;

        /** VescTrampaBoardPacket payload. */
        public payload: Uint8Array;

        /** VescTrampaBoardPacket crc. */
        public crc: number;

        /** VescTrampaBoardPacket endByte. */
        public endByte: number;

        /**
         * Creates a new VescTrampaBoardPacket instance using the specified properties.
         * @param [properties] Properties to set
         * @returns VescTrampaBoardPacket instance
         */
        public static create(properties?: vesc_trampa.IVescTrampaBoardPacket): vesc_trampa.VescTrampaBoardPacket;

        /**
         * Encodes the specified VescTrampaBoardPacket message. Does not implicitly {@link vesc_trampa.VescTrampaBoardPacket.verify|verify} messages.
         * @param message VescTrampaBoardPacket message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: vesc_trampa.IVescTrampaBoardPacket, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified VescTrampaBoardPacket message, length delimited. Does not implicitly {@link vesc_trampa.VescTrampaBoardPacket.verify|verify} messages.
         * @param message VescTrampaBoardPacket message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: vesc_trampa.IVescTrampaBoardPacket, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a VescTrampaBoardPacket message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns VescTrampaBoardPacket
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): vesc_trampa.VescTrampaBoardPacket;

        /**
         * Decodes a VescTrampaBoardPacket message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns VescTrampaBoardPacket
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): vesc_trampa.VescTrampaBoardPacket;

        /**
         * Verifies a VescTrampaBoardPacket message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a VescTrampaBoardPacket message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns VescTrampaBoardPacket
         */
        public static fromObject(object: { [k: string]: any }): vesc_trampa.VescTrampaBoardPacket;

        /**
         * Creates a plain object from a VescTrampaBoardPacket message. Also converts values to other types if specified.
         * @param message VescTrampaBoardPacket
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: vesc_trampa.VescTrampaBoardPacket, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this VescTrampaBoardPacket to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for VescTrampaBoardPacket
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an InferenceState. */
    interface IInferenceState {

        /** InferenceState lastInferenceQueuePtr */
        lastInferenceQueuePtr?: (Uint8Array|null);

        /** InferenceState boards */
        boards?: (vesc_trampa.InferenceState.IBoardState[]|null);
    }

    /** Represents an InferenceState. */
    class InferenceState implements IInferenceState {

        /**
         * Constructs a new InferenceState.
         * @param [properties] Properties to set
         */
        constructor(properties?: vesc_trampa.IInferenceState);

        /** InferenceState lastInferenceQueuePtr. */
        public lastInferenceQueuePtr: Uint8Array;

        /** InferenceState boards. */
        public boards: vesc_trampa.InferenceState.IBoardState[];

        /**
         * Creates a new InferenceState instance using the specified properties.
         * @param [properties] Properties to set
         * @returns InferenceState instance
         */
        public static create(properties?: vesc_trampa.IInferenceState): vesc_trampa.InferenceState;

        /**
         * Encodes the specified InferenceState message. Does not implicitly {@link vesc_trampa.InferenceState.verify|verify} messages.
         * @param message InferenceState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: vesc_trampa.IInferenceState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified InferenceState message, length delimited. Does not implicitly {@link vesc_trampa.InferenceState.verify|verify} messages.
         * @param message InferenceState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: vesc_trampa.IInferenceState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an InferenceState message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns InferenceState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): vesc_trampa.InferenceState;

        /**
         * Decodes an InferenceState message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns InferenceState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): vesc_trampa.InferenceState;

        /**
         * Verifies an InferenceState message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an InferenceState message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns InferenceState
         */
        public static fromObject(object: { [k: string]: any }): vesc_trampa.InferenceState;

        /**
         * Creates a plain object from an InferenceState message. Also converts values to other types if specified.
         * @param message InferenceState
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: vesc_trampa.InferenceState, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this InferenceState to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for InferenceState
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    namespace InferenceState {

        /** Properties of a BoardState. */
        interface IBoardState {

            /** BoardState board */
            board?: (vesc_trampa.IVescTrampaBoard|null);

            /** BoardState motorMode */
            motorMode?: (vesc_trampa.VescTrampaMotorMode|null);

            /** BoardState monotonicStampNs */
            monotonicStampNs?: (Long|null);

            /** BoardState localStampNs */
            localStampNs?: (Long|null);

            /** BoardState appStartId */
            appStartId?: (Long|null);

            /** BoardState valuesPayload */
            valuesPayload?: (Uint8Array|null);

            /** BoardState valuesRxPointer */
            valuesRxPointer?: (Uint8Array|null);

            /** BoardState valuesMonotonicStampNs */
            valuesMonotonicStampNs?: (Long|null);

            /** BoardState valuesLocalStampNs */
            valuesLocalStampNs?: (Long|null);

            /** BoardState valuesAppStartId */
            valuesAppStartId?: (Long|null);
        }

        /** Represents a BoardState. */
        class BoardState implements IBoardState {

            /**
             * Constructs a new BoardState.
             * @param [properties] Properties to set
             */
            constructor(properties?: vesc_trampa.InferenceState.IBoardState);

            /** BoardState board. */
            public board?: (vesc_trampa.IVescTrampaBoard|null);

            /** BoardState motorMode. */
            public motorMode: vesc_trampa.VescTrampaMotorMode;

            /** BoardState monotonicStampNs. */
            public monotonicStampNs: Long;

            /** BoardState localStampNs. */
            public localStampNs: Long;

            /** BoardState appStartId. */
            public appStartId: Long;

            /** BoardState valuesPayload. */
            public valuesPayload: Uint8Array;

            /** BoardState valuesRxPointer. */
            public valuesRxPointer: Uint8Array;

            /** BoardState valuesMonotonicStampNs. */
            public valuesMonotonicStampNs: Long;

            /** BoardState valuesLocalStampNs. */
            public valuesLocalStampNs: Long;

            /** BoardState valuesAppStartId. */
            public valuesAppStartId: Long;

            /**
             * Creates a new BoardState instance using the specified properties.
             * @param [properties] Properties to set
             * @returns BoardState instance
             */
            public static create(properties?: vesc_trampa.InferenceState.IBoardState): vesc_trampa.InferenceState.BoardState;

            /**
             * Encodes the specified BoardState message. Does not implicitly {@link vesc_trampa.InferenceState.BoardState.verify|verify} messages.
             * @param message BoardState message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encode(message: vesc_trampa.InferenceState.IBoardState, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Encodes the specified BoardState message, length delimited. Does not implicitly {@link vesc_trampa.InferenceState.BoardState.verify|verify} messages.
             * @param message BoardState message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encodeDelimited(message: vesc_trampa.InferenceState.IBoardState, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Decodes a BoardState message from the specified reader or buffer.
             * @param reader Reader or buffer to decode from
             * @param [length] Message length if known beforehand
             * @returns BoardState
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): vesc_trampa.InferenceState.BoardState;

            /**
             * Decodes a BoardState message from the specified reader or buffer, length delimited.
             * @param reader Reader or buffer to decode from
             * @returns BoardState
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): vesc_trampa.InferenceState.BoardState;

            /**
             * Verifies a BoardState message.
             * @param message Plain object to verify
             * @returns `null` if valid, otherwise the reason why it is not
             */
            public static verify(message: { [k: string]: any }): (string|null);

            /**
             * Creates a BoardState message from a plain object. Also converts values to their respective internal types.
             * @param object Plain object
             * @returns BoardState
             */
            public static fromObject(object: { [k: string]: any }): vesc_trampa.InferenceState.BoardState;

            /**
             * Creates a plain object from a BoardState message. Also converts values to other types if specified.
             * @param message BoardState
             * @param [options] Conversion options
             * @returns Plain object
             */
            public static toObject(message: vesc_trampa.InferenceState.BoardState, options?: $protobuf.IConversionOptions): { [k: string]: any };

            /**
             * Converts this BoardState to JSON.
             * @returns JSON object
             */
            public toJSON(): { [k: string]: any };

            /**
             * Gets the default type url for BoardState
             * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
             * @returns The default type url
             */
            public static getTypeUrl(typeUrlPrefix?: string): string;
        }
    }

    /** Properties of a VescTrampaBoard. */
    interface IVescTrampaBoard {

        /** VescTrampaBoard portName */
        portName?: (string|null);

        /** VescTrampaBoard vid */
        vid?: (number|null);

        /** VescTrampaBoard pid */
        pid?: (number|null);

        /** VescTrampaBoard serialNumber */
        serialNumber?: (string|null);

        /** VescTrampaBoard manufacturer */
        manufacturer?: (string|null);

        /** VescTrampaBoard product */
        product?: (string|null);

        /** VescTrampaBoard portBaudRate */
        portBaudRate?: (number|null);

        /** VescTrampaBoard firmwareMajor */
        firmwareMajor?: (number|null);

        /** VescTrampaBoard firmwareMinor */
        firmwareMinor?: (number|null);

        /** VescTrampaBoard hardwareName */
        hardwareName?: (string|null);

        /** VescTrampaBoard uuid */
        uuid?: (Uint8Array|null);

        /** VescTrampaBoard pairingDone */
        pairingDone?: (boolean|null);

        /** VescTrampaBoard testVersionNumber */
        testVersionNumber?: (number|null);

        /** VescTrampaBoard hardwareType */
        hardwareType?: (number|null);

        /** VescTrampaBoard customConfigCount */
        customConfigCount?: (number|null);

        /** VescTrampaBoard hasPhaseFilters */
        hasPhaseFilters?: (boolean|null);

        /** VescTrampaBoard qmlHw */
        qmlHw?: (number|null);

        /** VescTrampaBoard qmlApp */
        qmlApp?: (number|null);

        /** VescTrampaBoard nrfFlags */
        nrfFlags?: (number|null);

        /** VescTrampaBoard firmwareName */
        firmwareName?: (string|null);

        /** VescTrampaBoard hardwareConfigCrc */
        hardwareConfigCrc?: (number|null);

        /** VescTrampaBoard firmwareInfoExtraBytes */
        firmwareInfoExtraBytes?: (Uint8Array|null);

        /** VescTrampaBoard firmwareInfoRawPayload */
        firmwareInfoRawPayload?: (Uint8Array|null);
    }

    /** Represents a VescTrampaBoard. */
    class VescTrampaBoard implements IVescTrampaBoard {

        /**
         * Constructs a new VescTrampaBoard.
         * @param [properties] Properties to set
         */
        constructor(properties?: vesc_trampa.IVescTrampaBoard);

        /** VescTrampaBoard portName. */
        public portName: string;

        /** VescTrampaBoard vid. */
        public vid: number;

        /** VescTrampaBoard pid. */
        public pid: number;

        /** VescTrampaBoard serialNumber. */
        public serialNumber: string;

        /** VescTrampaBoard manufacturer. */
        public manufacturer: string;

        /** VescTrampaBoard product. */
        public product: string;

        /** VescTrampaBoard portBaudRate. */
        public portBaudRate: number;

        /** VescTrampaBoard firmwareMajor. */
        public firmwareMajor: number;

        /** VescTrampaBoard firmwareMinor. */
        public firmwareMinor: number;

        /** VescTrampaBoard hardwareName. */
        public hardwareName: string;

        /** VescTrampaBoard uuid. */
        public uuid: Uint8Array;

        /** VescTrampaBoard pairingDone. */
        public pairingDone: boolean;

        /** VescTrampaBoard testVersionNumber. */
        public testVersionNumber: number;

        /** VescTrampaBoard hardwareType. */
        public hardwareType: number;

        /** VescTrampaBoard customConfigCount. */
        public customConfigCount: number;

        /** VescTrampaBoard hasPhaseFilters. */
        public hasPhaseFilters: boolean;

        /** VescTrampaBoard qmlHw. */
        public qmlHw: number;

        /** VescTrampaBoard qmlApp. */
        public qmlApp: number;

        /** VescTrampaBoard nrfFlags. */
        public nrfFlags: number;

        /** VescTrampaBoard firmwareName. */
        public firmwareName: string;

        /** VescTrampaBoard hardwareConfigCrc. */
        public hardwareConfigCrc: number;

        /** VescTrampaBoard firmwareInfoExtraBytes. */
        public firmwareInfoExtraBytes: Uint8Array;

        /** VescTrampaBoard firmwareInfoRawPayload. */
        public firmwareInfoRawPayload: Uint8Array;

        /**
         * Creates a new VescTrampaBoard instance using the specified properties.
         * @param [properties] Properties to set
         * @returns VescTrampaBoard instance
         */
        public static create(properties?: vesc_trampa.IVescTrampaBoard): vesc_trampa.VescTrampaBoard;

        /**
         * Encodes the specified VescTrampaBoard message. Does not implicitly {@link vesc_trampa.VescTrampaBoard.verify|verify} messages.
         * @param message VescTrampaBoard message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: vesc_trampa.IVescTrampaBoard, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified VescTrampaBoard message, length delimited. Does not implicitly {@link vesc_trampa.VescTrampaBoard.verify|verify} messages.
         * @param message VescTrampaBoard message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: vesc_trampa.IVescTrampaBoard, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a VescTrampaBoard message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns VescTrampaBoard
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): vesc_trampa.VescTrampaBoard;

        /**
         * Decodes a VescTrampaBoard message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns VescTrampaBoard
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): vesc_trampa.VescTrampaBoard;

        /**
         * Verifies a VescTrampaBoard message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a VescTrampaBoard message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns VescTrampaBoard
         */
        public static fromObject(object: { [k: string]: any }): vesc_trampa.VescTrampaBoard;

        /**
         * Creates a plain object from a VescTrampaBoard message. Also converts values to other types if specified.
         * @param message VescTrampaBoard
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: vesc_trampa.VescTrampaBoard, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this VescTrampaBoard to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for VescTrampaBoard
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace usbvideo. */
export namespace usbvideo {

    /** RxEnvelopeType enum. */
    enum RxEnvelopeType {
        ET_FRAMES = 0,
        ET_DEVICE_CONNECTED = 1,
        ET_DEVICE_RECORDING_START = 3,
        ET_DEVICE_RECORDING_END = 4,
        ET_DEVICE_DISCONNECTED = 5,
        ET_ERROR = 6,
        ET_COMMAND = 7,
        ET_COMMAND_SUCCESS = 8,
        ET_COMMAND_REJECTED = 9,
        ET_COMMAND_FAILED = 10,
        ET_CAPTURE_SESSION = 11,
        ET_DEVICE_DISABLED = 12
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope type */
        type?: (usbvideo.RxEnvelopeType|null);

        /** RxEnvelope stamp */
        stamp?: (frame.IFrameStamp|null);

        /** RxEnvelope camera */
        camera?: (usbvideo.ICamera|null);

        /** RxEnvelope formats */
        formats?: (usbvideo.ICameraFormat[]|null);

        /** RxEnvelope error */
        error?: (string|null);

        /** RxEnvelope lastInferenceQueuePtr */
        lastInferenceQueuePtr?: (Uint8Array|null);

        /** RxEnvelope sessionPtr */
        sessionPtr?: (Uint8Array|null);

        /** RxEnvelope frames */
        frames?: (frame.IFramesPack|null);

        /** RxEnvelope queueId */
        queueId?: (string|null);

        /** RxEnvelope command */
        command?: (usbvideo.ITxEnvelope|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: usbvideo.IRxEnvelope);

        /** RxEnvelope type. */
        public type: usbvideo.RxEnvelopeType;

        /** RxEnvelope stamp. */
        public stamp?: (frame.IFrameStamp|null);

        /** RxEnvelope camera. */
        public camera?: (usbvideo.ICamera|null);

        /** RxEnvelope formats. */
        public formats: usbvideo.ICameraFormat[];

        /** RxEnvelope error. */
        public error: string;

        /** RxEnvelope lastInferenceQueuePtr. */
        public lastInferenceQueuePtr: Uint8Array;

        /** RxEnvelope sessionPtr. */
        public sessionPtr: Uint8Array;

        /** RxEnvelope frames. */
        public frames?: (frame.IFramesPack|null);

        /** RxEnvelope queueId. */
        public queueId: string;

        /** RxEnvelope command. */
        public command?: (usbvideo.ITxEnvelope|null);

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: usbvideo.IRxEnvelope): usbvideo.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link usbvideo.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: usbvideo.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link usbvideo.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: usbvideo.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): usbvideo.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): usbvideo.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): usbvideo.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: usbvideo.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** SetFormatMode enum. */
    enum SetFormatMode {
        SET_FORMAT_MODE_AUTO = 0,
        SET_FORMAT_MODE_MANUAL = 1,
        SET_FORMAT_MODE_NONE = 2
    }

    /** Properties of a SetFormatCommand. */
    interface ISetFormatCommand {

        /** SetFormatCommand mode */
        mode?: (usbvideo.SetFormatMode|null);

        /** SetFormatCommand format */
        format?: (usbvideo.ICameraFormat|null);

        /** SetFormatCommand frameSkip */
        frameSkip?: (number|null);

        /** SetFormatCommand resizeTarget */
        resizeTarget?: (number|null);
    }

    /** Represents a SetFormatCommand. */
    class SetFormatCommand implements ISetFormatCommand {

        /**
         * Constructs a new SetFormatCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: usbvideo.ISetFormatCommand);

        /** SetFormatCommand mode. */
        public mode: usbvideo.SetFormatMode;

        /** SetFormatCommand format. */
        public format?: (usbvideo.ICameraFormat|null);

        /** SetFormatCommand frameSkip. */
        public frameSkip: number;

        /** SetFormatCommand resizeTarget. */
        public resizeTarget: number;

        /**
         * Creates a new SetFormatCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns SetFormatCommand instance
         */
        public static create(properties?: usbvideo.ISetFormatCommand): usbvideo.SetFormatCommand;

        /**
         * Encodes the specified SetFormatCommand message. Does not implicitly {@link usbvideo.SetFormatCommand.verify|verify} messages.
         * @param message SetFormatCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: usbvideo.ISetFormatCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified SetFormatCommand message, length delimited. Does not implicitly {@link usbvideo.SetFormatCommand.verify|verify} messages.
         * @param message SetFormatCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: usbvideo.ISetFormatCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a SetFormatCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns SetFormatCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): usbvideo.SetFormatCommand;

        /**
         * Decodes a SetFormatCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns SetFormatCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): usbvideo.SetFormatCommand;

        /**
         * Verifies a SetFormatCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a SetFormatCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns SetFormatCommand
         */
        public static fromObject(object: { [k: string]: any }): usbvideo.SetFormatCommand;

        /**
         * Creates a plain object from a SetFormatCommand message. Also converts values to other types if specified.
         * @param message SetFormatCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: usbvideo.SetFormatCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this SetFormatCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for SetFormatCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Command. */
    interface ICommand {

        /** Command targetCameraUniqueId */
        targetCameraUniqueId?: (string|null);

        /** Command setFormat */
        setFormat?: (usbvideo.ISetFormatCommand|null);
    }

    /** Represents a Command. */
    class Command implements ICommand {

        /**
         * Constructs a new Command.
         * @param [properties] Properties to set
         */
        constructor(properties?: usbvideo.ICommand);

        /** Command targetCameraUniqueId. */
        public targetCameraUniqueId: string;

        /** Command setFormat. */
        public setFormat?: (usbvideo.ISetFormatCommand|null);

        /**
         * Creates a new Command instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Command instance
         */
        public static create(properties?: usbvideo.ICommand): usbvideo.Command;

        /**
         * Encodes the specified Command message. Does not implicitly {@link usbvideo.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: usbvideo.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Command message, length delimited. Does not implicitly {@link usbvideo.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: usbvideo.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Command message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): usbvideo.Command;

        /**
         * Decodes a Command message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): usbvideo.Command;

        /**
         * Verifies a Command message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Command message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Command
         */
        public static fromObject(object: { [k: string]: any }): usbvideo.Command;

        /**
         * Creates a plain object from a Command message. Also converts values to other types if specified.
         * @param message Command
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: usbvideo.Command, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Command to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Command
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a TxEnvelope. */
    interface ITxEnvelope {

        /** TxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** TxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** TxEnvelope appStartId */
        appStartId?: (Long|null);

        /** TxEnvelope commandId */
        commandId?: (Uint8Array|null);

        /** TxEnvelope targetCameraUniqueId */
        targetCameraUniqueId?: (string|null);

        /** TxEnvelope command */
        command?: (usbvideo.ICommand|null);
    }

    /** Represents a TxEnvelope. */
    class TxEnvelope implements ITxEnvelope {

        /**
         * Constructs a new TxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: usbvideo.ITxEnvelope);

        /** TxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** TxEnvelope localStampNs. */
        public localStampNs: Long;

        /** TxEnvelope appStartId. */
        public appStartId: Long;

        /** TxEnvelope commandId. */
        public commandId: Uint8Array;

        /** TxEnvelope targetCameraUniqueId. */
        public targetCameraUniqueId: string;

        /** TxEnvelope command. */
        public command?: (usbvideo.ICommand|null);

        /**
         * Creates a new TxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TxEnvelope instance
         */
        public static create(properties?: usbvideo.ITxEnvelope): usbvideo.TxEnvelope;

        /**
         * Encodes the specified TxEnvelope message. Does not implicitly {@link usbvideo.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: usbvideo.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TxEnvelope message, length delimited. Does not implicitly {@link usbvideo.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: usbvideo.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): usbvideo.TxEnvelope;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): usbvideo.TxEnvelope;

        /**
         * Verifies a TxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): usbvideo.TxEnvelope;

        /**
         * Creates a plain object from a TxEnvelope message. Also converts values to other types if specified.
         * @param message TxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: usbvideo.TxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for TxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Camera. */
    interface ICamera {

        /** Camera vendorId */
        vendorId?: (number|null);

        /** Camera productId */
        productId?: (number|null);

        /** Camera serialNumber */
        serialNumber?: (string|null);

        /** Camera manufacturer */
        manufacturer?: (string|null);

        /** Camera product */
        product?: (string|null);

        /** Camera busNumber */
        busNumber?: (number|null);

        /** Camera deviceNumber */
        deviceNumber?: (number|null);

        /** Camera uniqueId */
        uniqueId?: (string|null);
    }

    /** Represents a Camera. */
    class Camera implements ICamera {

        /**
         * Constructs a new Camera.
         * @param [properties] Properties to set
         */
        constructor(properties?: usbvideo.ICamera);

        /** Camera vendorId. */
        public vendorId: number;

        /** Camera productId. */
        public productId: number;

        /** Camera serialNumber. */
        public serialNumber: string;

        /** Camera manufacturer. */
        public manufacturer: string;

        /** Camera product. */
        public product: string;

        /** Camera busNumber. */
        public busNumber: number;

        /** Camera deviceNumber. */
        public deviceNumber: number;

        /** Camera uniqueId. */
        public uniqueId: string;

        /**
         * Creates a new Camera instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Camera instance
         */
        public static create(properties?: usbvideo.ICamera): usbvideo.Camera;

        /**
         * Encodes the specified Camera message. Does not implicitly {@link usbvideo.Camera.verify|verify} messages.
         * @param message Camera message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: usbvideo.ICamera, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Camera message, length delimited. Does not implicitly {@link usbvideo.Camera.verify|verify} messages.
         * @param message Camera message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: usbvideo.ICamera, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Camera message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Camera
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): usbvideo.Camera;

        /**
         * Decodes a Camera message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Camera
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): usbvideo.Camera;

        /**
         * Verifies a Camera message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Camera message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Camera
         */
        public static fromObject(object: { [k: string]: any }): usbvideo.Camera;

        /**
         * Creates a plain object from a Camera message. Also converts values to other types if specified.
         * @param message Camera
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: usbvideo.Camera, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Camera to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Camera
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CameraFormat. */
    interface ICameraFormat {

        /** CameraFormat fourcc */
        fourcc?: (number|null);

        /** CameraFormat index */
        index?: (number|null);

        /** CameraFormat width */
        width?: (number|null);

        /** CameraFormat height */
        height?: (number|null);

        /** CameraFormat framesPerSecond */
        framesPerSecond?: (number|null);

        /** CameraFormat guid */
        guid?: (Uint8Array|null);

        /** CameraFormat frameIndex */
        frameIndex?: (number|null);
    }

    /** Represents a CameraFormat. */
    class CameraFormat implements ICameraFormat {

        /**
         * Constructs a new CameraFormat.
         * @param [properties] Properties to set
         */
        constructor(properties?: usbvideo.ICameraFormat);

        /** CameraFormat fourcc. */
        public fourcc: number;

        /** CameraFormat index. */
        public index: number;

        /** CameraFormat width. */
        public width: number;

        /** CameraFormat height. */
        public height: number;

        /** CameraFormat framesPerSecond. */
        public framesPerSecond: number;

        /** CameraFormat guid. */
        public guid: Uint8Array;

        /** CameraFormat frameIndex. */
        public frameIndex: number;

        /**
         * Creates a new CameraFormat instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CameraFormat instance
         */
        public static create(properties?: usbvideo.ICameraFormat): usbvideo.CameraFormat;

        /**
         * Encodes the specified CameraFormat message. Does not implicitly {@link usbvideo.CameraFormat.verify|verify} messages.
         * @param message CameraFormat message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: usbvideo.ICameraFormat, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CameraFormat message, length delimited. Does not implicitly {@link usbvideo.CameraFormat.verify|verify} messages.
         * @param message CameraFormat message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: usbvideo.ICameraFormat, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CameraFormat message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CameraFormat
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): usbvideo.CameraFormat;

        /**
         * Decodes a CameraFormat message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CameraFormat
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): usbvideo.CameraFormat;

        /**
         * Verifies a CameraFormat message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CameraFormat message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CameraFormat
         */
        public static fromObject(object: { [k: string]: any }): usbvideo.CameraFormat;

        /**
         * Creates a plain object from a CameraFormat message. Also converts values to other types if specified.
         * @param message CameraFormat
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: usbvideo.CameraFormat, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CameraFormat to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CameraFormat
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace frame. */
export namespace frame {

    /** Properties of a FramesPack. */
    interface IFramesPack {

        /** FramesPack format */
        format?: (frame.IFrameFormat|null);

        /** FramesPack stamps */
        stamps?: (frame.IFrameStamp[]|null);

        /** FramesPack linearData */
        linearData?: (Uint8Array|null);

        /** FramesPack framesData */
        framesData?: (Uint8Array[]|null);

        /** FramesPack keyframe */
        keyframe?: (boolean|null);

        /** FramesPack keyframePtr */
        keyframePtr?: (Uint8Array|null);
    }

    /** Represents a FramesPack. */
    class FramesPack implements IFramesPack {

        /**
         * Constructs a new FramesPack.
         * @param [properties] Properties to set
         */
        constructor(properties?: frame.IFramesPack);

        /** FramesPack format. */
        public format?: (frame.IFrameFormat|null);

        /** FramesPack stamps. */
        public stamps: frame.IFrameStamp[];

        /** FramesPack linearData. */
        public linearData: Uint8Array;

        /** FramesPack framesData. */
        public framesData: Uint8Array[];

        /** FramesPack keyframe. */
        public keyframe: boolean;

        /** FramesPack keyframePtr. */
        public keyframePtr: Uint8Array;

        /**
         * Creates a new FramesPack instance using the specified properties.
         * @param [properties] Properties to set
         * @returns FramesPack instance
         */
        public static create(properties?: frame.IFramesPack): frame.FramesPack;

        /**
         * Encodes the specified FramesPack message. Does not implicitly {@link frame.FramesPack.verify|verify} messages.
         * @param message FramesPack message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: frame.IFramesPack, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified FramesPack message, length delimited. Does not implicitly {@link frame.FramesPack.verify|verify} messages.
         * @param message FramesPack message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: frame.IFramesPack, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a FramesPack message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns FramesPack
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): frame.FramesPack;

        /**
         * Decodes a FramesPack message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns FramesPack
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): frame.FramesPack;

        /**
         * Verifies a FramesPack message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a FramesPack message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns FramesPack
         */
        public static fromObject(object: { [k: string]: any }): frame.FramesPack;

        /**
         * Creates a plain object from a FramesPack message. Also converts values to other types if specified.
         * @param message FramesPack
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: frame.FramesPack, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this FramesPack to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for FramesPack
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a FrameStamp. */
    interface IFrameStamp {

        /** FrameStamp monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** FrameStamp localStampNs */
        localStampNs?: (Long|null);

        /** FrameStamp appStartId */
        appStartId?: (Long|null);

        /** FrameStamp index */
        index?: (Long|null);
    }

    /** Represents a FrameStamp. */
    class FrameStamp implements IFrameStamp {

        /**
         * Constructs a new FrameStamp.
         * @param [properties] Properties to set
         */
        constructor(properties?: frame.IFrameStamp);

        /** FrameStamp monotonicStampNs. */
        public monotonicStampNs: Long;

        /** FrameStamp localStampNs. */
        public localStampNs: Long;

        /** FrameStamp appStartId. */
        public appStartId: Long;

        /** FrameStamp index. */
        public index: Long;

        /**
         * Creates a new FrameStamp instance using the specified properties.
         * @param [properties] Properties to set
         * @returns FrameStamp instance
         */
        public static create(properties?: frame.IFrameStamp): frame.FrameStamp;

        /**
         * Encodes the specified FrameStamp message. Does not implicitly {@link frame.FrameStamp.verify|verify} messages.
         * @param message FrameStamp message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: frame.IFrameStamp, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified FrameStamp message, length delimited. Does not implicitly {@link frame.FrameStamp.verify|verify} messages.
         * @param message FrameStamp message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: frame.IFrameStamp, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a FrameStamp message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns FrameStamp
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): frame.FrameStamp;

        /**
         * Decodes a FrameStamp message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns FrameStamp
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): frame.FrameStamp;

        /**
         * Verifies a FrameStamp message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a FrameStamp message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns FrameStamp
         */
        public static fromObject(object: { [k: string]: any }): frame.FrameStamp;

        /**
         * Creates a plain object from a FrameStamp message. Also converts values to other types if specified.
         * @param message FrameStamp
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: frame.FrameStamp, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this FrameStamp to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for FrameStamp
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** FrameFormatKind enum. */
    enum FrameFormatKind {
        FF_NCHW = 0,
        FF_JPEG = 1,
        FF_VP8 = 2
    }

    /** Properties of a FrameFormat. */
    interface IFrameFormat {

        /** FrameFormat width */
        width?: (number|null);

        /** FrameFormat height */
        height?: (number|null);

        /** FrameFormat kind */
        kind?: (frame.FrameFormatKind|null);
    }

    /** Represents a FrameFormat. */
    class FrameFormat implements IFrameFormat {

        /**
         * Constructs a new FrameFormat.
         * @param [properties] Properties to set
         */
        constructor(properties?: frame.IFrameFormat);

        /** FrameFormat width. */
        public width: number;

        /** FrameFormat height. */
        public height: number;

        /** FrameFormat kind. */
        public kind: frame.FrameFormatKind;

        /**
         * Creates a new FrameFormat instance using the specified properties.
         * @param [properties] Properties to set
         * @returns FrameFormat instance
         */
        public static create(properties?: frame.IFrameFormat): frame.FrameFormat;

        /**
         * Encodes the specified FrameFormat message. Does not implicitly {@link frame.FrameFormat.verify|verify} messages.
         * @param message FrameFormat message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: frame.IFrameFormat, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified FrameFormat message, length delimited. Does not implicitly {@link frame.FrameFormat.verify|verify} messages.
         * @param message FrameFormat message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: frame.IFrameFormat, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a FrameFormat message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns FrameFormat
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): frame.FrameFormat;

        /**
         * Decodes a FrameFormat message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns FrameFormat
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): frame.FrameFormat;

        /**
         * Verifies a FrameFormat message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a FrameFormat message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns FrameFormat
         */
        public static fromObject(object: { [k: string]: any }): frame.FrameFormat;

        /**
         * Creates a plain object from a FrameFormat message. Also converts values to other types if specified.
         * @param message FrameFormat
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: frame.FrameFormat, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this FrameFormat to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for FrameFormat
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace motors_mirroring. */
export namespace motors_mirroring {

    /** BusType enum. */
    enum BusType {
        MBT_ST3215 = 0
    }

    /** BusMode enum. */
    enum BusMode {
        BR_UNKNOWN = 0,
        BR_LEADER = 1,
        BR_FOLLOWER = 2
    }

    /** Properties of a MirroringBus. */
    interface IMirroringBus {

        /** MirroringBus type */
        type?: (motors_mirroring.BusType|null);

        /** MirroringBus uniqueId */
        uniqueId?: (string|null);
    }

    /** Represents a MirroringBus. */
    class MirroringBus implements IMirroringBus {

        /**
         * Constructs a new MirroringBus.
         * @param [properties] Properties to set
         */
        constructor(properties?: motors_mirroring.IMirroringBus);

        /** MirroringBus type. */
        public type: motors_mirroring.BusType;

        /** MirroringBus uniqueId. */
        public uniqueId: string;

        /**
         * Creates a new MirroringBus instance using the specified properties.
         * @param [properties] Properties to set
         * @returns MirroringBus instance
         */
        public static create(properties?: motors_mirroring.IMirroringBus): motors_mirroring.MirroringBus;

        /**
         * Encodes the specified MirroringBus message. Does not implicitly {@link motors_mirroring.MirroringBus.verify|verify} messages.
         * @param message MirroringBus message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: motors_mirroring.IMirroringBus, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified MirroringBus message, length delimited. Does not implicitly {@link motors_mirroring.MirroringBus.verify|verify} messages.
         * @param message MirroringBus message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: motors_mirroring.IMirroringBus, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a MirroringBus message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns MirroringBus
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): motors_mirroring.MirroringBus;

        /**
         * Decodes a MirroringBus message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns MirroringBus
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): motors_mirroring.MirroringBus;

        /**
         * Verifies a MirroringBus message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a MirroringBus message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns MirroringBus
         */
        public static fromObject(object: { [k: string]: any }): motors_mirroring.MirroringBus;

        /**
         * Creates a plain object from a MirroringBus message. Also converts values to other types if specified.
         * @param message MirroringBus
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: motors_mirroring.MirroringBus, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this MirroringBus to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for MirroringBus
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ModeEnvelope. */
    interface IModeEnvelope {

        /** ModeEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** ModeEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** ModeEnvelope appStartId */
        appStartId?: (Long|null);

        /** ModeEnvelope bus */
        bus?: (motors_mirroring.IMirroringBus|null);

        /** ModeEnvelope mode */
        mode?: (motors_mirroring.BusMode|null);
    }

    /** Represents a ModeEnvelope. */
    class ModeEnvelope implements IModeEnvelope {

        /**
         * Constructs a new ModeEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: motors_mirroring.IModeEnvelope);

        /** ModeEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** ModeEnvelope localStampNs. */
        public localStampNs: Long;

        /** ModeEnvelope appStartId. */
        public appStartId: Long;

        /** ModeEnvelope bus. */
        public bus?: (motors_mirroring.IMirroringBus|null);

        /** ModeEnvelope mode. */
        public mode: motors_mirroring.BusMode;

        /**
         * Creates a new ModeEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ModeEnvelope instance
         */
        public static create(properties?: motors_mirroring.IModeEnvelope): motors_mirroring.ModeEnvelope;

        /**
         * Encodes the specified ModeEnvelope message. Does not implicitly {@link motors_mirroring.ModeEnvelope.verify|verify} messages.
         * @param message ModeEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: motors_mirroring.IModeEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ModeEnvelope message, length delimited. Does not implicitly {@link motors_mirroring.ModeEnvelope.verify|verify} messages.
         * @param message ModeEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: motors_mirroring.IModeEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ModeEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ModeEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): motors_mirroring.ModeEnvelope;

        /**
         * Decodes a ModeEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ModeEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): motors_mirroring.ModeEnvelope;

        /**
         * Verifies a ModeEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ModeEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ModeEnvelope
         */
        public static fromObject(object: { [k: string]: any }): motors_mirroring.ModeEnvelope;

        /**
         * Creates a plain object from a ModeEnvelope message. Also converts values to other types if specified.
         * @param message ModeEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: motors_mirroring.ModeEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ModeEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ModeEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** CommandType enum. */
    enum CommandType {
        CT_START_MIRROR = 0,
        CT_STOP_MIRROR = 1
    }

    /** Properties of a Command. */
    interface ICommand {

        /** Command type */
        type?: (motors_mirroring.CommandType|null);

        /** Command source */
        source?: (motors_mirroring.IMirroringBus|null);

        /** Command targets */
        targets?: (motors_mirroring.IMirroringBus[]|null);
    }

    /** Represents a Command. */
    class Command implements ICommand {

        /**
         * Constructs a new Command.
         * @param [properties] Properties to set
         */
        constructor(properties?: motors_mirroring.ICommand);

        /** Command type. */
        public type: motors_mirroring.CommandType;

        /** Command source. */
        public source?: (motors_mirroring.IMirroringBus|null);

        /** Command targets. */
        public targets: motors_mirroring.IMirroringBus[];

        /**
         * Creates a new Command instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Command instance
         */
        public static create(properties?: motors_mirroring.ICommand): motors_mirroring.Command;

        /**
         * Encodes the specified Command message. Does not implicitly {@link motors_mirroring.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: motors_mirroring.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Command message, length delimited. Does not implicitly {@link motors_mirroring.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: motors_mirroring.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Command message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): motors_mirroring.Command;

        /**
         * Decodes a Command message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): motors_mirroring.Command;

        /**
         * Verifies a Command message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Command message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Command
         */
        public static fromObject(object: { [k: string]: any }): motors_mirroring.Command;

        /**
         * Creates a plain object from a Command message. Also converts values to other types if specified.
         * @param message Command
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: motors_mirroring.Command, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Command to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Command
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a TxEnvelope. */
    interface ITxEnvelope {

        /** TxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** TxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** TxEnvelope appStartId */
        appStartId?: (Long|null);

        /** TxEnvelope command */
        command?: (motors_mirroring.ICommand|null);
    }

    /** Represents a TxEnvelope. */
    class TxEnvelope implements ITxEnvelope {

        /**
         * Constructs a new TxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: motors_mirroring.ITxEnvelope);

        /** TxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** TxEnvelope localStampNs. */
        public localStampNs: Long;

        /** TxEnvelope appStartId. */
        public appStartId: Long;

        /** TxEnvelope command. */
        public command?: (motors_mirroring.ICommand|null);

        /**
         * Creates a new TxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TxEnvelope instance
         */
        public static create(properties?: motors_mirroring.ITxEnvelope): motors_mirroring.TxEnvelope;

        /**
         * Encodes the specified TxEnvelope message. Does not implicitly {@link motors_mirroring.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: motors_mirroring.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TxEnvelope message, length delimited. Does not implicitly {@link motors_mirroring.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: motors_mirroring.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): motors_mirroring.TxEnvelope;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): motors_mirroring.TxEnvelope;

        /**
         * Verifies a TxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): motors_mirroring.TxEnvelope;

        /**
         * Creates a plain object from a TxEnvelope message. Also converts values to other types if specified.
         * @param message TxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: motors_mirroring.TxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for TxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope state */
        state?: (motors_mirroring.IInferenceState|null);

        /** RxEnvelope command */
        command?: (motors_mirroring.ICommand|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: motors_mirroring.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope state. */
        public state?: (motors_mirroring.IInferenceState|null);

        /** RxEnvelope command. */
        public command?: (motors_mirroring.ICommand|null);

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: motors_mirroring.IRxEnvelope): motors_mirroring.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link motors_mirroring.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: motors_mirroring.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link motors_mirroring.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: motors_mirroring.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): motors_mirroring.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): motors_mirroring.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): motors_mirroring.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: motors_mirroring.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an InferenceState. */
    interface IInferenceState {

        /** InferenceState modes */
        modes?: (motors_mirroring.InferenceState.IBus[]|null);

        /** InferenceState mirroring */
        mirroring?: (motors_mirroring.InferenceState.IMirroring[]|null);
    }

    /** Represents an InferenceState. */
    class InferenceState implements IInferenceState {

        /**
         * Constructs a new InferenceState.
         * @param [properties] Properties to set
         */
        constructor(properties?: motors_mirroring.IInferenceState);

        /** InferenceState modes. */
        public modes: motors_mirroring.InferenceState.IBus[];

        /** InferenceState mirroring. */
        public mirroring: motors_mirroring.InferenceState.IMirroring[];

        /**
         * Creates a new InferenceState instance using the specified properties.
         * @param [properties] Properties to set
         * @returns InferenceState instance
         */
        public static create(properties?: motors_mirroring.IInferenceState): motors_mirroring.InferenceState;

        /**
         * Encodes the specified InferenceState message. Does not implicitly {@link motors_mirroring.InferenceState.verify|verify} messages.
         * @param message InferenceState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: motors_mirroring.IInferenceState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified InferenceState message, length delimited. Does not implicitly {@link motors_mirroring.InferenceState.verify|verify} messages.
         * @param message InferenceState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: motors_mirroring.IInferenceState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an InferenceState message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns InferenceState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): motors_mirroring.InferenceState;

        /**
         * Decodes an InferenceState message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns InferenceState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): motors_mirroring.InferenceState;

        /**
         * Verifies an InferenceState message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an InferenceState message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns InferenceState
         */
        public static fromObject(object: { [k: string]: any }): motors_mirroring.InferenceState;

        /**
         * Creates a plain object from an InferenceState message. Also converts values to other types if specified.
         * @param message InferenceState
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: motors_mirroring.InferenceState, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this InferenceState to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for InferenceState
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    namespace InferenceState {

        /** Properties of a Bus. */
        interface IBus {

            /** Bus id */
            id?: (motors_mirroring.IMirroringBus|null);

            /** Bus mode */
            mode?: (motors_mirroring.BusMode|null);
        }

        /** Represents a Bus. */
        class Bus implements IBus {

            /**
             * Constructs a new Bus.
             * @param [properties] Properties to set
             */
            constructor(properties?: motors_mirroring.InferenceState.IBus);

            /** Bus id. */
            public id?: (motors_mirroring.IMirroringBus|null);

            /** Bus mode. */
            public mode: motors_mirroring.BusMode;

            /**
             * Creates a new Bus instance using the specified properties.
             * @param [properties] Properties to set
             * @returns Bus instance
             */
            public static create(properties?: motors_mirroring.InferenceState.IBus): motors_mirroring.InferenceState.Bus;

            /**
             * Encodes the specified Bus message. Does not implicitly {@link motors_mirroring.InferenceState.Bus.verify|verify} messages.
             * @param message Bus message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encode(message: motors_mirroring.InferenceState.IBus, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Encodes the specified Bus message, length delimited. Does not implicitly {@link motors_mirroring.InferenceState.Bus.verify|verify} messages.
             * @param message Bus message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encodeDelimited(message: motors_mirroring.InferenceState.IBus, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Decodes a Bus message from the specified reader or buffer.
             * @param reader Reader or buffer to decode from
             * @param [length] Message length if known beforehand
             * @returns Bus
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): motors_mirroring.InferenceState.Bus;

            /**
             * Decodes a Bus message from the specified reader or buffer, length delimited.
             * @param reader Reader or buffer to decode from
             * @returns Bus
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): motors_mirroring.InferenceState.Bus;

            /**
             * Verifies a Bus message.
             * @param message Plain object to verify
             * @returns `null` if valid, otherwise the reason why it is not
             */
            public static verify(message: { [k: string]: any }): (string|null);

            /**
             * Creates a Bus message from a plain object. Also converts values to their respective internal types.
             * @param object Plain object
             * @returns Bus
             */
            public static fromObject(object: { [k: string]: any }): motors_mirroring.InferenceState.Bus;

            /**
             * Creates a plain object from a Bus message. Also converts values to other types if specified.
             * @param message Bus
             * @param [options] Conversion options
             * @returns Plain object
             */
            public static toObject(message: motors_mirroring.InferenceState.Bus, options?: $protobuf.IConversionOptions): { [k: string]: any };

            /**
             * Converts this Bus to JSON.
             * @returns JSON object
             */
            public toJSON(): { [k: string]: any };

            /**
             * Gets the default type url for Bus
             * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
             * @returns The default type url
             */
            public static getTypeUrl(typeUrlPrefix?: string): string;
        }

        /** Properties of a Mirroring. */
        interface IMirroring {

            /** Mirroring source */
            source?: (motors_mirroring.InferenceState.IBus|null);

            /** Mirroring targets */
            targets?: (motors_mirroring.InferenceState.IBus[]|null);
        }

        /** Represents a Mirroring. */
        class Mirroring implements IMirroring {

            /**
             * Constructs a new Mirroring.
             * @param [properties] Properties to set
             */
            constructor(properties?: motors_mirroring.InferenceState.IMirroring);

            /** Mirroring source. */
            public source?: (motors_mirroring.InferenceState.IBus|null);

            /** Mirroring targets. */
            public targets: motors_mirroring.InferenceState.IBus[];

            /**
             * Creates a new Mirroring instance using the specified properties.
             * @param [properties] Properties to set
             * @returns Mirroring instance
             */
            public static create(properties?: motors_mirroring.InferenceState.IMirroring): motors_mirroring.InferenceState.Mirroring;

            /**
             * Encodes the specified Mirroring message. Does not implicitly {@link motors_mirroring.InferenceState.Mirroring.verify|verify} messages.
             * @param message Mirroring message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encode(message: motors_mirroring.InferenceState.IMirroring, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Encodes the specified Mirroring message, length delimited. Does not implicitly {@link motors_mirroring.InferenceState.Mirroring.verify|verify} messages.
             * @param message Mirroring message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encodeDelimited(message: motors_mirroring.InferenceState.IMirroring, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Decodes a Mirroring message from the specified reader or buffer.
             * @param reader Reader or buffer to decode from
             * @param [length] Message length if known beforehand
             * @returns Mirroring
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): motors_mirroring.InferenceState.Mirroring;

            /**
             * Decodes a Mirroring message from the specified reader or buffer, length delimited.
             * @param reader Reader or buffer to decode from
             * @returns Mirroring
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): motors_mirroring.InferenceState.Mirroring;

            /**
             * Verifies a Mirroring message.
             * @param message Plain object to verify
             * @returns `null` if valid, otherwise the reason why it is not
             */
            public static verify(message: { [k: string]: any }): (string|null);

            /**
             * Creates a Mirroring message from a plain object. Also converts values to their respective internal types.
             * @param object Plain object
             * @returns Mirroring
             */
            public static fromObject(object: { [k: string]: any }): motors_mirroring.InferenceState.Mirroring;

            /**
             * Creates a plain object from a Mirroring message. Also converts values to other types if specified.
             * @param message Mirroring
             * @param [options] Conversion options
             * @returns Plain object
             */
            public static toObject(message: motors_mirroring.InferenceState.Mirroring, options?: $protobuf.IConversionOptions): { [k: string]: any };

            /**
             * Converts this Mirroring to JSON.
             * @returns JSON object
             */
            public toJSON(): { [k: string]: any };

            /**
             * Gets the default type url for Mirroring
             * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
             * @returns The default type url
             */
            public static getTypeUrl(typeUrlPrefix?: string): string;
        }
    }
}

/** Namespace yahboom_dogzilla_lite. */
export namespace yahboom_dogzilla_lite {

    /** YahboomDogzillaLiteSignalType enum. */
    enum YahboomDogzillaLiteSignalType {
        YAHBOOM_DOGZILLA_LITE_SIGNAL_TYPE_UNSPECIFIED = 0,
        YAHBOOM_DOGZILLA_LITE_CONNECTED = 1,
        YAHBOOM_DOGZILLA_LITE_DISCONNECTED = 2,
        YAHBOOM_DOGZILLA_LITE_STATUS_UPDATE = 3,
        YAHBOOM_DOGZILLA_LITE_COMMAND = 4,
        YAHBOOM_DOGZILLA_LITE_COMMAND_SUCCESS = 5,
        YAHBOOM_DOGZILLA_LITE_COMMAND_FAILED = 6,
        YAHBOOM_DOGZILLA_LITE_ERROR = 7
    }

    /** YahboomDogzillaLiteModel enum. */
    enum YahboomDogzillaLiteModel {
        YAHBOOM_DOGZILLA_LITE_MODEL_UNKNOWN = 0,
        YAHBOOM_DOGZILLA_LITE_MINI = 1,
        YAHBOOM_DOGZILLA_LITE = 2,
        YAHBOOM_DOGZILLA_LITE_PRO = 3,
        YAHBOOM_DOGZILLA_LITE_RIDER = 4
    }

    /** GaitType enum. */
    enum GaitType {
        GAIT_TROT = 0,
        GAIT_WALK = 1,
        GAIT_HIGH_WALK = 2,
        GAIT_MICRO_TROT = 3
    }

    /** PerformanceMode enum. */
    enum PerformanceMode {
        PERFORMANCE_NORMAL_CONTROL = 0,
        PERFORMANCE_CYCLE_ACTION = 1
    }

    /** ImuMode enum. */
    enum ImuMode {
        IMU_DISABLED = 0,
        IMU_SELF_STABILIZE = 1
    }

    /** ActionType enum. */
    enum ActionType {
        ACTION_UNSPECIFIED = 0,
        ACTION_LIE_DOWN = 1,
        ACTION_STAND_UP = 2,
        ACTION_CRAWL_FORWARD = 3,
        ACTION_TURN_AROUND = 4,
        ACTION_MARCH_IN_PLACE = 5,
        ACTION_SQUAT = 6,
        ACTION_ROLL = 7,
        ACTION_PITCH = 8,
        ACTION_YAW = 9,
        ACTION_THREE_AXIS_ROTATION = 10,
        ACTION_PEE = 11,
        ACTION_SIT_DOWN = 12,
        ACTION_WAVE = 13,
        ACTION_STRETCH = 14,
        ACTION_WAVE2 = 15,
        ACTION_SWAY = 16,
        ACTION_BEG_FOR_FOOD = 17,
        ACTION_FIND_FOOD = 18,
        ACTION_HANDSHAKE = 19,
        ACTION_ARM_DEMO = 20,
        ACTION_PUSHUPS = 21,
        ACTION_PITCH_YAW_ROTATION = 22,
        ACTION_UP_DOWN_ROTATION = 23,
        ACTION_FORWARD_BACKWARD_ROTATION = 24,
        ACTION_RESTORE_DEFAULT = 255
    }

    /** Properties of a YahboomDogzillaLiteDevice. */
    interface IYahboomDogzillaLiteDevice {

        /** YahboomDogzillaLiteDevice portName */
        portName?: (string|null);

        /** YahboomDogzillaLiteDevice baudRate */
        baudRate?: (number|null);

        /** YahboomDogzillaLiteDevice serialNumber */
        serialNumber?: (string|null);

        /** YahboomDogzillaLiteDevice firmwareVersion */
        firmwareVersion?: (string|null);

        /** YahboomDogzillaLiteDevice model */
        model?: (yahboom_dogzilla_lite.YahboomDogzillaLiteModel|null);

        /** YahboomDogzillaLiteDevice vid */
        vid?: (number|null);

        /** YahboomDogzillaLiteDevice pid */
        pid?: (number|null);

        /** YahboomDogzillaLiteDevice manufacturer */
        manufacturer?: (string|null);

        /** YahboomDogzillaLiteDevice product */
        product?: (string|null);
    }

    /** Represents a YahboomDogzillaLiteDevice. */
    class YahboomDogzillaLiteDevice implements IYahboomDogzillaLiteDevice {

        /**
         * Constructs a new YahboomDogzillaLiteDevice.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IYahboomDogzillaLiteDevice);

        /** YahboomDogzillaLiteDevice portName. */
        public portName: string;

        /** YahboomDogzillaLiteDevice baudRate. */
        public baudRate: number;

        /** YahboomDogzillaLiteDevice serialNumber. */
        public serialNumber: string;

        /** YahboomDogzillaLiteDevice firmwareVersion. */
        public firmwareVersion: string;

        /** YahboomDogzillaLiteDevice model. */
        public model: yahboom_dogzilla_lite.YahboomDogzillaLiteModel;

        /** YahboomDogzillaLiteDevice vid. */
        public vid: number;

        /** YahboomDogzillaLiteDevice pid. */
        public pid: number;

        /** YahboomDogzillaLiteDevice manufacturer. */
        public manufacturer: string;

        /** YahboomDogzillaLiteDevice product. */
        public product: string;

        /**
         * Creates a new YahboomDogzillaLiteDevice instance using the specified properties.
         * @param [properties] Properties to set
         * @returns YahboomDogzillaLiteDevice instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IYahboomDogzillaLiteDevice): yahboom_dogzilla_lite.YahboomDogzillaLiteDevice;

        /**
         * Encodes the specified YahboomDogzillaLiteDevice message. Does not implicitly {@link yahboom_dogzilla_lite.YahboomDogzillaLiteDevice.verify|verify} messages.
         * @param message YahboomDogzillaLiteDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IYahboomDogzillaLiteDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified YahboomDogzillaLiteDevice message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.YahboomDogzillaLiteDevice.verify|verify} messages.
         * @param message YahboomDogzillaLiteDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IYahboomDogzillaLiteDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a YahboomDogzillaLiteDevice message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns YahboomDogzillaLiteDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.YahboomDogzillaLiteDevice;

        /**
         * Decodes a YahboomDogzillaLiteDevice message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns YahboomDogzillaLiteDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.YahboomDogzillaLiteDevice;

        /**
         * Verifies a YahboomDogzillaLiteDevice message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a YahboomDogzillaLiteDevice message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns YahboomDogzillaLiteDevice
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.YahboomDogzillaLiteDevice;

        /**
         * Creates a plain object from a YahboomDogzillaLiteDevice message. Also converts values to other types if specified.
         * @param message YahboomDogzillaLiteDevice
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.YahboomDogzillaLiteDevice, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this YahboomDogzillaLiteDevice to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for YahboomDogzillaLiteDevice
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an ImuOrientation. */
    interface IImuOrientation {

        /** ImuOrientation roll */
        roll?: (number|null);

        /** ImuOrientation pitch */
        pitch?: (number|null);

        /** ImuOrientation yaw */
        yaw?: (number|null);
    }

    /** Represents an ImuOrientation. */
    class ImuOrientation implements IImuOrientation {

        /**
         * Constructs a new ImuOrientation.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IImuOrientation);

        /** ImuOrientation roll. */
        public roll: number;

        /** ImuOrientation pitch. */
        public pitch: number;

        /** ImuOrientation yaw. */
        public yaw: number;

        /**
         * Creates a new ImuOrientation instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ImuOrientation instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IImuOrientation): yahboom_dogzilla_lite.ImuOrientation;

        /**
         * Encodes the specified ImuOrientation message. Does not implicitly {@link yahboom_dogzilla_lite.ImuOrientation.verify|verify} messages.
         * @param message ImuOrientation message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IImuOrientation, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ImuOrientation message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.ImuOrientation.verify|verify} messages.
         * @param message ImuOrientation message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IImuOrientation, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an ImuOrientation message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ImuOrientation
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.ImuOrientation;

        /**
         * Decodes an ImuOrientation message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ImuOrientation
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.ImuOrientation;

        /**
         * Verifies an ImuOrientation message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an ImuOrientation message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ImuOrientation
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.ImuOrientation;

        /**
         * Creates a plain object from an ImuOrientation message. Also converts values to other types if specified.
         * @param message ImuOrientation
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.ImuOrientation, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ImuOrientation to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ImuOrientation
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an Acceleration. */
    interface IAcceleration {

        /** Acceleration x */
        x?: (number|null);

        /** Acceleration y */
        y?: (number|null);

        /** Acceleration z */
        z?: (number|null);
    }

    /** Represents an Acceleration. */
    class Acceleration implements IAcceleration {

        /**
         * Constructs a new Acceleration.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IAcceleration);

        /** Acceleration x. */
        public x: number;

        /** Acceleration y. */
        public y: number;

        /** Acceleration z. */
        public z: number;

        /**
         * Creates a new Acceleration instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Acceleration instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IAcceleration): yahboom_dogzilla_lite.Acceleration;

        /**
         * Encodes the specified Acceleration message. Does not implicitly {@link yahboom_dogzilla_lite.Acceleration.verify|verify} messages.
         * @param message Acceleration message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IAcceleration, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Acceleration message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.Acceleration.verify|verify} messages.
         * @param message Acceleration message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IAcceleration, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an Acceleration message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Acceleration
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.Acceleration;

        /**
         * Decodes an Acceleration message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Acceleration
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.Acceleration;

        /**
         * Verifies an Acceleration message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an Acceleration message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Acceleration
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.Acceleration;

        /**
         * Creates a plain object from an Acceleration message. Also converts values to other types if specified.
         * @param message Acceleration
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.Acceleration, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Acceleration to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Acceleration
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a YahboomDogzillaLiteStatus. */
    interface IYahboomDogzillaLiteStatus {

        /** YahboomDogzillaLiteStatus batteryLevel */
        batteryLevel?: (number|null);

        /** YahboomDogzillaLiteStatus model */
        model?: (yahboom_dogzilla_lite.YahboomDogzillaLiteModel|null);

        /** YahboomDogzillaLiteStatus firmwareVersion */
        firmwareVersion?: (string|null);

        /** YahboomDogzillaLiteStatus servoPositions */
        servoPositions?: (number[]|null);

        /** YahboomDogzillaLiteStatus orientation */
        orientation?: (yahboom_dogzilla_lite.IImuOrientation|null);

        /** YahboomDogzillaLiteStatus acceleration */
        acceleration?: (yahboom_dogzilla_lite.IAcceleration|null);

        /** YahboomDogzillaLiteStatus legServoSpeed */
        legServoSpeed?: (number|null);

        /** YahboomDogzillaLiteStatus armServoSpeed */
        armServoSpeed?: (number|null);

        /** YahboomDogzillaLiteStatus servoAngles */
        servoAngles?: (number[]|null);
    }

    /** Represents a YahboomDogzillaLiteStatus. */
    class YahboomDogzillaLiteStatus implements IYahboomDogzillaLiteStatus {

        /**
         * Constructs a new YahboomDogzillaLiteStatus.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IYahboomDogzillaLiteStatus);

        /** YahboomDogzillaLiteStatus batteryLevel. */
        public batteryLevel: number;

        /** YahboomDogzillaLiteStatus model. */
        public model: yahboom_dogzilla_lite.YahboomDogzillaLiteModel;

        /** YahboomDogzillaLiteStatus firmwareVersion. */
        public firmwareVersion: string;

        /** YahboomDogzillaLiteStatus servoPositions. */
        public servoPositions: number[];

        /** YahboomDogzillaLiteStatus orientation. */
        public orientation?: (yahboom_dogzilla_lite.IImuOrientation|null);

        /** YahboomDogzillaLiteStatus acceleration. */
        public acceleration?: (yahboom_dogzilla_lite.IAcceleration|null);

        /** YahboomDogzillaLiteStatus legServoSpeed. */
        public legServoSpeed: number;

        /** YahboomDogzillaLiteStatus armServoSpeed. */
        public armServoSpeed: number;

        /** YahboomDogzillaLiteStatus servoAngles. */
        public servoAngles: number[];

        /**
         * Creates a new YahboomDogzillaLiteStatus instance using the specified properties.
         * @param [properties] Properties to set
         * @returns YahboomDogzillaLiteStatus instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IYahboomDogzillaLiteStatus): yahboom_dogzilla_lite.YahboomDogzillaLiteStatus;

        /**
         * Encodes the specified YahboomDogzillaLiteStatus message. Does not implicitly {@link yahboom_dogzilla_lite.YahboomDogzillaLiteStatus.verify|verify} messages.
         * @param message YahboomDogzillaLiteStatus message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IYahboomDogzillaLiteStatus, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified YahboomDogzillaLiteStatus message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.YahboomDogzillaLiteStatus.verify|verify} messages.
         * @param message YahboomDogzillaLiteStatus message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IYahboomDogzillaLiteStatus, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a YahboomDogzillaLiteStatus message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns YahboomDogzillaLiteStatus
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.YahboomDogzillaLiteStatus;

        /**
         * Decodes a YahboomDogzillaLiteStatus message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns YahboomDogzillaLiteStatus
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.YahboomDogzillaLiteStatus;

        /**
         * Verifies a YahboomDogzillaLiteStatus message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a YahboomDogzillaLiteStatus message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns YahboomDogzillaLiteStatus
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.YahboomDogzillaLiteStatus;

        /**
         * Creates a plain object from a YahboomDogzillaLiteStatus message. Also converts values to other types if specified.
         * @param message YahboomDogzillaLiteStatus
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.YahboomDogzillaLiteStatus, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this YahboomDogzillaLiteStatus to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for YahboomDogzillaLiteStatus
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ServoCommand. */
    interface IServoCommand {

        /** ServoCommand servoId */
        servoId?: (number|null);

        /** ServoCommand position */
        position?: (number|null);
    }

    /** Represents a ServoCommand. */
    class ServoCommand implements IServoCommand {

        /**
         * Constructs a new ServoCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IServoCommand);

        /** ServoCommand servoId. */
        public servoId: number;

        /** ServoCommand position. */
        public position: number;

        /**
         * Creates a new ServoCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ServoCommand instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IServoCommand): yahboom_dogzilla_lite.ServoCommand;

        /**
         * Encodes the specified ServoCommand message. Does not implicitly {@link yahboom_dogzilla_lite.ServoCommand.verify|verify} messages.
         * @param message ServoCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IServoCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ServoCommand message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.ServoCommand.verify|verify} messages.
         * @param message ServoCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IServoCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ServoCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ServoCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.ServoCommand;

        /**
         * Decodes a ServoCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ServoCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.ServoCommand;

        /**
         * Verifies a ServoCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ServoCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ServoCommand
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.ServoCommand;

        /**
         * Creates a plain object from a ServoCommand message. Also converts values to other types if specified.
         * @param message ServoCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.ServoCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ServoCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ServoCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ServoSpeedCommand. */
    interface IServoSpeedCommand {

        /** ServoSpeedCommand bodyServoSpeed */
        bodyServoSpeed?: (number|null);

        /** ServoSpeedCommand armServoSpeed */
        armServoSpeed?: (number|null);
    }

    /** Represents a ServoSpeedCommand. */
    class ServoSpeedCommand implements IServoSpeedCommand {

        /**
         * Constructs a new ServoSpeedCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IServoSpeedCommand);

        /** ServoSpeedCommand bodyServoSpeed. */
        public bodyServoSpeed?: (number|null);

        /** ServoSpeedCommand armServoSpeed. */
        public armServoSpeed?: (number|null);

        /** ServoSpeedCommand bodySpeed. */
        public bodySpeed?: "bodyServoSpeed";

        /** ServoSpeedCommand armSpeed. */
        public armSpeed?: "armServoSpeed";

        /**
         * Creates a new ServoSpeedCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ServoSpeedCommand instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IServoSpeedCommand): yahboom_dogzilla_lite.ServoSpeedCommand;

        /**
         * Encodes the specified ServoSpeedCommand message. Does not implicitly {@link yahboom_dogzilla_lite.ServoSpeedCommand.verify|verify} messages.
         * @param message ServoSpeedCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IServoSpeedCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ServoSpeedCommand message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.ServoSpeedCommand.verify|verify} messages.
         * @param message ServoSpeedCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IServoSpeedCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ServoSpeedCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ServoSpeedCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.ServoSpeedCommand;

        /**
         * Decodes a ServoSpeedCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ServoSpeedCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.ServoSpeedCommand;

        /**
         * Verifies a ServoSpeedCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ServoSpeedCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ServoSpeedCommand
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.ServoSpeedCommand;

        /**
         * Creates a plain object from a ServoSpeedCommand message. Also converts values to other types if specified.
         * @param message ServoSpeedCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.ServoSpeedCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ServoSpeedCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ServoSpeedCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CalibrationCommand. */
    interface ICalibrationCommand {

        /** CalibrationCommand enterCalibrationMode */
        enterCalibrationMode?: (boolean|null);

        /** CalibrationCommand setOrigin */
        setOrigin?: (boolean|null);

        /** CalibrationCommand servoCentering */
        servoCentering?: (boolean|null);

        /** CalibrationCommand gyroCalibration */
        gyroCalibration?: (boolean|null);
    }

    /** Represents a CalibrationCommand. */
    class CalibrationCommand implements ICalibrationCommand {

        /**
         * Constructs a new CalibrationCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.ICalibrationCommand);

        /** CalibrationCommand enterCalibrationMode. */
        public enterCalibrationMode: boolean;

        /** CalibrationCommand setOrigin. */
        public setOrigin: boolean;

        /** CalibrationCommand servoCentering. */
        public servoCentering: boolean;

        /** CalibrationCommand gyroCalibration. */
        public gyroCalibration: boolean;

        /**
         * Creates a new CalibrationCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CalibrationCommand instance
         */
        public static create(properties?: yahboom_dogzilla_lite.ICalibrationCommand): yahboom_dogzilla_lite.CalibrationCommand;

        /**
         * Encodes the specified CalibrationCommand message. Does not implicitly {@link yahboom_dogzilla_lite.CalibrationCommand.verify|verify} messages.
         * @param message CalibrationCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.ICalibrationCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CalibrationCommand message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.CalibrationCommand.verify|verify} messages.
         * @param message CalibrationCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.ICalibrationCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CalibrationCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CalibrationCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.CalibrationCommand;

        /**
         * Decodes a CalibrationCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CalibrationCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.CalibrationCommand;

        /**
         * Verifies a CalibrationCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CalibrationCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CalibrationCommand
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.CalibrationCommand;

        /**
         * Creates a plain object from a CalibrationCommand message. Also converts values to other types if specified.
         * @param message CalibrationCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.CalibrationCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CalibrationCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CalibrationCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an ArmCommand. */
    interface IArmCommand {

        /** ArmCommand gripperStatus */
        gripperStatus?: (number|null);

        /** ArmCommand gripperX */
        gripperX?: (number|null);

        /** ArmCommand gripperZ */
        gripperZ?: (number|null);

        /** ArmCommand polarAngle */
        polarAngle?: (number|null);

        /** ArmCommand polarRadius */
        polarRadius?: (number|null);

        /** ArmCommand stabilityMode */
        stabilityMode?: (boolean|null);
    }

    /** Represents an ArmCommand. */
    class ArmCommand implements IArmCommand {

        /**
         * Constructs a new ArmCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IArmCommand);

        /** ArmCommand gripperStatus. */
        public gripperStatus: number;

        /** ArmCommand gripperX. */
        public gripperX: number;

        /** ArmCommand gripperZ. */
        public gripperZ: number;

        /** ArmCommand polarAngle. */
        public polarAngle: number;

        /** ArmCommand polarRadius. */
        public polarRadius: number;

        /** ArmCommand stabilityMode. */
        public stabilityMode: boolean;

        /**
         * Creates a new ArmCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ArmCommand instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IArmCommand): yahboom_dogzilla_lite.ArmCommand;

        /**
         * Encodes the specified ArmCommand message. Does not implicitly {@link yahboom_dogzilla_lite.ArmCommand.verify|verify} messages.
         * @param message ArmCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IArmCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ArmCommand message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.ArmCommand.verify|verify} messages.
         * @param message ArmCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IArmCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an ArmCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ArmCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.ArmCommand;

        /**
         * Decodes an ArmCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ArmCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.ArmCommand;

        /**
         * Verifies an ArmCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an ArmCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ArmCommand
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.ArmCommand;

        /**
         * Creates a plain object from an ArmCommand message. Also converts values to other types if specified.
         * @param message ArmCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.ArmCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ArmCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ArmCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an IoCommand. */
    interface IIoCommand {

        /** IoCommand power_5vOutput */
        power_5vOutput?: (boolean|null);

        /** IoCommand digitalIo */
        digitalIo?: (boolean|null);
    }

    /** Represents an IoCommand. */
    class IoCommand implements IIoCommand {

        /**
         * Constructs a new IoCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IIoCommand);

        /** IoCommand power_5vOutput. */
        public power_5vOutput: boolean;

        /** IoCommand digitalIo. */
        public digitalIo: boolean;

        /**
         * Creates a new IoCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns IoCommand instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IIoCommand): yahboom_dogzilla_lite.IoCommand;

        /**
         * Encodes the specified IoCommand message. Does not implicitly {@link yahboom_dogzilla_lite.IoCommand.verify|verify} messages.
         * @param message IoCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IIoCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified IoCommand message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.IoCommand.verify|verify} messages.
         * @param message IoCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IIoCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an IoCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns IoCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.IoCommand;

        /**
         * Decodes an IoCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns IoCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.IoCommand;

        /**
         * Verifies an IoCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an IoCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns IoCommand
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.IoCommand;

        /**
         * Creates a plain object from an IoCommand message. Also converts values to other types if specified.
         * @param message IoCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.IoCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this IoCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for IoCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a LedCommand. */
    interface ILedCommand {

        /** LedCommand ledIndex */
        ledIndex?: (number|null);

        /** LedCommand rgbBytes */
        rgbBytes?: (Uint8Array|null);
    }

    /** Represents a LedCommand. */
    class LedCommand implements ILedCommand {

        /**
         * Constructs a new LedCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.ILedCommand);

        /** LedCommand ledIndex. */
        public ledIndex: number;

        /** LedCommand rgbBytes. */
        public rgbBytes: Uint8Array;

        /**
         * Creates a new LedCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns LedCommand instance
         */
        public static create(properties?: yahboom_dogzilla_lite.ILedCommand): yahboom_dogzilla_lite.LedCommand;

        /**
         * Encodes the specified LedCommand message. Does not implicitly {@link yahboom_dogzilla_lite.LedCommand.verify|verify} messages.
         * @param message LedCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.ILedCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified LedCommand message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.LedCommand.verify|verify} messages.
         * @param message LedCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.ILedCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a LedCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns LedCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.LedCommand;

        /**
         * Decodes a LedCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns LedCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.LedCommand;

        /**
         * Verifies a LedCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a LedCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns LedCommand
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.LedCommand;

        /**
         * Creates a plain object from a LedCommand message. Also converts values to other types if specified.
         * @param message LedCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.LedCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this LedCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for LedCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an ActionCommand. */
    interface IActionCommand {

        /** ActionCommand action */
        action?: (yahboom_dogzilla_lite.ActionType|null);
    }

    /** Represents an ActionCommand. */
    class ActionCommand implements IActionCommand {

        /**
         * Constructs a new ActionCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IActionCommand);

        /** ActionCommand action. */
        public action: yahboom_dogzilla_lite.ActionType;

        /**
         * Creates a new ActionCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ActionCommand instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IActionCommand): yahboom_dogzilla_lite.ActionCommand;

        /**
         * Encodes the specified ActionCommand message. Does not implicitly {@link yahboom_dogzilla_lite.ActionCommand.verify|verify} messages.
         * @param message ActionCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IActionCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ActionCommand message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.ActionCommand.verify|verify} messages.
         * @param message ActionCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IActionCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an ActionCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ActionCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.ActionCommand;

        /**
         * Decodes an ActionCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ActionCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.ActionCommand;

        /**
         * Verifies an ActionCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an ActionCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ActionCommand
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.ActionCommand;

        /**
         * Creates a plain object from an ActionCommand message. Also converts values to other types if specified.
         * @param message ActionCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.ActionCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ActionCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ActionCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a MovementCommand. */
    interface IMovementCommand {

        /** MovementCommand moveX */
        moveX?: (number|null);

        /** MovementCommand moveY */
        moveY?: (number|null);

        /** MovementCommand moveYaw */
        moveYaw?: (number|null);
    }

    /** Represents a MovementCommand. */
    class MovementCommand implements IMovementCommand {

        /**
         * Constructs a new MovementCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IMovementCommand);

        /** MovementCommand moveX. */
        public moveX: number;

        /** MovementCommand moveY. */
        public moveY: number;

        /** MovementCommand moveYaw. */
        public moveYaw: number;

        /**
         * Creates a new MovementCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns MovementCommand instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IMovementCommand): yahboom_dogzilla_lite.MovementCommand;

        /**
         * Encodes the specified MovementCommand message. Does not implicitly {@link yahboom_dogzilla_lite.MovementCommand.verify|verify} messages.
         * @param message MovementCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IMovementCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified MovementCommand message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.MovementCommand.verify|verify} messages.
         * @param message MovementCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IMovementCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a MovementCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns MovementCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.MovementCommand;

        /**
         * Decodes a MovementCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns MovementCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.MovementCommand;

        /**
         * Verifies a MovementCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a MovementCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns MovementCommand
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.MovementCommand;

        /**
         * Creates a plain object from a MovementCommand message. Also converts values to other types if specified.
         * @param message MovementCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.MovementCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this MovementCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for MovementCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ConfigCommand. */
    interface IConfigCommand {

        /** ConfigCommand performanceMode */
        performanceMode?: (yahboom_dogzilla_lite.PerformanceMode|null);

        /** ConfigCommand gait */
        gait?: (yahboom_dogzilla_lite.GaitType|null);

        /** ConfigCommand imuMode */
        imuMode?: (yahboom_dogzilla_lite.ImuMode|null);

        /** ConfigCommand enableFeedback */
        enableFeedback?: (boolean|null);

        /** ConfigCommand bluetoothName */
        bluetoothName?: (string|null);
    }

    /** Represents a ConfigCommand. */
    class ConfigCommand implements IConfigCommand {

        /**
         * Constructs a new ConfigCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IConfigCommand);

        /** ConfigCommand performanceMode. */
        public performanceMode: yahboom_dogzilla_lite.PerformanceMode;

        /** ConfigCommand gait. */
        public gait: yahboom_dogzilla_lite.GaitType;

        /** ConfigCommand imuMode. */
        public imuMode: yahboom_dogzilla_lite.ImuMode;

        /** ConfigCommand enableFeedback. */
        public enableFeedback: boolean;

        /** ConfigCommand bluetoothName. */
        public bluetoothName: string;

        /**
         * Creates a new ConfigCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ConfigCommand instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IConfigCommand): yahboom_dogzilla_lite.ConfigCommand;

        /**
         * Encodes the specified ConfigCommand message. Does not implicitly {@link yahboom_dogzilla_lite.ConfigCommand.verify|verify} messages.
         * @param message ConfigCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IConfigCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ConfigCommand message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.ConfigCommand.verify|verify} messages.
         * @param message ConfigCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IConfigCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ConfigCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ConfigCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.ConfigCommand;

        /**
         * Decodes a ConfigCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ConfigCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.ConfigCommand;

        /**
         * Verifies a ConfigCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ConfigCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ConfigCommand
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.ConfigCommand;

        /**
         * Creates a plain object from a ConfigCommand message. Also converts values to other types if specified.
         * @param message ConfigCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.ConfigCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ConfigCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ConfigCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Command. */
    interface ICommand {

        /** Command targetDeviceSerial */
        targetDeviceSerial?: (string|null);

        /** Command servo */
        servo?: (yahboom_dogzilla_lite.IServoCommand|null);

        /** Command servoSpeed */
        servoSpeed?: (yahboom_dogzilla_lite.IServoSpeedCommand|null);

        /** Command calibration */
        calibration?: (yahboom_dogzilla_lite.ICalibrationCommand|null);

        /** Command arm */
        arm?: (yahboom_dogzilla_lite.IArmCommand|null);

        /** Command io */
        io?: (yahboom_dogzilla_lite.IIoCommand|null);

        /** Command config */
        config?: (yahboom_dogzilla_lite.IConfigCommand|null);

        /** Command led */
        led?: (yahboom_dogzilla_lite.ILedCommand|null);

        /** Command action */
        action?: (yahboom_dogzilla_lite.IActionCommand|null);

        /** Command movement */
        movement?: (yahboom_dogzilla_lite.IMovementCommand|null);
    }

    /** Represents a Command. */
    class Command implements ICommand {

        /**
         * Constructs a new Command.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.ICommand);

        /** Command targetDeviceSerial. */
        public targetDeviceSerial: string;

        /** Command servo. */
        public servo?: (yahboom_dogzilla_lite.IServoCommand|null);

        /** Command servoSpeed. */
        public servoSpeed?: (yahboom_dogzilla_lite.IServoSpeedCommand|null);

        /** Command calibration. */
        public calibration?: (yahboom_dogzilla_lite.ICalibrationCommand|null);

        /** Command arm. */
        public arm?: (yahboom_dogzilla_lite.IArmCommand|null);

        /** Command io. */
        public io?: (yahboom_dogzilla_lite.IIoCommand|null);

        /** Command config. */
        public config?: (yahboom_dogzilla_lite.IConfigCommand|null);

        /** Command led. */
        public led?: (yahboom_dogzilla_lite.ILedCommand|null);

        /** Command action. */
        public action?: (yahboom_dogzilla_lite.IActionCommand|null);

        /** Command movement. */
        public movement?: (yahboom_dogzilla_lite.IMovementCommand|null);

        /**
         * Creates a new Command instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Command instance
         */
        public static create(properties?: yahboom_dogzilla_lite.ICommand): yahboom_dogzilla_lite.Command;

        /**
         * Encodes the specified Command message. Does not implicitly {@link yahboom_dogzilla_lite.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Command message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Command message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.Command;

        /**
         * Decodes a Command message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.Command;

        /**
         * Verifies a Command message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Command message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Command
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.Command;

        /**
         * Creates a plain object from a Command message. Also converts values to other types if specified.
         * @param message Command
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.Command, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Command to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Command
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a TxEnvelope. */
    interface ITxEnvelope {

        /** TxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** TxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** TxEnvelope appStartId */
        appStartId?: (Long|null);

        /** TxEnvelope commandId */
        commandId?: (Uint8Array|null);

        /** TxEnvelope targetDeviceSerial */
        targetDeviceSerial?: (string|null);

        /** TxEnvelope command */
        command?: (yahboom_dogzilla_lite.ICommand|null);
    }

    /** Represents a TxEnvelope. */
    class TxEnvelope implements ITxEnvelope {

        /**
         * Constructs a new TxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.ITxEnvelope);

        /** TxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** TxEnvelope localStampNs. */
        public localStampNs: Long;

        /** TxEnvelope appStartId. */
        public appStartId: Long;

        /** TxEnvelope commandId. */
        public commandId: Uint8Array;

        /** TxEnvelope targetDeviceSerial. */
        public targetDeviceSerial: string;

        /** TxEnvelope command. */
        public command?: (yahboom_dogzilla_lite.ICommand|null);

        /**
         * Creates a new TxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TxEnvelope instance
         */
        public static create(properties?: yahboom_dogzilla_lite.ITxEnvelope): yahboom_dogzilla_lite.TxEnvelope;

        /**
         * Encodes the specified TxEnvelope message. Does not implicitly {@link yahboom_dogzilla_lite.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TxEnvelope message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.TxEnvelope;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.TxEnvelope;

        /**
         * Verifies a TxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.TxEnvelope;

        /**
         * Creates a plain object from a TxEnvelope message. Also converts values to other types if specified.
         * @param message TxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.TxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for TxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope signalType */
        signalType?: (yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType|null);

        /** RxEnvelope device */
        device?: (yahboom_dogzilla_lite.IYahboomDogzillaLiteDevice|null);

        /** RxEnvelope status */
        status?: (yahboom_dogzilla_lite.IYahboomDogzillaLiteStatus|null);

        /** RxEnvelope data */
        data?: (Uint8Array|null);

        /** RxEnvelope command */
        command?: (yahboom_dogzilla_lite.ITxEnvelope|null);

        /** RxEnvelope errorMessage */
        errorMessage?: (string|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope signalType. */
        public signalType: yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType;

        /** RxEnvelope device. */
        public device?: (yahboom_dogzilla_lite.IYahboomDogzillaLiteDevice|null);

        /** RxEnvelope status. */
        public status?: (yahboom_dogzilla_lite.IYahboomDogzillaLiteStatus|null);

        /** RxEnvelope data. */
        public data: Uint8Array;

        /** RxEnvelope command. */
        public command?: (yahboom_dogzilla_lite.ITxEnvelope|null);

        /** RxEnvelope errorMessage. */
        public errorMessage: string;

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IRxEnvelope): yahboom_dogzilla_lite.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link yahboom_dogzilla_lite.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an InferenceState. */
    interface IInferenceState {

        /** InferenceState lastInferenceQueuePtr */
        lastInferenceQueuePtr?: (Uint8Array|null);

        /** InferenceState devices */
        devices?: (yahboom_dogzilla_lite.InferenceState.IDeviceState[]|null);
    }

    /** Represents an InferenceState. */
    class InferenceState implements IInferenceState {

        /**
         * Constructs a new InferenceState.
         * @param [properties] Properties to set
         */
        constructor(properties?: yahboom_dogzilla_lite.IInferenceState);

        /** InferenceState lastInferenceQueuePtr. */
        public lastInferenceQueuePtr: Uint8Array;

        /** InferenceState devices. */
        public devices: yahboom_dogzilla_lite.InferenceState.IDeviceState[];

        /**
         * Creates a new InferenceState instance using the specified properties.
         * @param [properties] Properties to set
         * @returns InferenceState instance
         */
        public static create(properties?: yahboom_dogzilla_lite.IInferenceState): yahboom_dogzilla_lite.InferenceState;

        /**
         * Encodes the specified InferenceState message. Does not implicitly {@link yahboom_dogzilla_lite.InferenceState.verify|verify} messages.
         * @param message InferenceState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: yahboom_dogzilla_lite.IInferenceState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified InferenceState message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.InferenceState.verify|verify} messages.
         * @param message InferenceState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: yahboom_dogzilla_lite.IInferenceState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an InferenceState message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns InferenceState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.InferenceState;

        /**
         * Decodes an InferenceState message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns InferenceState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.InferenceState;

        /**
         * Verifies an InferenceState message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an InferenceState message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns InferenceState
         */
        public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.InferenceState;

        /**
         * Creates a plain object from an InferenceState message. Also converts values to other types if specified.
         * @param message InferenceState
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: yahboom_dogzilla_lite.InferenceState, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this InferenceState to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for InferenceState
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    namespace InferenceState {

        /** Properties of a DeviceState. */
        interface IDeviceState {

            /** DeviceState device */
            device?: (yahboom_dogzilla_lite.IYahboomDogzillaLiteDevice|null);

            /** DeviceState status */
            status?: (yahboom_dogzilla_lite.IYahboomDogzillaLiteStatus|null);

            /** DeviceState monotonicStampNs */
            monotonicStampNs?: (Long|null);

            /** DeviceState systemStampNs */
            systemStampNs?: (Long|null);

            /** DeviceState isConnected */
            isConnected?: (boolean|null);
        }

        /** Represents a DeviceState. */
        class DeviceState implements IDeviceState {

            /**
             * Constructs a new DeviceState.
             * @param [properties] Properties to set
             */
            constructor(properties?: yahboom_dogzilla_lite.InferenceState.IDeviceState);

            /** DeviceState device. */
            public device?: (yahboom_dogzilla_lite.IYahboomDogzillaLiteDevice|null);

            /** DeviceState status. */
            public status?: (yahboom_dogzilla_lite.IYahboomDogzillaLiteStatus|null);

            /** DeviceState monotonicStampNs. */
            public monotonicStampNs: Long;

            /** DeviceState systemStampNs. */
            public systemStampNs: Long;

            /** DeviceState isConnected. */
            public isConnected: boolean;

            /**
             * Creates a new DeviceState instance using the specified properties.
             * @param [properties] Properties to set
             * @returns DeviceState instance
             */
            public static create(properties?: yahboom_dogzilla_lite.InferenceState.IDeviceState): yahboom_dogzilla_lite.InferenceState.DeviceState;

            /**
             * Encodes the specified DeviceState message. Does not implicitly {@link yahboom_dogzilla_lite.InferenceState.DeviceState.verify|verify} messages.
             * @param message DeviceState message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encode(message: yahboom_dogzilla_lite.InferenceState.IDeviceState, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Encodes the specified DeviceState message, length delimited. Does not implicitly {@link yahboom_dogzilla_lite.InferenceState.DeviceState.verify|verify} messages.
             * @param message DeviceState message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encodeDelimited(message: yahboom_dogzilla_lite.InferenceState.IDeviceState, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Decodes a DeviceState message from the specified reader or buffer.
             * @param reader Reader or buffer to decode from
             * @param [length] Message length if known beforehand
             * @returns DeviceState
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): yahboom_dogzilla_lite.InferenceState.DeviceState;

            /**
             * Decodes a DeviceState message from the specified reader or buffer, length delimited.
             * @param reader Reader or buffer to decode from
             * @returns DeviceState
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): yahboom_dogzilla_lite.InferenceState.DeviceState;

            /**
             * Verifies a DeviceState message.
             * @param message Plain object to verify
             * @returns `null` if valid, otherwise the reason why it is not
             */
            public static verify(message: { [k: string]: any }): (string|null);

            /**
             * Creates a DeviceState message from a plain object. Also converts values to their respective internal types.
             * @param object Plain object
             * @returns DeviceState
             */
            public static fromObject(object: { [k: string]: any }): yahboom_dogzilla_lite.InferenceState.DeviceState;

            /**
             * Creates a plain object from a DeviceState message. Also converts values to other types if specified.
             * @param message DeviceState
             * @param [options] Conversion options
             * @returns Plain object
             */
            public static toObject(message: yahboom_dogzilla_lite.InferenceState.DeviceState, options?: $protobuf.IConversionOptions): { [k: string]: any };

            /**
             * Converts this DeviceState to JSON.
             * @returns JSON object
             */
            public toJSON(): { [k: string]: any };

            /**
             * Gets the default type url for DeviceState
             * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
             * @returns The default type url
             */
            public static getTypeUrl(typeUrlPrefix?: string): string;
        }
    }

    /** CommandResult enum. */
    enum CommandResult {
        CR_PROCESSING = 0,
        CR_SUCCESS = 1,
        CR_FAILED = 2
    }
}

/** Namespace sysinfo. */
export namespace sysinfo {

    /** Properties of an Envelope. */
    interface IEnvelope {

        /** Envelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** Envelope localStampNs */
        localStampNs?: (Long|null);

        /** Envelope appStartId */
        appStartId?: (Long|null);

        /** Envelope data */
        data?: (sysinfo.IEnvelopeData|null);
    }

    /** Represents an Envelope. */
    class Envelope implements IEnvelope {

        /**
         * Constructs a new Envelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IEnvelope);

        /** Envelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** Envelope localStampNs. */
        public localStampNs: Long;

        /** Envelope appStartId. */
        public appStartId: Long;

        /** Envelope data. */
        public data?: (sysinfo.IEnvelopeData|null);

        /**
         * Creates a new Envelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Envelope instance
         */
        public static create(properties?: sysinfo.IEnvelope): sysinfo.Envelope;

        /**
         * Encodes the specified Envelope message. Does not implicitly {@link sysinfo.Envelope.verify|verify} messages.
         * @param message Envelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Envelope message, length delimited. Does not implicitly {@link sysinfo.Envelope.verify|verify} messages.
         * @param message Envelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an Envelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Envelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.Envelope;

        /**
         * Decodes an Envelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Envelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.Envelope;

        /**
         * Verifies an Envelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an Envelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Envelope
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.Envelope;

        /**
         * Creates a plain object from an Envelope message. Also converts values to other types if specified.
         * @param message Envelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.Envelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Envelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Envelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an InferenceStatePtr. */
    interface IInferenceStatePtr {

        /** InferenceStatePtr rxPtrs */
        rxPtrs?: (Uint8Array[]|null);
    }

    /** Represents an InferenceStatePtr. */
    class InferenceStatePtr implements IInferenceStatePtr {

        /**
         * Constructs a new InferenceStatePtr.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IInferenceStatePtr);

        /** InferenceStatePtr rxPtrs. */
        public rxPtrs: Uint8Array[];

        /**
         * Creates a new InferenceStatePtr instance using the specified properties.
         * @param [properties] Properties to set
         * @returns InferenceStatePtr instance
         */
        public static create(properties?: sysinfo.IInferenceStatePtr): sysinfo.InferenceStatePtr;

        /**
         * Encodes the specified InferenceStatePtr message. Does not implicitly {@link sysinfo.InferenceStatePtr.verify|verify} messages.
         * @param message InferenceStatePtr message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IInferenceStatePtr, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified InferenceStatePtr message, length delimited. Does not implicitly {@link sysinfo.InferenceStatePtr.verify|verify} messages.
         * @param message InferenceStatePtr message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IInferenceStatePtr, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an InferenceStatePtr message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns InferenceStatePtr
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.InferenceStatePtr;

        /**
         * Decodes an InferenceStatePtr message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns InferenceStatePtr
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.InferenceStatePtr;

        /**
         * Verifies an InferenceStatePtr message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an InferenceStatePtr message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns InferenceStatePtr
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.InferenceStatePtr;

        /**
         * Creates a plain object from an InferenceStatePtr message. Also converts values to other types if specified.
         * @param message InferenceStatePtr
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.InferenceStatePtr, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this InferenceStatePtr to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for InferenceStatePtr
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an EnvelopeData. */
    interface IEnvelopeData {

        /** EnvelopeData os */
        os?: (sysinfo.IOsInfo|null);

        /** EnvelopeData time */
        time?: (sysinfo.ITimeInfo|null);

        /** EnvelopeData memory */
        memory?: (sysinfo.IMemory|null);

        /** EnvelopeData motherboard */
        motherboard?: (sysinfo.IMotherboard|null);

        /** EnvelopeData hostname */
        hostname?: (string|null);

        /** EnvelopeData cpuArch */
        cpuArch?: (string|null);

        /** EnvelopeData physicalCoreCount */
        physicalCoreCount?: (Long|null);

        /** EnvelopeData name */
        name?: (string|null);

        /** EnvelopeData uniqueId */
        uniqueId?: (string|null);

        /** EnvelopeData users */
        users?: (sysinfo.IUser[]|null);

        /** EnvelopeData cpu */
        cpu?: (sysinfo.ICPU[]|null);

        /** EnvelopeData disks */
        disks?: (sysinfo.IDisk[]|null);

        /** EnvelopeData networks */
        networks?: (sysinfo.INetwork[]|null);

        /** EnvelopeData processes */
        processes?: (sysinfo.IProcessInfo[]|null);

        /** EnvelopeData temperatures */
        temperatures?: (sysinfo.ITemperatureSensor[]|null);

        /** EnvelopeData powerSources */
        powerSources?: (sysinfo.IPowerSource[]|null);

        /** EnvelopeData throttling */
        throttling?: (sysinfo.IThrottlingState|null);

        /** EnvelopeData cellularModems */
        cellularModems?: (sysinfo.ICellularModem[]|null);
    }

    /** Represents an EnvelopeData. */
    class EnvelopeData implements IEnvelopeData {

        /**
         * Constructs a new EnvelopeData.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IEnvelopeData);

        /** EnvelopeData os. */
        public os?: (sysinfo.IOsInfo|null);

        /** EnvelopeData time. */
        public time?: (sysinfo.ITimeInfo|null);

        /** EnvelopeData memory. */
        public memory?: (sysinfo.IMemory|null);

        /** EnvelopeData motherboard. */
        public motherboard?: (sysinfo.IMotherboard|null);

        /** EnvelopeData hostname. */
        public hostname: string;

        /** EnvelopeData cpuArch. */
        public cpuArch: string;

        /** EnvelopeData physicalCoreCount. */
        public physicalCoreCount: Long;

        /** EnvelopeData name. */
        public name: string;

        /** EnvelopeData uniqueId. */
        public uniqueId: string;

        /** EnvelopeData users. */
        public users: sysinfo.IUser[];

        /** EnvelopeData cpu. */
        public cpu: sysinfo.ICPU[];

        /** EnvelopeData disks. */
        public disks: sysinfo.IDisk[];

        /** EnvelopeData networks. */
        public networks: sysinfo.INetwork[];

        /** EnvelopeData processes. */
        public processes: sysinfo.IProcessInfo[];

        /** EnvelopeData temperatures. */
        public temperatures: sysinfo.ITemperatureSensor[];

        /** EnvelopeData powerSources. */
        public powerSources: sysinfo.IPowerSource[];

        /** EnvelopeData throttling. */
        public throttling?: (sysinfo.IThrottlingState|null);

        /** EnvelopeData cellularModems. */
        public cellularModems: sysinfo.ICellularModem[];

        /**
         * Creates a new EnvelopeData instance using the specified properties.
         * @param [properties] Properties to set
         * @returns EnvelopeData instance
         */
        public static create(properties?: sysinfo.IEnvelopeData): sysinfo.EnvelopeData;

        /**
         * Encodes the specified EnvelopeData message. Does not implicitly {@link sysinfo.EnvelopeData.verify|verify} messages.
         * @param message EnvelopeData message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IEnvelopeData, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified EnvelopeData message, length delimited. Does not implicitly {@link sysinfo.EnvelopeData.verify|verify} messages.
         * @param message EnvelopeData message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IEnvelopeData, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an EnvelopeData message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns EnvelopeData
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.EnvelopeData;

        /**
         * Decodes an EnvelopeData message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns EnvelopeData
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.EnvelopeData;

        /**
         * Verifies an EnvelopeData message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an EnvelopeData message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns EnvelopeData
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.EnvelopeData;

        /**
         * Creates a plain object from an EnvelopeData message. Also converts values to other types if specified.
         * @param message EnvelopeData
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.EnvelopeData, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this EnvelopeData to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for EnvelopeData
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an OsInfo. */
    interface IOsInfo {

        /** OsInfo name */
        name?: (string|null);

        /** OsInfo release */
        release?: (string|null);

        /** OsInfo kernelVersion */
        kernelVersion?: (string|null);
    }

    /** Represents an OsInfo. */
    class OsInfo implements IOsInfo {

        /**
         * Constructs a new OsInfo.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IOsInfo);

        /** OsInfo name. */
        public name: string;

        /** OsInfo release. */
        public release: string;

        /** OsInfo kernelVersion. */
        public kernelVersion: string;

        /**
         * Creates a new OsInfo instance using the specified properties.
         * @param [properties] Properties to set
         * @returns OsInfo instance
         */
        public static create(properties?: sysinfo.IOsInfo): sysinfo.OsInfo;

        /**
         * Encodes the specified OsInfo message. Does not implicitly {@link sysinfo.OsInfo.verify|verify} messages.
         * @param message OsInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IOsInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified OsInfo message, length delimited. Does not implicitly {@link sysinfo.OsInfo.verify|verify} messages.
         * @param message OsInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IOsInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an OsInfo message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns OsInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.OsInfo;

        /**
         * Decodes an OsInfo message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns OsInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.OsInfo;

        /**
         * Verifies an OsInfo message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an OsInfo message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns OsInfo
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.OsInfo;

        /**
         * Creates a plain object from an OsInfo message. Also converts values to other types if specified.
         * @param message OsInfo
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.OsInfo, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this OsInfo to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for OsInfo
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a TimeInfo. */
    interface ITimeInfo {

        /** TimeInfo utcOffsetSeconds */
        utcOffsetSeconds?: (Long|null);
    }

    /** Represents a TimeInfo. */
    class TimeInfo implements ITimeInfo {

        /**
         * Constructs a new TimeInfo.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.ITimeInfo);

        /** TimeInfo utcOffsetSeconds. */
        public utcOffsetSeconds: Long;

        /**
         * Creates a new TimeInfo instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TimeInfo instance
         */
        public static create(properties?: sysinfo.ITimeInfo): sysinfo.TimeInfo;

        /**
         * Encodes the specified TimeInfo message. Does not implicitly {@link sysinfo.TimeInfo.verify|verify} messages.
         * @param message TimeInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.ITimeInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TimeInfo message, length delimited. Does not implicitly {@link sysinfo.TimeInfo.verify|verify} messages.
         * @param message TimeInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.ITimeInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TimeInfo message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns TimeInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.TimeInfo;

        /**
         * Decodes a TimeInfo message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns TimeInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.TimeInfo;

        /**
         * Verifies a TimeInfo message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TimeInfo message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TimeInfo
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.TimeInfo;

        /**
         * Creates a plain object from a TimeInfo message. Also converts values to other types if specified.
         * @param message TimeInfo
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.TimeInfo, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TimeInfo to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for TimeInfo
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Memory. */
    interface IMemory {

        /** Memory totalBytes */
        totalBytes?: (Long|null);

        /** Memory usedBytes */
        usedBytes?: (Long|null);

        /** Memory totalSwapBytes */
        totalSwapBytes?: (Long|null);

        /** Memory usedSwapBytes */
        usedSwapBytes?: (Long|null);
    }

    /** Represents a Memory. */
    class Memory implements IMemory {

        /**
         * Constructs a new Memory.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IMemory);

        /** Memory totalBytes. */
        public totalBytes: Long;

        /** Memory usedBytes. */
        public usedBytes: Long;

        /** Memory totalSwapBytes. */
        public totalSwapBytes: Long;

        /** Memory usedSwapBytes. */
        public usedSwapBytes: Long;

        /**
         * Creates a new Memory instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Memory instance
         */
        public static create(properties?: sysinfo.IMemory): sysinfo.Memory;

        /**
         * Encodes the specified Memory message. Does not implicitly {@link sysinfo.Memory.verify|verify} messages.
         * @param message Memory message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IMemory, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Memory message, length delimited. Does not implicitly {@link sysinfo.Memory.verify|verify} messages.
         * @param message Memory message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IMemory, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Memory message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Memory
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.Memory;

        /**
         * Decodes a Memory message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Memory
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.Memory;

        /**
         * Verifies a Memory message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Memory message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Memory
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.Memory;

        /**
         * Creates a plain object from a Memory message. Also converts values to other types if specified.
         * @param message Memory
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.Memory, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Memory to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Memory
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CPU. */
    interface ICPU {

        /** CPU name */
        name?: (string|null);

        /** CPU vendorId */
        vendorId?: (string|null);

        /** CPU brand */
        brand?: (string|null);

        /** CPU frequencyMhz */
        frequencyMhz?: (Long|null);

        /** CPU usage */
        usage?: (number|null);
    }

    /** Represents a CPU. */
    class CPU implements ICPU {

        /**
         * Constructs a new CPU.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.ICPU);

        /** CPU name. */
        public name: string;

        /** CPU vendorId. */
        public vendorId: string;

        /** CPU brand. */
        public brand: string;

        /** CPU frequencyMhz. */
        public frequencyMhz: Long;

        /** CPU usage. */
        public usage: number;

        /**
         * Creates a new CPU instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CPU instance
         */
        public static create(properties?: sysinfo.ICPU): sysinfo.CPU;

        /**
         * Encodes the specified CPU message. Does not implicitly {@link sysinfo.CPU.verify|verify} messages.
         * @param message CPU message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.ICPU, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CPU message, length delimited. Does not implicitly {@link sysinfo.CPU.verify|verify} messages.
         * @param message CPU message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.ICPU, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CPU message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CPU
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.CPU;

        /**
         * Decodes a CPU message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CPU
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.CPU;

        /**
         * Verifies a CPU message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CPU message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CPU
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.CPU;

        /**
         * Creates a plain object from a CPU message. Also converts values to other types if specified.
         * @param message CPU
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.CPU, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CPU to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CPU
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Disk. */
    interface IDisk {

        /** Disk kind */
        kind?: (string|null);

        /** Disk fs */
        fs?: (string|null);

        /** Disk name */
        name?: (string|null);

        /** Disk mountPoint */
        mountPoint?: (string|null);

        /** Disk removable */
        removable?: (boolean|null);

        /** Disk readOnly */
        readOnly?: (boolean|null);

        /** Disk totalSpaceBytes */
        totalSpaceBytes?: (Long|null);

        /** Disk availableSpaceBytes */
        availableSpaceBytes?: (Long|null);

        /** Disk totalReadBytes */
        totalReadBytes?: (Long|null);

        /** Disk totalWrittenBytes */
        totalWrittenBytes?: (Long|null);
    }

    /** Represents a Disk. */
    class Disk implements IDisk {

        /**
         * Constructs a new Disk.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IDisk);

        /** Disk kind. */
        public kind: string;

        /** Disk fs. */
        public fs: string;

        /** Disk name. */
        public name: string;

        /** Disk mountPoint. */
        public mountPoint: string;

        /** Disk removable. */
        public removable: boolean;

        /** Disk readOnly. */
        public readOnly: boolean;

        /** Disk totalSpaceBytes. */
        public totalSpaceBytes: Long;

        /** Disk availableSpaceBytes. */
        public availableSpaceBytes: Long;

        /** Disk totalReadBytes. */
        public totalReadBytes: Long;

        /** Disk totalWrittenBytes. */
        public totalWrittenBytes: Long;

        /**
         * Creates a new Disk instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Disk instance
         */
        public static create(properties?: sysinfo.IDisk): sysinfo.Disk;

        /**
         * Encodes the specified Disk message. Does not implicitly {@link sysinfo.Disk.verify|verify} messages.
         * @param message Disk message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IDisk, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Disk message, length delimited. Does not implicitly {@link sysinfo.Disk.verify|verify} messages.
         * @param message Disk message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IDisk, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Disk message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Disk
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.Disk;

        /**
         * Decodes a Disk message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Disk
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.Disk;

        /**
         * Verifies a Disk message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Disk message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Disk
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.Disk;

        /**
         * Creates a plain object from a Disk message. Also converts values to other types if specified.
         * @param message Disk
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.Disk, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Disk to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Disk
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Motherboard. */
    interface IMotherboard {

        /** Motherboard name */
        name?: (string|null);

        /** Motherboard vendorName */
        vendorName?: (string|null);

        /** Motherboard version */
        version?: (string|null);

        /** Motherboard serialNumber */
        serialNumber?: (string|null);

        /** Motherboard assetTag */
        assetTag?: (string|null);
    }

    /** Represents a Motherboard. */
    class Motherboard implements IMotherboard {

        /**
         * Constructs a new Motherboard.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IMotherboard);

        /** Motherboard name. */
        public name: string;

        /** Motherboard vendorName. */
        public vendorName: string;

        /** Motherboard version. */
        public version: string;

        /** Motherboard serialNumber. */
        public serialNumber: string;

        /** Motherboard assetTag. */
        public assetTag: string;

        /**
         * Creates a new Motherboard instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Motherboard instance
         */
        public static create(properties?: sysinfo.IMotherboard): sysinfo.Motherboard;

        /**
         * Encodes the specified Motherboard message. Does not implicitly {@link sysinfo.Motherboard.verify|verify} messages.
         * @param message Motherboard message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IMotherboard, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Motherboard message, length delimited. Does not implicitly {@link sysinfo.Motherboard.verify|verify} messages.
         * @param message Motherboard message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IMotherboard, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Motherboard message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Motherboard
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.Motherboard;

        /**
         * Decodes a Motherboard message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Motherboard
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.Motherboard;

        /**
         * Verifies a Motherboard message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Motherboard message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Motherboard
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.Motherboard;

        /**
         * Creates a plain object from a Motherboard message. Also converts values to other types if specified.
         * @param message Motherboard
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.Motherboard, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Motherboard to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Motherboard
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a User. */
    interface IUser {

        /** User name */
        name?: (string|null);

        /** User groups */
        groups?: (string[]|null);
    }

    /** Represents a User. */
    class User implements IUser {

        /**
         * Constructs a new User.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IUser);

        /** User name. */
        public name: string;

        /** User groups. */
        public groups: string[];

        /**
         * Creates a new User instance using the specified properties.
         * @param [properties] Properties to set
         * @returns User instance
         */
        public static create(properties?: sysinfo.IUser): sysinfo.User;

        /**
         * Encodes the specified User message. Does not implicitly {@link sysinfo.User.verify|verify} messages.
         * @param message User message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IUser, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified User message, length delimited. Does not implicitly {@link sysinfo.User.verify|verify} messages.
         * @param message User message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IUser, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a User message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns User
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.User;

        /**
         * Decodes a User message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns User
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.User;

        /**
         * Verifies a User message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a User message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns User
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.User;

        /**
         * Creates a plain object from a User message. Also converts values to other types if specified.
         * @param message User
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.User, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this User to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for User
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a NetworkIp. */
    interface INetworkIp {

        /** NetworkIp addr */
        addr?: (string|null);
    }

    /** Represents a NetworkIp. */
    class NetworkIp implements INetworkIp {

        /**
         * Constructs a new NetworkIp.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.INetworkIp);

        /** NetworkIp addr. */
        public addr: string;

        /**
         * Creates a new NetworkIp instance using the specified properties.
         * @param [properties] Properties to set
         * @returns NetworkIp instance
         */
        public static create(properties?: sysinfo.INetworkIp): sysinfo.NetworkIp;

        /**
         * Encodes the specified NetworkIp message. Does not implicitly {@link sysinfo.NetworkIp.verify|verify} messages.
         * @param message NetworkIp message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.INetworkIp, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified NetworkIp message, length delimited. Does not implicitly {@link sysinfo.NetworkIp.verify|verify} messages.
         * @param message NetworkIp message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.INetworkIp, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a NetworkIp message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns NetworkIp
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.NetworkIp;

        /**
         * Decodes a NetworkIp message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns NetworkIp
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.NetworkIp;

        /**
         * Verifies a NetworkIp message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a NetworkIp message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns NetworkIp
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.NetworkIp;

        /**
         * Creates a plain object from a NetworkIp message. Also converts values to other types if specified.
         * @param message NetworkIp
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.NetworkIp, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this NetworkIp to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for NetworkIp
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Network. */
    interface INetwork {

        /** Network iface */
        iface?: (string|null);

        /** Network macAddress */
        macAddress?: (string|null);

        /** Network ips */
        ips?: (sysinfo.INetworkIp[]|null);

        /** Network bytesReceived */
        bytesReceived?: (Long|null);

        /** Network bytesTransmitted */
        bytesTransmitted?: (Long|null);

        /** Network packetsReceived */
        packetsReceived?: (Long|null);

        /** Network packetsTransmitted */
        packetsTransmitted?: (Long|null);

        /** Network errorsReceived */
        errorsReceived?: (Long|null);

        /** Network errorsTransmitted */
        errorsTransmitted?: (Long|null);
    }

    /** Represents a Network. */
    class Network implements INetwork {

        /**
         * Constructs a new Network.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.INetwork);

        /** Network iface. */
        public iface: string;

        /** Network macAddress. */
        public macAddress: string;

        /** Network ips. */
        public ips: sysinfo.INetworkIp[];

        /** Network bytesReceived. */
        public bytesReceived: Long;

        /** Network bytesTransmitted. */
        public bytesTransmitted: Long;

        /** Network packetsReceived. */
        public packetsReceived: Long;

        /** Network packetsTransmitted. */
        public packetsTransmitted: Long;

        /** Network errorsReceived. */
        public errorsReceived: Long;

        /** Network errorsTransmitted. */
        public errorsTransmitted: Long;

        /**
         * Creates a new Network instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Network instance
         */
        public static create(properties?: sysinfo.INetwork): sysinfo.Network;

        /**
         * Encodes the specified Network message. Does not implicitly {@link sysinfo.Network.verify|verify} messages.
         * @param message Network message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.INetwork, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Network message, length delimited. Does not implicitly {@link sysinfo.Network.verify|verify} messages.
         * @param message Network message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.INetwork, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Network message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Network
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.Network;

        /**
         * Decodes a Network message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Network
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.Network;

        /**
         * Verifies a Network message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Network message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Network
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.Network;

        /**
         * Creates a plain object from a Network message. Also converts values to other types if specified.
         * @param message Network
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.Network, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Network to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Network
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ProcessInfo. */
    interface IProcessInfo {

        /** ProcessInfo pid */
        pid?: (number|null);

        /** ProcessInfo parentPid */
        parentPid?: (Long|null);

        /** ProcessInfo name */
        name?: (string|null);

        /** ProcessInfo exe */
        exe?: (string|null);

        /** ProcessInfo cmd */
        cmd?: (string[]|null);

        /** ProcessInfo cwd */
        cwd?: (string|null);

        /** ProcessInfo kind */
        kind?: (string|null);

        /** ProcessInfo status */
        status?: (string|null);

        /** ProcessInfo userName */
        userName?: (string|null);

        /** ProcessInfo uid */
        uid?: (Long|null);

        /** ProcessInfo gid */
        gid?: (Long|null);

        /** ProcessInfo sessionId */
        sessionId?: (Long|null);

        /** ProcessInfo startTimeEpochSeconds */
        startTimeEpochSeconds?: (Long|null);

        /** ProcessInfo runTimeSeconds */
        runTimeSeconds?: (Long|null);

        /** ProcessInfo threadCount */
        threadCount?: (number|null);

        /** ProcessInfo cpuUsage */
        cpuUsage?: (number|null);

        /** ProcessInfo memoryBytes */
        memoryBytes?: (Long|null);

        /** ProcessInfo virtualMemoryBytes */
        virtualMemoryBytes?: (Long|null);

        /** ProcessInfo accumulatedCpuTimeMs */
        accumulatedCpuTimeMs?: (Long|null);

        /** ProcessInfo totalReadBytes */
        totalReadBytes?: (Long|null);

        /** ProcessInfo totalWrittenBytes */
        totalWrittenBytes?: (Long|null);

        /** ProcessInfo readBytes */
        readBytes?: (Long|null);

        /** ProcessInfo writtenBytes */
        writtenBytes?: (Long|null);
    }

    /** Represents a ProcessInfo. */
    class ProcessInfo implements IProcessInfo {

        /**
         * Constructs a new ProcessInfo.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IProcessInfo);

        /** ProcessInfo pid. */
        public pid: number;

        /** ProcessInfo parentPid. */
        public parentPid: Long;

        /** ProcessInfo name. */
        public name: string;

        /** ProcessInfo exe. */
        public exe: string;

        /** ProcessInfo cmd. */
        public cmd: string[];

        /** ProcessInfo cwd. */
        public cwd: string;

        /** ProcessInfo kind. */
        public kind: string;

        /** ProcessInfo status. */
        public status: string;

        /** ProcessInfo userName. */
        public userName: string;

        /** ProcessInfo uid. */
        public uid: Long;

        /** ProcessInfo gid. */
        public gid: Long;

        /** ProcessInfo sessionId. */
        public sessionId: Long;

        /** ProcessInfo startTimeEpochSeconds. */
        public startTimeEpochSeconds: Long;

        /** ProcessInfo runTimeSeconds. */
        public runTimeSeconds: Long;

        /** ProcessInfo threadCount. */
        public threadCount: number;

        /** ProcessInfo cpuUsage. */
        public cpuUsage: number;

        /** ProcessInfo memoryBytes. */
        public memoryBytes: Long;

        /** ProcessInfo virtualMemoryBytes. */
        public virtualMemoryBytes: Long;

        /** ProcessInfo accumulatedCpuTimeMs. */
        public accumulatedCpuTimeMs: Long;

        /** ProcessInfo totalReadBytes. */
        public totalReadBytes: Long;

        /** ProcessInfo totalWrittenBytes. */
        public totalWrittenBytes: Long;

        /** ProcessInfo readBytes. */
        public readBytes: Long;

        /** ProcessInfo writtenBytes. */
        public writtenBytes: Long;

        /**
         * Creates a new ProcessInfo instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ProcessInfo instance
         */
        public static create(properties?: sysinfo.IProcessInfo): sysinfo.ProcessInfo;

        /**
         * Encodes the specified ProcessInfo message. Does not implicitly {@link sysinfo.ProcessInfo.verify|verify} messages.
         * @param message ProcessInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IProcessInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ProcessInfo message, length delimited. Does not implicitly {@link sysinfo.ProcessInfo.verify|verify} messages.
         * @param message ProcessInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IProcessInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ProcessInfo message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ProcessInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.ProcessInfo;

        /**
         * Decodes a ProcessInfo message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ProcessInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.ProcessInfo;

        /**
         * Verifies a ProcessInfo message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ProcessInfo message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ProcessInfo
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.ProcessInfo;

        /**
         * Creates a plain object from a ProcessInfo message. Also converts values to other types if specified.
         * @param message ProcessInfo
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.ProcessInfo, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ProcessInfo to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ProcessInfo
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a TemperatureSensor. */
    interface ITemperatureSensor {

        /** TemperatureSensor id */
        id?: (string|null);

        /** TemperatureSensor name */
        name?: (string|null);

        /** TemperatureSensor value */
        value?: (number|null);

        /** TemperatureSensor max */
        max?: (number|null);

        /** TemperatureSensor critical */
        critical?: (number|null);
    }

    /** Represents a TemperatureSensor. */
    class TemperatureSensor implements ITemperatureSensor {

        /**
         * Constructs a new TemperatureSensor.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.ITemperatureSensor);

        /** TemperatureSensor id. */
        public id: string;

        /** TemperatureSensor name. */
        public name: string;

        /** TemperatureSensor value. */
        public value: number;

        /** TemperatureSensor max. */
        public max: number;

        /** TemperatureSensor critical. */
        public critical: number;

        /**
         * Creates a new TemperatureSensor instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TemperatureSensor instance
         */
        public static create(properties?: sysinfo.ITemperatureSensor): sysinfo.TemperatureSensor;

        /**
         * Encodes the specified TemperatureSensor message. Does not implicitly {@link sysinfo.TemperatureSensor.verify|verify} messages.
         * @param message TemperatureSensor message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.ITemperatureSensor, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TemperatureSensor message, length delimited. Does not implicitly {@link sysinfo.TemperatureSensor.verify|verify} messages.
         * @param message TemperatureSensor message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.ITemperatureSensor, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TemperatureSensor message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns TemperatureSensor
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.TemperatureSensor;

        /**
         * Decodes a TemperatureSensor message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns TemperatureSensor
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.TemperatureSensor;

        /**
         * Verifies a TemperatureSensor message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TemperatureSensor message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TemperatureSensor
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.TemperatureSensor;

        /**
         * Creates a plain object from a TemperatureSensor message. Also converts values to other types if specified.
         * @param message TemperatureSensor
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.TemperatureSensor, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TemperatureSensor to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for TemperatureSensor
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a PowerSourceAttribute. */
    interface IPowerSourceAttribute {

        /** PowerSourceAttribute key */
        key?: (string|null);

        /** PowerSourceAttribute value */
        value?: (string|null);
    }

    /** Represents a PowerSourceAttribute. */
    class PowerSourceAttribute implements IPowerSourceAttribute {

        /**
         * Constructs a new PowerSourceAttribute.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IPowerSourceAttribute);

        /** PowerSourceAttribute key. */
        public key: string;

        /** PowerSourceAttribute value. */
        public value: string;

        /**
         * Creates a new PowerSourceAttribute instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PowerSourceAttribute instance
         */
        public static create(properties?: sysinfo.IPowerSourceAttribute): sysinfo.PowerSourceAttribute;

        /**
         * Encodes the specified PowerSourceAttribute message. Does not implicitly {@link sysinfo.PowerSourceAttribute.verify|verify} messages.
         * @param message PowerSourceAttribute message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IPowerSourceAttribute, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PowerSourceAttribute message, length delimited. Does not implicitly {@link sysinfo.PowerSourceAttribute.verify|verify} messages.
         * @param message PowerSourceAttribute message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IPowerSourceAttribute, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PowerSourceAttribute message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns PowerSourceAttribute
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.PowerSourceAttribute;

        /**
         * Decodes a PowerSourceAttribute message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns PowerSourceAttribute
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.PowerSourceAttribute;

        /**
         * Verifies a PowerSourceAttribute message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PowerSourceAttribute message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PowerSourceAttribute
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.PowerSourceAttribute;

        /**
         * Creates a plain object from a PowerSourceAttribute message. Also converts values to other types if specified.
         * @param message PowerSourceAttribute
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.PowerSourceAttribute, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PowerSourceAttribute to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for PowerSourceAttribute
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a PowerSource. */
    interface IPowerSource {

        /** PowerSource name */
        name?: (string|null);

        /** PowerSource attributes */
        attributes?: (sysinfo.IPowerSourceAttribute[]|null);
    }

    /** Represents a PowerSource. */
    class PowerSource implements IPowerSource {

        /**
         * Constructs a new PowerSource.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IPowerSource);

        /** PowerSource name. */
        public name: string;

        /** PowerSource attributes. */
        public attributes: sysinfo.IPowerSourceAttribute[];

        /**
         * Creates a new PowerSource instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PowerSource instance
         */
        public static create(properties?: sysinfo.IPowerSource): sysinfo.PowerSource;

        /**
         * Encodes the specified PowerSource message. Does not implicitly {@link sysinfo.PowerSource.verify|verify} messages.
         * @param message PowerSource message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IPowerSource, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PowerSource message, length delimited. Does not implicitly {@link sysinfo.PowerSource.verify|verify} messages.
         * @param message PowerSource message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IPowerSource, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PowerSource message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns PowerSource
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.PowerSource;

        /**
         * Decodes a PowerSource message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns PowerSource
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.PowerSource;

        /**
         * Verifies a PowerSource message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PowerSource message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PowerSource
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.PowerSource;

        /**
         * Creates a plain object from a PowerSource message. Also converts values to other types if specified.
         * @param message PowerSource
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.PowerSource, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PowerSource to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for PowerSource
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a RpiThrottling. */
    interface IRpiThrottling {

        /** RpiThrottling raw */
        raw?: (number|null);

        /** RpiThrottling underVoltage */
        underVoltage?: (boolean|null);

        /** RpiThrottling armFrequencyCapped */
        armFrequencyCapped?: (boolean|null);

        /** RpiThrottling throttled */
        throttled?: (boolean|null);

        /** RpiThrottling softTempLimit */
        softTempLimit?: (boolean|null);

        /** RpiThrottling underVoltageSinceBoot */
        underVoltageSinceBoot?: (boolean|null);

        /** RpiThrottling armFrequencyCappedSinceBoot */
        armFrequencyCappedSinceBoot?: (boolean|null);

        /** RpiThrottling throttledSinceBoot */
        throttledSinceBoot?: (boolean|null);

        /** RpiThrottling softTempLimitSinceBoot */
        softTempLimitSinceBoot?: (boolean|null);
    }

    /** Represents a RpiThrottling. */
    class RpiThrottling implements IRpiThrottling {

        /**
         * Constructs a new RpiThrottling.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IRpiThrottling);

        /** RpiThrottling raw. */
        public raw: number;

        /** RpiThrottling underVoltage. */
        public underVoltage: boolean;

        /** RpiThrottling armFrequencyCapped. */
        public armFrequencyCapped: boolean;

        /** RpiThrottling throttled. */
        public throttled: boolean;

        /** RpiThrottling softTempLimit. */
        public softTempLimit: boolean;

        /** RpiThrottling underVoltageSinceBoot. */
        public underVoltageSinceBoot: boolean;

        /** RpiThrottling armFrequencyCappedSinceBoot. */
        public armFrequencyCappedSinceBoot: boolean;

        /** RpiThrottling throttledSinceBoot. */
        public throttledSinceBoot: boolean;

        /** RpiThrottling softTempLimitSinceBoot. */
        public softTempLimitSinceBoot: boolean;

        /**
         * Creates a new RpiThrottling instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RpiThrottling instance
         */
        public static create(properties?: sysinfo.IRpiThrottling): sysinfo.RpiThrottling;

        /**
         * Encodes the specified RpiThrottling message. Does not implicitly {@link sysinfo.RpiThrottling.verify|verify} messages.
         * @param message RpiThrottling message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IRpiThrottling, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RpiThrottling message, length delimited. Does not implicitly {@link sysinfo.RpiThrottling.verify|verify} messages.
         * @param message RpiThrottling message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IRpiThrottling, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RpiThrottling message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RpiThrottling
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.RpiThrottling;

        /**
         * Decodes a RpiThrottling message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RpiThrottling
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.RpiThrottling;

        /**
         * Verifies a RpiThrottling message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RpiThrottling message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RpiThrottling
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.RpiThrottling;

        /**
         * Creates a plain object from a RpiThrottling message. Also converts values to other types if specified.
         * @param message RpiThrottling
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.RpiThrottling, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RpiThrottling to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RpiThrottling
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CoolingDevice. */
    interface ICoolingDevice {

        /** CoolingDevice name */
        name?: (string|null);

        /** CoolingDevice type */
        type?: (string|null);

        /** CoolingDevice curState */
        curState?: (Long|null);

        /** CoolingDevice maxState */
        maxState?: (Long|null);
    }

    /** Represents a CoolingDevice. */
    class CoolingDevice implements ICoolingDevice {

        /**
         * Constructs a new CoolingDevice.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.ICoolingDevice);

        /** CoolingDevice name. */
        public name: string;

        /** CoolingDevice type. */
        public type: string;

        /** CoolingDevice curState. */
        public curState: Long;

        /** CoolingDevice maxState. */
        public maxState: Long;

        /**
         * Creates a new CoolingDevice instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CoolingDevice instance
         */
        public static create(properties?: sysinfo.ICoolingDevice): sysinfo.CoolingDevice;

        /**
         * Encodes the specified CoolingDevice message. Does not implicitly {@link sysinfo.CoolingDevice.verify|verify} messages.
         * @param message CoolingDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.ICoolingDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CoolingDevice message, length delimited. Does not implicitly {@link sysinfo.CoolingDevice.verify|verify} messages.
         * @param message CoolingDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.ICoolingDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CoolingDevice message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CoolingDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.CoolingDevice;

        /**
         * Decodes a CoolingDevice message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CoolingDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.CoolingDevice;

        /**
         * Verifies a CoolingDevice message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CoolingDevice message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CoolingDevice
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.CoolingDevice;

        /**
         * Creates a plain object from a CoolingDevice message. Also converts values to other types if specified.
         * @param message CoolingDevice
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.CoolingDevice, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CoolingDevice to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CoolingDevice
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CpuFreqPolicy. */
    interface ICpuFreqPolicy {

        /** CpuFreqPolicy name */
        name?: (string|null);

        /** CpuFreqPolicy scalingGovernor */
        scalingGovernor?: (string|null);

        /** CpuFreqPolicy scalingCurFreqKhz */
        scalingCurFreqKhz?: (Long|null);

        /** CpuFreqPolicy scalingMinFreqKhz */
        scalingMinFreqKhz?: (Long|null);

        /** CpuFreqPolicy scalingMaxFreqKhz */
        scalingMaxFreqKhz?: (Long|null);

        /** CpuFreqPolicy cpuinfoMinFreqKhz */
        cpuinfoMinFreqKhz?: (Long|null);

        /** CpuFreqPolicy cpuinfoMaxFreqKhz */
        cpuinfoMaxFreqKhz?: (Long|null);
    }

    /** Represents a CpuFreqPolicy. */
    class CpuFreqPolicy implements ICpuFreqPolicy {

        /**
         * Constructs a new CpuFreqPolicy.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.ICpuFreqPolicy);

        /** CpuFreqPolicy name. */
        public name: string;

        /** CpuFreqPolicy scalingGovernor. */
        public scalingGovernor: string;

        /** CpuFreqPolicy scalingCurFreqKhz. */
        public scalingCurFreqKhz: Long;

        /** CpuFreqPolicy scalingMinFreqKhz. */
        public scalingMinFreqKhz: Long;

        /** CpuFreqPolicy scalingMaxFreqKhz. */
        public scalingMaxFreqKhz: Long;

        /** CpuFreqPolicy cpuinfoMinFreqKhz. */
        public cpuinfoMinFreqKhz: Long;

        /** CpuFreqPolicy cpuinfoMaxFreqKhz. */
        public cpuinfoMaxFreqKhz: Long;

        /**
         * Creates a new CpuFreqPolicy instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CpuFreqPolicy instance
         */
        public static create(properties?: sysinfo.ICpuFreqPolicy): sysinfo.CpuFreqPolicy;

        /**
         * Encodes the specified CpuFreqPolicy message. Does not implicitly {@link sysinfo.CpuFreqPolicy.verify|verify} messages.
         * @param message CpuFreqPolicy message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.ICpuFreqPolicy, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CpuFreqPolicy message, length delimited. Does not implicitly {@link sysinfo.CpuFreqPolicy.verify|verify} messages.
         * @param message CpuFreqPolicy message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.ICpuFreqPolicy, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CpuFreqPolicy message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CpuFreqPolicy
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.CpuFreqPolicy;

        /**
         * Decodes a CpuFreqPolicy message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CpuFreqPolicy
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.CpuFreqPolicy;

        /**
         * Verifies a CpuFreqPolicy message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CpuFreqPolicy message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CpuFreqPolicy
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.CpuFreqPolicy;

        /**
         * Creates a plain object from a CpuFreqPolicy message. Also converts values to other types if specified.
         * @param message CpuFreqPolicy
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.CpuFreqPolicy, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CpuFreqPolicy to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CpuFreqPolicy
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ThrottlingState. */
    interface IThrottlingState {

        /** ThrottlingState rpi */
        rpi?: (sysinfo.IRpiThrottling|null);

        /** ThrottlingState thermallyThrottled */
        thermallyThrottled?: (boolean|null);

        /** ThrottlingState coolingDevices */
        coolingDevices?: (sysinfo.ICoolingDevice[]|null);

        /** ThrottlingState cpufreqPolicies */
        cpufreqPolicies?: (sysinfo.ICpuFreqPolicy[]|null);
    }

    /** Represents a ThrottlingState. */
    class ThrottlingState implements IThrottlingState {

        /**
         * Constructs a new ThrottlingState.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.IThrottlingState);

        /** ThrottlingState rpi. */
        public rpi?: (sysinfo.IRpiThrottling|null);

        /** ThrottlingState thermallyThrottled. */
        public thermallyThrottled: boolean;

        /** ThrottlingState coolingDevices. */
        public coolingDevices: sysinfo.ICoolingDevice[];

        /** ThrottlingState cpufreqPolicies. */
        public cpufreqPolicies: sysinfo.ICpuFreqPolicy[];

        /**
         * Creates a new ThrottlingState instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ThrottlingState instance
         */
        public static create(properties?: sysinfo.IThrottlingState): sysinfo.ThrottlingState;

        /**
         * Encodes the specified ThrottlingState message. Does not implicitly {@link sysinfo.ThrottlingState.verify|verify} messages.
         * @param message ThrottlingState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.IThrottlingState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ThrottlingState message, length delimited. Does not implicitly {@link sysinfo.ThrottlingState.verify|verify} messages.
         * @param message ThrottlingState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.IThrottlingState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ThrottlingState message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ThrottlingState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.ThrottlingState;

        /**
         * Decodes a ThrottlingState message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ThrottlingState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.ThrottlingState;

        /**
         * Verifies a ThrottlingState message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ThrottlingState message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ThrottlingState
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.ThrottlingState;

        /**
         * Creates a plain object from a ThrottlingState message. Also converts values to other types if specified.
         * @param message ThrottlingState
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.ThrottlingState, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ThrottlingState to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ThrottlingState
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CellularAttribute. */
    interface ICellularAttribute {

        /** CellularAttribute key */
        key?: (string|null);

        /** CellularAttribute value */
        value?: (string|null);
    }

    /** Represents a CellularAttribute. */
    class CellularAttribute implements ICellularAttribute {

        /**
         * Constructs a new CellularAttribute.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.ICellularAttribute);

        /** CellularAttribute key. */
        public key: string;

        /** CellularAttribute value. */
        public value: string;

        /**
         * Creates a new CellularAttribute instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CellularAttribute instance
         */
        public static create(properties?: sysinfo.ICellularAttribute): sysinfo.CellularAttribute;

        /**
         * Encodes the specified CellularAttribute message. Does not implicitly {@link sysinfo.CellularAttribute.verify|verify} messages.
         * @param message CellularAttribute message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.ICellularAttribute, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CellularAttribute message, length delimited. Does not implicitly {@link sysinfo.CellularAttribute.verify|verify} messages.
         * @param message CellularAttribute message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.ICellularAttribute, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CellularAttribute message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CellularAttribute
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.CellularAttribute;

        /**
         * Decodes a CellularAttribute message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CellularAttribute
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.CellularAttribute;

        /**
         * Verifies a CellularAttribute message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CellularAttribute message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CellularAttribute
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.CellularAttribute;

        /**
         * Creates a plain object from a CellularAttribute message. Also converts values to other types if specified.
         * @param message CellularAttribute
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.CellularAttribute, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CellularAttribute to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CellularAttribute
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CellularError. */
    interface ICellularError {

        /** CellularError monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** CellularError localStampNs */
        localStampNs?: (Long|null);

        /** CellularError appStartId */
        appStartId?: (Long|null);

        /** CellularError scope */
        scope?: (string|null);

        /** CellularError path */
        path?: (string|null);

        /** CellularError message */
        message?: (string|null);

        /** CellularError exitCode */
        exitCode?: (number|null);

        /** CellularError timedOut */
        timedOut?: (boolean|null);
    }

    /** Represents a CellularError. */
    class CellularError implements ICellularError {

        /**
         * Constructs a new CellularError.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.ICellularError);

        /** CellularError monotonicStampNs. */
        public monotonicStampNs: Long;

        /** CellularError localStampNs. */
        public localStampNs: Long;

        /** CellularError appStartId. */
        public appStartId: Long;

        /** CellularError scope. */
        public scope: string;

        /** CellularError path. */
        public path: string;

        /** CellularError message. */
        public message: string;

        /** CellularError exitCode. */
        public exitCode: number;

        /** CellularError timedOut. */
        public timedOut: boolean;

        /**
         * Creates a new CellularError instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CellularError instance
         */
        public static create(properties?: sysinfo.ICellularError): sysinfo.CellularError;

        /**
         * Encodes the specified CellularError message. Does not implicitly {@link sysinfo.CellularError.verify|verify} messages.
         * @param message CellularError message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.ICellularError, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CellularError message, length delimited. Does not implicitly {@link sysinfo.CellularError.verify|verify} messages.
         * @param message CellularError message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.ICellularError, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CellularError message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CellularError
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.CellularError;

        /**
         * Decodes a CellularError message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CellularError
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.CellularError;

        /**
         * Verifies a CellularError message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CellularError message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CellularError
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.CellularError;

        /**
         * Creates a plain object from a CellularError message. Also converts values to other types if specified.
         * @param message CellularError
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.CellularError, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CellularError to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CellularError
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CellularIpConfig. */
    interface ICellularIpConfig {

        /** CellularIpConfig family */
        family?: (string|null);

        /** CellularIpConfig method */
        method?: (string|null);

        /** CellularIpConfig address */
        address?: (string|null);

        /** CellularIpConfig prefix */
        prefix?: (number|null);

        /** CellularIpConfig gateway */
        gateway?: (string|null);

        /** CellularIpConfig dns */
        dns?: (string[]|null);

        /** CellularIpConfig attributes */
        attributes?: (sysinfo.ICellularAttribute[]|null);
    }

    /** Represents a CellularIpConfig. */
    class CellularIpConfig implements ICellularIpConfig {

        /**
         * Constructs a new CellularIpConfig.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.ICellularIpConfig);

        /** CellularIpConfig family. */
        public family: string;

        /** CellularIpConfig method. */
        public method: string;

        /** CellularIpConfig address. */
        public address: string;

        /** CellularIpConfig prefix. */
        public prefix: number;

        /** CellularIpConfig gateway. */
        public gateway: string;

        /** CellularIpConfig dns. */
        public dns: string[];

        /** CellularIpConfig attributes. */
        public attributes: sysinfo.ICellularAttribute[];

        /**
         * Creates a new CellularIpConfig instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CellularIpConfig instance
         */
        public static create(properties?: sysinfo.ICellularIpConfig): sysinfo.CellularIpConfig;

        /**
         * Encodes the specified CellularIpConfig message. Does not implicitly {@link sysinfo.CellularIpConfig.verify|verify} messages.
         * @param message CellularIpConfig message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.ICellularIpConfig, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CellularIpConfig message, length delimited. Does not implicitly {@link sysinfo.CellularIpConfig.verify|verify} messages.
         * @param message CellularIpConfig message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.ICellularIpConfig, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CellularIpConfig message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CellularIpConfig
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.CellularIpConfig;

        /**
         * Decodes a CellularIpConfig message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CellularIpConfig
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.CellularIpConfig;

        /**
         * Verifies a CellularIpConfig message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CellularIpConfig message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CellularIpConfig
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.CellularIpConfig;

        /**
         * Creates a plain object from a CellularIpConfig message. Also converts values to other types if specified.
         * @param message CellularIpConfig
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.CellularIpConfig, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CellularIpConfig to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CellularIpConfig
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CellularBearer. */
    interface ICellularBearer {

        /** CellularBearer monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** CellularBearer localStampNs */
        localStampNs?: (Long|null);

        /** CellularBearer appStartId */
        appStartId?: (Long|null);

        /** CellularBearer path */
        path?: (string|null);

        /** CellularBearer bearerId */
        bearerId?: (string|null);

        /** CellularBearer type */
        type?: (string|null);

        /** CellularBearer connected */
        connected?: (boolean|null);

        /** CellularBearer suspended */
        suspended?: (boolean|null);

        /** CellularBearer multiplexed */
        multiplexed?: (boolean|null);

        /** CellularBearer interface */
        "interface"?: (string|null);

        /** CellularBearer ipTimeoutSeconds */
        ipTimeoutSeconds?: (number|null);

        /** CellularBearer profileId */
        profileId?: (number|null);

        /** CellularBearer apn */
        apn?: (string|null);

        /** CellularBearer apnType */
        apnType?: (string|null);

        /** CellularBearer roaming */
        roaming?: (string|null);

        /** CellularBearer ip */
        ip?: (sysinfo.ICellularIpConfig[]|null);

        /** CellularBearer attributes */
        attributes?: (sysinfo.ICellularAttribute[]|null);
    }

    /** Represents a CellularBearer. */
    class CellularBearer implements ICellularBearer {

        /**
         * Constructs a new CellularBearer.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.ICellularBearer);

        /** CellularBearer monotonicStampNs. */
        public monotonicStampNs: Long;

        /** CellularBearer localStampNs. */
        public localStampNs: Long;

        /** CellularBearer appStartId. */
        public appStartId: Long;

        /** CellularBearer path. */
        public path: string;

        /** CellularBearer bearerId. */
        public bearerId: string;

        /** CellularBearer type. */
        public type: string;

        /** CellularBearer connected. */
        public connected: boolean;

        /** CellularBearer suspended. */
        public suspended: boolean;

        /** CellularBearer multiplexed. */
        public multiplexed: boolean;

        /** CellularBearer interface. */
        public interface: string;

        /** CellularBearer ipTimeoutSeconds. */
        public ipTimeoutSeconds: number;

        /** CellularBearer profileId. */
        public profileId: number;

        /** CellularBearer apn. */
        public apn: string;

        /** CellularBearer apnType. */
        public apnType: string;

        /** CellularBearer roaming. */
        public roaming: string;

        /** CellularBearer ip. */
        public ip: sysinfo.ICellularIpConfig[];

        /** CellularBearer attributes. */
        public attributes: sysinfo.ICellularAttribute[];

        /**
         * Creates a new CellularBearer instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CellularBearer instance
         */
        public static create(properties?: sysinfo.ICellularBearer): sysinfo.CellularBearer;

        /**
         * Encodes the specified CellularBearer message. Does not implicitly {@link sysinfo.CellularBearer.verify|verify} messages.
         * @param message CellularBearer message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.ICellularBearer, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CellularBearer message, length delimited. Does not implicitly {@link sysinfo.CellularBearer.verify|verify} messages.
         * @param message CellularBearer message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.ICellularBearer, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CellularBearer message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CellularBearer
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.CellularBearer;

        /**
         * Decodes a CellularBearer message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CellularBearer
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.CellularBearer;

        /**
         * Verifies a CellularBearer message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CellularBearer message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CellularBearer
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.CellularBearer;

        /**
         * Creates a plain object from a CellularBearer message. Also converts values to other types if specified.
         * @param message CellularBearer
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.CellularBearer, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CellularBearer to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CellularBearer
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CellularSignal. */
    interface ICellularSignal {

        /** CellularSignal monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** CellularSignal localStampNs */
        localStampNs?: (Long|null);

        /** CellularSignal appStartId */
        appStartId?: (Long|null);

        /** CellularSignal accessTech */
        accessTech?: (string|null);

        /** CellularSignal metrics */
        metrics?: (sysinfo.ICellularAttribute[]|null);
    }

    /** Represents a CellularSignal. */
    class CellularSignal implements ICellularSignal {

        /**
         * Constructs a new CellularSignal.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.ICellularSignal);

        /** CellularSignal monotonicStampNs. */
        public monotonicStampNs: Long;

        /** CellularSignal localStampNs. */
        public localStampNs: Long;

        /** CellularSignal appStartId. */
        public appStartId: Long;

        /** CellularSignal accessTech. */
        public accessTech: string;

        /** CellularSignal metrics. */
        public metrics: sysinfo.ICellularAttribute[];

        /**
         * Creates a new CellularSignal instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CellularSignal instance
         */
        public static create(properties?: sysinfo.ICellularSignal): sysinfo.CellularSignal;

        /**
         * Encodes the specified CellularSignal message. Does not implicitly {@link sysinfo.CellularSignal.verify|verify} messages.
         * @param message CellularSignal message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.ICellularSignal, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CellularSignal message, length delimited. Does not implicitly {@link sysinfo.CellularSignal.verify|verify} messages.
         * @param message CellularSignal message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.ICellularSignal, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CellularSignal message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CellularSignal
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.CellularSignal;

        /**
         * Decodes a CellularSignal message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CellularSignal
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.CellularSignal;

        /**
         * Verifies a CellularSignal message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CellularSignal message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CellularSignal
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.CellularSignal;

        /**
         * Creates a plain object from a CellularSignal message. Also converts values to other types if specified.
         * @param message CellularSignal
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.CellularSignal, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CellularSignal to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CellularSignal
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CellularModem. */
    interface ICellularModem {

        /** CellularModem monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** CellularModem localStampNs */
        localStampNs?: (Long|null);

        /** CellularModem appStartId */
        appStartId?: (Long|null);

        /** CellularModem path */
        path?: (string|null);

        /** CellularModem modemId */
        modemId?: (string|null);

        /** CellularModem manufacturer */
        manufacturer?: (string|null);

        /** CellularModem model */
        model?: (string|null);

        /** CellularModem firmwareRevision */
        firmwareRevision?: (string|null);

        /** CellularModem hardwareRevision */
        hardwareRevision?: (string|null);

        /** CellularModem carrierConfig */
        carrierConfig?: (string|null);

        /** CellularModem equipmentId */
        equipmentId?: (string|null);

        /** CellularModem deviceId */
        deviceId?: (string|null);

        /** CellularModem device */
        device?: (string|null);

        /** CellularModem physdev */
        physdev?: (string|null);

        /** CellularModem drivers */
        drivers?: (string|null);

        /** CellularModem plugin */
        plugin?: (string|null);

        /** CellularModem primaryPort */
        primaryPort?: (string|null);

        /** CellularModem ports */
        ports?: (string|null);

        /** CellularModem state */
        state?: (string|null);

        /** CellularModem failedReason */
        failedReason?: (string|null);

        /** CellularModem powerState */
        powerState?: (string|null);

        /** CellularModem accessTech */
        accessTech?: (string|null);

        /** CellularModem signalQualityPercent */
        signalQualityPercent?: (number|null);

        /** CellularModem signalQualityRecent */
        signalQualityRecent?: (boolean|null);

        /** CellularModem imei */
        imei?: (string|null);

        /** CellularModem operatorId */
        operatorId?: (string|null);

        /** CellularModem operatorName */
        operatorName?: (string|null);

        /** CellularModem registration */
        registration?: (string|null);

        /** CellularModem packetServiceState */
        packetServiceState?: (string|null);

        /** CellularModem primarySimPath */
        primarySimPath?: (string|null);

        /** CellularModem ownNumbers */
        ownNumbers?: (string|null);

        /** CellularModem bearers */
        bearers?: (sysinfo.ICellularBearer[]|null);

        /** CellularModem signals */
        signals?: (sysinfo.ICellularSignal[]|null);

        /** CellularModem attributes */
        attributes?: (sysinfo.ICellularAttribute[]|null);

        /** CellularModem errors */
        errors?: (sysinfo.ICellularError[]|null);
    }

    /** Represents a CellularModem. */
    class CellularModem implements ICellularModem {

        /**
         * Constructs a new CellularModem.
         * @param [properties] Properties to set
         */
        constructor(properties?: sysinfo.ICellularModem);

        /** CellularModem monotonicStampNs. */
        public monotonicStampNs: Long;

        /** CellularModem localStampNs. */
        public localStampNs: Long;

        /** CellularModem appStartId. */
        public appStartId: Long;

        /** CellularModem path. */
        public path: string;

        /** CellularModem modemId. */
        public modemId: string;

        /** CellularModem manufacturer. */
        public manufacturer: string;

        /** CellularModem model. */
        public model: string;

        /** CellularModem firmwareRevision. */
        public firmwareRevision: string;

        /** CellularModem hardwareRevision. */
        public hardwareRevision: string;

        /** CellularModem carrierConfig. */
        public carrierConfig: string;

        /** CellularModem equipmentId. */
        public equipmentId: string;

        /** CellularModem deviceId. */
        public deviceId: string;

        /** CellularModem device. */
        public device: string;

        /** CellularModem physdev. */
        public physdev: string;

        /** CellularModem drivers. */
        public drivers: string;

        /** CellularModem plugin. */
        public plugin: string;

        /** CellularModem primaryPort. */
        public primaryPort: string;

        /** CellularModem ports. */
        public ports: string;

        /** CellularModem state. */
        public state: string;

        /** CellularModem failedReason. */
        public failedReason: string;

        /** CellularModem powerState. */
        public powerState: string;

        /** CellularModem accessTech. */
        public accessTech: string;

        /** CellularModem signalQualityPercent. */
        public signalQualityPercent: number;

        /** CellularModem signalQualityRecent. */
        public signalQualityRecent: boolean;

        /** CellularModem imei. */
        public imei: string;

        /** CellularModem operatorId. */
        public operatorId: string;

        /** CellularModem operatorName. */
        public operatorName: string;

        /** CellularModem registration. */
        public registration: string;

        /** CellularModem packetServiceState. */
        public packetServiceState: string;

        /** CellularModem primarySimPath. */
        public primarySimPath: string;

        /** CellularModem ownNumbers. */
        public ownNumbers: string;

        /** CellularModem bearers. */
        public bearers: sysinfo.ICellularBearer[];

        /** CellularModem signals. */
        public signals: sysinfo.ICellularSignal[];

        /** CellularModem attributes. */
        public attributes: sysinfo.ICellularAttribute[];

        /** CellularModem errors. */
        public errors: sysinfo.ICellularError[];

        /**
         * Creates a new CellularModem instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CellularModem instance
         */
        public static create(properties?: sysinfo.ICellularModem): sysinfo.CellularModem;

        /**
         * Encodes the specified CellularModem message. Does not implicitly {@link sysinfo.CellularModem.verify|verify} messages.
         * @param message CellularModem message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: sysinfo.ICellularModem, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CellularModem message, length delimited. Does not implicitly {@link sysinfo.CellularModem.verify|verify} messages.
         * @param message CellularModem message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: sysinfo.ICellularModem, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CellularModem message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CellularModem
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): sysinfo.CellularModem;

        /**
         * Decodes a CellularModem message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CellularModem
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): sysinfo.CellularModem;

        /**
         * Verifies a CellularModem message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CellularModem message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CellularModem
         */
        public static fromObject(object: { [k: string]: any }): sysinfo.CellularModem;

        /**
         * Creates a plain object from a CellularModem message. Also converts values to other types if specified.
         * @param message CellularModem
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: sysinfo.CellularModem, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CellularModem to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CellularModem
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace arduino_nicla_sense_env. */
export namespace arduino_nicla_sense_env {

    /** ArduinoNiclaSenseEnvSignalType enum. */
    enum ArduinoNiclaSenseEnvSignalType {
        ARDUINO_NICLA_SENSE_ENV_SIGNAL_TYPE_UNSPECIFIED = 0,
        ARDUINO_NICLA_SENSE_ENV_CONNECTED = 1,
        ARDUINO_NICLA_SENSE_ENV_DISCONNECTED = 2,
        ARDUINO_NICLA_SENSE_ENV_REGISTERS_SNAPSHOT = 3,
        ARDUINO_NICLA_SENSE_ENV_COMMAND = 4,
        ARDUINO_NICLA_SENSE_ENV_COMMAND_SUCCESS = 5,
        ARDUINO_NICLA_SENSE_ENV_COMMAND_REJECTED = 6,
        ARDUINO_NICLA_SENSE_ENV_COMMAND_FAILED = 7,
        ARDUINO_NICLA_SENSE_ENV_ERROR = 8
    }

    /** Properties of an ArduinoNiclaSenseEnvDeviceInfo. */
    interface IArduinoNiclaSenseEnvDeviceInfo {

        /** ArduinoNiclaSenseEnvDeviceInfo softwareRevision */
        softwareRevision?: (number|null);

        /** ArduinoNiclaSenseEnvDeviceInfo productId */
        productId?: (number|null);

        /** ArduinoNiclaSenseEnvDeviceInfo serialNumber */
        serialNumber?: (Uint8Array|null);
    }

    /** Represents an ArduinoNiclaSenseEnvDeviceInfo. */
    class ArduinoNiclaSenseEnvDeviceInfo implements IArduinoNiclaSenseEnvDeviceInfo {

        /**
         * Constructs a new ArduinoNiclaSenseEnvDeviceInfo.
         * @param [properties] Properties to set
         */
        constructor(properties?: arduino_nicla_sense_env.IArduinoNiclaSenseEnvDeviceInfo);

        /** ArduinoNiclaSenseEnvDeviceInfo softwareRevision. */
        public softwareRevision: number;

        /** ArduinoNiclaSenseEnvDeviceInfo productId. */
        public productId: number;

        /** ArduinoNiclaSenseEnvDeviceInfo serialNumber. */
        public serialNumber: Uint8Array;

        /**
         * Creates a new ArduinoNiclaSenseEnvDeviceInfo instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ArduinoNiclaSenseEnvDeviceInfo instance
         */
        public static create(properties?: arduino_nicla_sense_env.IArduinoNiclaSenseEnvDeviceInfo): arduino_nicla_sense_env.ArduinoNiclaSenseEnvDeviceInfo;

        /**
         * Encodes the specified ArduinoNiclaSenseEnvDeviceInfo message. Does not implicitly {@link arduino_nicla_sense_env.ArduinoNiclaSenseEnvDeviceInfo.verify|verify} messages.
         * @param message ArduinoNiclaSenseEnvDeviceInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: arduino_nicla_sense_env.IArduinoNiclaSenseEnvDeviceInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ArduinoNiclaSenseEnvDeviceInfo message, length delimited. Does not implicitly {@link arduino_nicla_sense_env.ArduinoNiclaSenseEnvDeviceInfo.verify|verify} messages.
         * @param message ArduinoNiclaSenseEnvDeviceInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: arduino_nicla_sense_env.IArduinoNiclaSenseEnvDeviceInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an ArduinoNiclaSenseEnvDeviceInfo message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ArduinoNiclaSenseEnvDeviceInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): arduino_nicla_sense_env.ArduinoNiclaSenseEnvDeviceInfo;

        /**
         * Decodes an ArduinoNiclaSenseEnvDeviceInfo message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ArduinoNiclaSenseEnvDeviceInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): arduino_nicla_sense_env.ArduinoNiclaSenseEnvDeviceInfo;

        /**
         * Verifies an ArduinoNiclaSenseEnvDeviceInfo message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an ArduinoNiclaSenseEnvDeviceInfo message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ArduinoNiclaSenseEnvDeviceInfo
         */
        public static fromObject(object: { [k: string]: any }): arduino_nicla_sense_env.ArduinoNiclaSenseEnvDeviceInfo;

        /**
         * Creates a plain object from an ArduinoNiclaSenseEnvDeviceInfo message. Also converts values to other types if specified.
         * @param message ArduinoNiclaSenseEnvDeviceInfo
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: arduino_nicla_sense_env.ArduinoNiclaSenseEnvDeviceInfo, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ArduinoNiclaSenseEnvDeviceInfo to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ArduinoNiclaSenseEnvDeviceInfo
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an ArduinoNiclaSenseEnvDevice. */
    interface IArduinoNiclaSenseEnvDevice {

        /** ArduinoNiclaSenseEnvDevice id */
        id?: (string|null);

        /** ArduinoNiclaSenseEnvDevice i2cBus */
        i2cBus?: (number|null);

        /** ArduinoNiclaSenseEnvDevice i2cAddress */
        i2cAddress?: (number|null);

        /** ArduinoNiclaSenseEnvDevice info */
        info?: (arduino_nicla_sense_env.IArduinoNiclaSenseEnvDeviceInfo|null);
    }

    /** Represents an ArduinoNiclaSenseEnvDevice. */
    class ArduinoNiclaSenseEnvDevice implements IArduinoNiclaSenseEnvDevice {

        /**
         * Constructs a new ArduinoNiclaSenseEnvDevice.
         * @param [properties] Properties to set
         */
        constructor(properties?: arduino_nicla_sense_env.IArduinoNiclaSenseEnvDevice);

        /** ArduinoNiclaSenseEnvDevice id. */
        public id: string;

        /** ArduinoNiclaSenseEnvDevice i2cBus. */
        public i2cBus: number;

        /** ArduinoNiclaSenseEnvDevice i2cAddress. */
        public i2cAddress: number;

        /** ArduinoNiclaSenseEnvDevice info. */
        public info?: (arduino_nicla_sense_env.IArduinoNiclaSenseEnvDeviceInfo|null);

        /**
         * Creates a new ArduinoNiclaSenseEnvDevice instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ArduinoNiclaSenseEnvDevice instance
         */
        public static create(properties?: arduino_nicla_sense_env.IArduinoNiclaSenseEnvDevice): arduino_nicla_sense_env.ArduinoNiclaSenseEnvDevice;

        /**
         * Encodes the specified ArduinoNiclaSenseEnvDevice message. Does not implicitly {@link arduino_nicla_sense_env.ArduinoNiclaSenseEnvDevice.verify|verify} messages.
         * @param message ArduinoNiclaSenseEnvDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: arduino_nicla_sense_env.IArduinoNiclaSenseEnvDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ArduinoNiclaSenseEnvDevice message, length delimited. Does not implicitly {@link arduino_nicla_sense_env.ArduinoNiclaSenseEnvDevice.verify|verify} messages.
         * @param message ArduinoNiclaSenseEnvDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: arduino_nicla_sense_env.IArduinoNiclaSenseEnvDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an ArduinoNiclaSenseEnvDevice message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ArduinoNiclaSenseEnvDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): arduino_nicla_sense_env.ArduinoNiclaSenseEnvDevice;

        /**
         * Decodes an ArduinoNiclaSenseEnvDevice message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ArduinoNiclaSenseEnvDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): arduino_nicla_sense_env.ArduinoNiclaSenseEnvDevice;

        /**
         * Verifies an ArduinoNiclaSenseEnvDevice message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an ArduinoNiclaSenseEnvDevice message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ArduinoNiclaSenseEnvDevice
         */
        public static fromObject(object: { [k: string]: any }): arduino_nicla_sense_env.ArduinoNiclaSenseEnvDevice;

        /**
         * Creates a plain object from an ArduinoNiclaSenseEnvDevice message. Also converts values to other types if specified.
         * @param message ArduinoNiclaSenseEnvDevice
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: arduino_nicla_sense_env.ArduinoNiclaSenseEnvDevice, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ArduinoNiclaSenseEnvDevice to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ArduinoNiclaSenseEnvDevice
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a WriteRegistersCommand. */
    interface IWriteRegistersCommand {

        /** WriteRegistersCommand startRegister */
        startRegister?: (number|null);

        /** WriteRegistersCommand data */
        data?: (Uint8Array|null);
    }

    /** Represents a WriteRegistersCommand. */
    class WriteRegistersCommand implements IWriteRegistersCommand {

        /**
         * Constructs a new WriteRegistersCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: arduino_nicla_sense_env.IWriteRegistersCommand);

        /** WriteRegistersCommand startRegister. */
        public startRegister: number;

        /** WriteRegistersCommand data. */
        public data: Uint8Array;

        /**
         * Creates a new WriteRegistersCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns WriteRegistersCommand instance
         */
        public static create(properties?: arduino_nicla_sense_env.IWriteRegistersCommand): arduino_nicla_sense_env.WriteRegistersCommand;

        /**
         * Encodes the specified WriteRegistersCommand message. Does not implicitly {@link arduino_nicla_sense_env.WriteRegistersCommand.verify|verify} messages.
         * @param message WriteRegistersCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: arduino_nicla_sense_env.IWriteRegistersCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified WriteRegistersCommand message, length delimited. Does not implicitly {@link arduino_nicla_sense_env.WriteRegistersCommand.verify|verify} messages.
         * @param message WriteRegistersCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: arduino_nicla_sense_env.IWriteRegistersCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a WriteRegistersCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns WriteRegistersCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): arduino_nicla_sense_env.WriteRegistersCommand;

        /**
         * Decodes a WriteRegistersCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns WriteRegistersCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): arduino_nicla_sense_env.WriteRegistersCommand;

        /**
         * Verifies a WriteRegistersCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a WriteRegistersCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns WriteRegistersCommand
         */
        public static fromObject(object: { [k: string]: any }): arduino_nicla_sense_env.WriteRegistersCommand;

        /**
         * Creates a plain object from a WriteRegistersCommand message. Also converts values to other types if specified.
         * @param message WriteRegistersCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: arduino_nicla_sense_env.WriteRegistersCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this WriteRegistersCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for WriteRegistersCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Command. */
    interface ICommand {

        /** Command targetDeviceId */
        targetDeviceId?: (string|null);

        /** Command writeRegisters */
        writeRegisters?: (arduino_nicla_sense_env.IWriteRegistersCommand|null);
    }

    /** Represents a Command. */
    class Command implements ICommand {

        /**
         * Constructs a new Command.
         * @param [properties] Properties to set
         */
        constructor(properties?: arduino_nicla_sense_env.ICommand);

        /** Command targetDeviceId. */
        public targetDeviceId: string;

        /** Command writeRegisters. */
        public writeRegisters?: (arduino_nicla_sense_env.IWriteRegistersCommand|null);

        /**
         * Creates a new Command instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Command instance
         */
        public static create(properties?: arduino_nicla_sense_env.ICommand): arduino_nicla_sense_env.Command;

        /**
         * Encodes the specified Command message. Does not implicitly {@link arduino_nicla_sense_env.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: arduino_nicla_sense_env.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Command message, length delimited. Does not implicitly {@link arduino_nicla_sense_env.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: arduino_nicla_sense_env.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Command message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): arduino_nicla_sense_env.Command;

        /**
         * Decodes a Command message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): arduino_nicla_sense_env.Command;

        /**
         * Verifies a Command message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Command message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Command
         */
        public static fromObject(object: { [k: string]: any }): arduino_nicla_sense_env.Command;

        /**
         * Creates a plain object from a Command message. Also converts values to other types if specified.
         * @param message Command
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: arduino_nicla_sense_env.Command, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Command to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Command
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a TxEnvelope. */
    interface ITxEnvelope {

        /** TxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** TxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** TxEnvelope appStartId */
        appStartId?: (Long|null);

        /** TxEnvelope commandId */
        commandId?: (Uint8Array|null);

        /** TxEnvelope targetDeviceId */
        targetDeviceId?: (string|null);

        /** TxEnvelope command */
        command?: (arduino_nicla_sense_env.ICommand|null);
    }

    /** Represents a TxEnvelope. */
    class TxEnvelope implements ITxEnvelope {

        /**
         * Constructs a new TxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: arduino_nicla_sense_env.ITxEnvelope);

        /** TxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** TxEnvelope localStampNs. */
        public localStampNs: Long;

        /** TxEnvelope appStartId. */
        public appStartId: Long;

        /** TxEnvelope commandId. */
        public commandId: Uint8Array;

        /** TxEnvelope targetDeviceId. */
        public targetDeviceId: string;

        /** TxEnvelope command. */
        public command?: (arduino_nicla_sense_env.ICommand|null);

        /**
         * Creates a new TxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TxEnvelope instance
         */
        public static create(properties?: arduino_nicla_sense_env.ITxEnvelope): arduino_nicla_sense_env.TxEnvelope;

        /**
         * Encodes the specified TxEnvelope message. Does not implicitly {@link arduino_nicla_sense_env.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: arduino_nicla_sense_env.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TxEnvelope message, length delimited. Does not implicitly {@link arduino_nicla_sense_env.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: arduino_nicla_sense_env.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): arduino_nicla_sense_env.TxEnvelope;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): arduino_nicla_sense_env.TxEnvelope;

        /**
         * Verifies a TxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): arduino_nicla_sense_env.TxEnvelope;

        /**
         * Creates a plain object from a TxEnvelope message. Also converts values to other types if specified.
         * @param message TxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: arduino_nicla_sense_env.TxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for TxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope signalType */
        signalType?: (arduino_nicla_sense_env.ArduinoNiclaSenseEnvSignalType|null);

        /** RxEnvelope device */
        device?: (arduino_nicla_sense_env.IArduinoNiclaSenseEnvDevice|null);

        /** RxEnvelope data */
        data?: (Uint8Array|null);

        /** RxEnvelope command */
        command?: (arduino_nicla_sense_env.ITxEnvelope|null);

        /** RxEnvelope error */
        error?: (string|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: arduino_nicla_sense_env.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope signalType. */
        public signalType: arduino_nicla_sense_env.ArduinoNiclaSenseEnvSignalType;

        /** RxEnvelope device. */
        public device?: (arduino_nicla_sense_env.IArduinoNiclaSenseEnvDevice|null);

        /** RxEnvelope data. */
        public data: Uint8Array;

        /** RxEnvelope command. */
        public command?: (arduino_nicla_sense_env.ITxEnvelope|null);

        /** RxEnvelope error. */
        public error: string;

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: arduino_nicla_sense_env.IRxEnvelope): arduino_nicla_sense_env.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link arduino_nicla_sense_env.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: arduino_nicla_sense_env.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link arduino_nicla_sense_env.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: arduino_nicla_sense_env.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): arduino_nicla_sense_env.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): arduino_nicla_sense_env.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): arduino_nicla_sense_env.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: arduino_nicla_sense_env.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace arduino_nicla_sense_me. */
export namespace arduino_nicla_sense_me {

    /** ArduinoNiclaSenseMeSignalType enum. */
    enum ArduinoNiclaSenseMeSignalType {
        ARDUINO_NICLA_SENSE_ME_SIGNAL_TYPE_UNSPECIFIED = 0,
        ARDUINO_NICLA_SENSE_ME_CONNECTED = 1,
        ARDUINO_NICLA_SENSE_ME_DISCONNECTED = 2,
        ARDUINO_NICLA_SENSE_ME_REGISTERS_SNAPSHOT = 3,
        ARDUINO_NICLA_SENSE_ME_ERROR = 8
    }

    /** Properties of an ArduinoNiclaSenseMeDeviceInfo. */
    interface IArduinoNiclaSenseMeDeviceInfo {

        /** ArduinoNiclaSenseMeDeviceInfo softwareRevision */
        softwareRevision?: (number|null);

        /** ArduinoNiclaSenseMeDeviceInfo productId */
        productId?: (number|null);

        /** ArduinoNiclaSenseMeDeviceInfo serialNumber */
        serialNumber?: (Uint8Array|null);
    }

    /** Represents an ArduinoNiclaSenseMeDeviceInfo. */
    class ArduinoNiclaSenseMeDeviceInfo implements IArduinoNiclaSenseMeDeviceInfo {

        /**
         * Constructs a new ArduinoNiclaSenseMeDeviceInfo.
         * @param [properties] Properties to set
         */
        constructor(properties?: arduino_nicla_sense_me.IArduinoNiclaSenseMeDeviceInfo);

        /** ArduinoNiclaSenseMeDeviceInfo softwareRevision. */
        public softwareRevision: number;

        /** ArduinoNiclaSenseMeDeviceInfo productId. */
        public productId: number;

        /** ArduinoNiclaSenseMeDeviceInfo serialNumber. */
        public serialNumber: Uint8Array;

        /**
         * Creates a new ArduinoNiclaSenseMeDeviceInfo instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ArduinoNiclaSenseMeDeviceInfo instance
         */
        public static create(properties?: arduino_nicla_sense_me.IArduinoNiclaSenseMeDeviceInfo): arduino_nicla_sense_me.ArduinoNiclaSenseMeDeviceInfo;

        /**
         * Encodes the specified ArduinoNiclaSenseMeDeviceInfo message. Does not implicitly {@link arduino_nicla_sense_me.ArduinoNiclaSenseMeDeviceInfo.verify|verify} messages.
         * @param message ArduinoNiclaSenseMeDeviceInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: arduino_nicla_sense_me.IArduinoNiclaSenseMeDeviceInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ArduinoNiclaSenseMeDeviceInfo message, length delimited. Does not implicitly {@link arduino_nicla_sense_me.ArduinoNiclaSenseMeDeviceInfo.verify|verify} messages.
         * @param message ArduinoNiclaSenseMeDeviceInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: arduino_nicla_sense_me.IArduinoNiclaSenseMeDeviceInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an ArduinoNiclaSenseMeDeviceInfo message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ArduinoNiclaSenseMeDeviceInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): arduino_nicla_sense_me.ArduinoNiclaSenseMeDeviceInfo;

        /**
         * Decodes an ArduinoNiclaSenseMeDeviceInfo message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ArduinoNiclaSenseMeDeviceInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): arduino_nicla_sense_me.ArduinoNiclaSenseMeDeviceInfo;

        /**
         * Verifies an ArduinoNiclaSenseMeDeviceInfo message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an ArduinoNiclaSenseMeDeviceInfo message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ArduinoNiclaSenseMeDeviceInfo
         */
        public static fromObject(object: { [k: string]: any }): arduino_nicla_sense_me.ArduinoNiclaSenseMeDeviceInfo;

        /**
         * Creates a plain object from an ArduinoNiclaSenseMeDeviceInfo message. Also converts values to other types if specified.
         * @param message ArduinoNiclaSenseMeDeviceInfo
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: arduino_nicla_sense_me.ArduinoNiclaSenseMeDeviceInfo, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ArduinoNiclaSenseMeDeviceInfo to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ArduinoNiclaSenseMeDeviceInfo
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an ArduinoNiclaSenseMeDevice. */
    interface IArduinoNiclaSenseMeDevice {

        /** ArduinoNiclaSenseMeDevice id */
        id?: (string|null);

        /** ArduinoNiclaSenseMeDevice usbPort */
        usbPort?: (string|null);

        /** ArduinoNiclaSenseMeDevice info */
        info?: (arduino_nicla_sense_me.IArduinoNiclaSenseMeDeviceInfo|null);
    }

    /** Represents an ArduinoNiclaSenseMeDevice. */
    class ArduinoNiclaSenseMeDevice implements IArduinoNiclaSenseMeDevice {

        /**
         * Constructs a new ArduinoNiclaSenseMeDevice.
         * @param [properties] Properties to set
         */
        constructor(properties?: arduino_nicla_sense_me.IArduinoNiclaSenseMeDevice);

        /** ArduinoNiclaSenseMeDevice id. */
        public id: string;

        /** ArduinoNiclaSenseMeDevice usbPort. */
        public usbPort: string;

        /** ArduinoNiclaSenseMeDevice info. */
        public info?: (arduino_nicla_sense_me.IArduinoNiclaSenseMeDeviceInfo|null);

        /**
         * Creates a new ArduinoNiclaSenseMeDevice instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ArduinoNiclaSenseMeDevice instance
         */
        public static create(properties?: arduino_nicla_sense_me.IArduinoNiclaSenseMeDevice): arduino_nicla_sense_me.ArduinoNiclaSenseMeDevice;

        /**
         * Encodes the specified ArduinoNiclaSenseMeDevice message. Does not implicitly {@link arduino_nicla_sense_me.ArduinoNiclaSenseMeDevice.verify|verify} messages.
         * @param message ArduinoNiclaSenseMeDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: arduino_nicla_sense_me.IArduinoNiclaSenseMeDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ArduinoNiclaSenseMeDevice message, length delimited. Does not implicitly {@link arduino_nicla_sense_me.ArduinoNiclaSenseMeDevice.verify|verify} messages.
         * @param message ArduinoNiclaSenseMeDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: arduino_nicla_sense_me.IArduinoNiclaSenseMeDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an ArduinoNiclaSenseMeDevice message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ArduinoNiclaSenseMeDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): arduino_nicla_sense_me.ArduinoNiclaSenseMeDevice;

        /**
         * Decodes an ArduinoNiclaSenseMeDevice message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ArduinoNiclaSenseMeDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): arduino_nicla_sense_me.ArduinoNiclaSenseMeDevice;

        /**
         * Verifies an ArduinoNiclaSenseMeDevice message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an ArduinoNiclaSenseMeDevice message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ArduinoNiclaSenseMeDevice
         */
        public static fromObject(object: { [k: string]: any }): arduino_nicla_sense_me.ArduinoNiclaSenseMeDevice;

        /**
         * Creates a plain object from an ArduinoNiclaSenseMeDevice message. Also converts values to other types if specified.
         * @param message ArduinoNiclaSenseMeDevice
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: arduino_nicla_sense_me.ArduinoNiclaSenseMeDevice, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ArduinoNiclaSenseMeDevice to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ArduinoNiclaSenseMeDevice
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope signalType */
        signalType?: (arduino_nicla_sense_me.ArduinoNiclaSenseMeSignalType|null);

        /** RxEnvelope device */
        device?: (arduino_nicla_sense_me.IArduinoNiclaSenseMeDevice|null);

        /** RxEnvelope data */
        data?: (Uint8Array|null);

        /** RxEnvelope error */
        error?: (string|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: arduino_nicla_sense_me.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope signalType. */
        public signalType: arduino_nicla_sense_me.ArduinoNiclaSenseMeSignalType;

        /** RxEnvelope device. */
        public device?: (arduino_nicla_sense_me.IArduinoNiclaSenseMeDevice|null);

        /** RxEnvelope data. */
        public data: Uint8Array;

        /** RxEnvelope error. */
        public error: string;

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: arduino_nicla_sense_me.IRxEnvelope): arduino_nicla_sense_me.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link arduino_nicla_sense_me.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: arduino_nicla_sense_me.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link arduino_nicla_sense_me.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: arduino_nicla_sense_me.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): arduino_nicla_sense_me.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): arduino_nicla_sense_me.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): arduino_nicla_sense_me.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: arduino_nicla_sense_me.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace ina226. */
export namespace ina226 {

    /** Ina226SignalType enum. */
    enum Ina226SignalType {
        INA226_SIGNAL_TYPE_UNSPECIFIED = 0,
        INA226_CONNECTED = 1,
        INA226_DISCONNECTED = 2,
        INA226_REGISTERS_SNAPSHOT = 3,
        INA226_ERROR = 4
    }

    /** Properties of an Ina226DeviceInfo. */
    interface IIna226DeviceInfo {

        /** Ina226DeviceInfo manufacturerId */
        manufacturerId?: (number|null);

        /** Ina226DeviceInfo dieId */
        dieId?: (number|null);

        /** Ina226DeviceInfo revisionId */
        revisionId?: (number|null);

        /** Ina226DeviceInfo shuntResistanceOhms */
        shuntResistanceOhms?: (number|null);
    }

    /** Represents an Ina226DeviceInfo. */
    class Ina226DeviceInfo implements IIna226DeviceInfo {

        /**
         * Constructs a new Ina226DeviceInfo.
         * @param [properties] Properties to set
         */
        constructor(properties?: ina226.IIna226DeviceInfo);

        /** Ina226DeviceInfo manufacturerId. */
        public manufacturerId: number;

        /** Ina226DeviceInfo dieId. */
        public dieId: number;

        /** Ina226DeviceInfo revisionId. */
        public revisionId: number;

        /** Ina226DeviceInfo shuntResistanceOhms. */
        public shuntResistanceOhms: number;

        /**
         * Creates a new Ina226DeviceInfo instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Ina226DeviceInfo instance
         */
        public static create(properties?: ina226.IIna226DeviceInfo): ina226.Ina226DeviceInfo;

        /**
         * Encodes the specified Ina226DeviceInfo message. Does not implicitly {@link ina226.Ina226DeviceInfo.verify|verify} messages.
         * @param message Ina226DeviceInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: ina226.IIna226DeviceInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Ina226DeviceInfo message, length delimited. Does not implicitly {@link ina226.Ina226DeviceInfo.verify|verify} messages.
         * @param message Ina226DeviceInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: ina226.IIna226DeviceInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an Ina226DeviceInfo message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Ina226DeviceInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): ina226.Ina226DeviceInfo;

        /**
         * Decodes an Ina226DeviceInfo message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Ina226DeviceInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): ina226.Ina226DeviceInfo;

        /**
         * Verifies an Ina226DeviceInfo message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an Ina226DeviceInfo message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Ina226DeviceInfo
         */
        public static fromObject(object: { [k: string]: any }): ina226.Ina226DeviceInfo;

        /**
         * Creates a plain object from an Ina226DeviceInfo message. Also converts values to other types if specified.
         * @param message Ina226DeviceInfo
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: ina226.Ina226DeviceInfo, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Ina226DeviceInfo to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Ina226DeviceInfo
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an Ina226Device. */
    interface IIna226Device {

        /** Ina226Device id */
        id?: (string|null);

        /** Ina226Device i2cBus */
        i2cBus?: (number|null);

        /** Ina226Device i2cAddress */
        i2cAddress?: (number|null);

        /** Ina226Device info */
        info?: (ina226.IIna226DeviceInfo|null);
    }

    /** Represents an Ina226Device. */
    class Ina226Device implements IIna226Device {

        /**
         * Constructs a new Ina226Device.
         * @param [properties] Properties to set
         */
        constructor(properties?: ina226.IIna226Device);

        /** Ina226Device id. */
        public id: string;

        /** Ina226Device i2cBus. */
        public i2cBus: number;

        /** Ina226Device i2cAddress. */
        public i2cAddress: number;

        /** Ina226Device info. */
        public info?: (ina226.IIna226DeviceInfo|null);

        /**
         * Creates a new Ina226Device instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Ina226Device instance
         */
        public static create(properties?: ina226.IIna226Device): ina226.Ina226Device;

        /**
         * Encodes the specified Ina226Device message. Does not implicitly {@link ina226.Ina226Device.verify|verify} messages.
         * @param message Ina226Device message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: ina226.IIna226Device, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Ina226Device message, length delimited. Does not implicitly {@link ina226.Ina226Device.verify|verify} messages.
         * @param message Ina226Device message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: ina226.IIna226Device, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an Ina226Device message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Ina226Device
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): ina226.Ina226Device;

        /**
         * Decodes an Ina226Device message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Ina226Device
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): ina226.Ina226Device;

        /**
         * Verifies an Ina226Device message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an Ina226Device message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Ina226Device
         */
        public static fromObject(object: { [k: string]: any }): ina226.Ina226Device;

        /**
         * Creates a plain object from an Ina226Device message. Also converts values to other types if specified.
         * @param message Ina226Device
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: ina226.Ina226Device, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Ina226Device to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Ina226Device
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope signalType */
        signalType?: (ina226.Ina226SignalType|null);

        /** RxEnvelope device */
        device?: (ina226.IIna226Device|null);

        /** RxEnvelope data */
        data?: (Uint8Array|null);

        /** RxEnvelope error */
        error?: (string|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: ina226.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope signalType. */
        public signalType: ina226.Ina226SignalType;

        /** RxEnvelope device. */
        public device?: (ina226.IIna226Device|null);

        /** RxEnvelope data. */
        public data: Uint8Array;

        /** RxEnvelope error. */
        public error: string;

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: ina226.IRxEnvelope): ina226.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link ina226.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: ina226.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link ina226.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: ina226.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): ina226.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): ina226.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): ina226.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: ina226.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace airgradient_open_air_o_1pst. */
export namespace airgradient_open_air_o_1pst {

    /** AirGradientSignalType enum. */
    enum AirGradientSignalType {
        AIRGRADIENT_SIGNAL_TYPE_UNSPECIFIED = 0,
        AIRGRADIENT_CONNECTED = 1,
        AIRGRADIENT_DISCONNECTED = 2,
        AIRGRADIENT_MEASUREMENT = 3,
        AIRGRADIENT_ERROR = 4
    }

    /** Properties of an AirGradientDevice. */
    interface IAirGradientDevice {

        /** AirGradientDevice portName */
        portName?: (string|null);

        /** AirGradientDevice vid */
        vid?: (number|null);

        /** AirGradientDevice pid */
        pid?: (number|null);

        /** AirGradientDevice serialNumber */
        serialNumber?: (string|null);

        /** AirGradientDevice manufacturer */
        manufacturer?: (string|null);

        /** AirGradientDevice product */
        product?: (string|null);

        /** AirGradientDevice portBaudRate */
        portBaudRate?: (number|null);

        /** AirGradientDevice deviceId */
        deviceId?: (string|null);
    }

    /** Represents an AirGradientDevice. */
    class AirGradientDevice implements IAirGradientDevice {

        /**
         * Constructs a new AirGradientDevice.
         * @param [properties] Properties to set
         */
        constructor(properties?: airgradient_open_air_o_1pst.IAirGradientDevice);

        /** AirGradientDevice portName. */
        public portName: string;

        /** AirGradientDevice vid. */
        public vid: number;

        /** AirGradientDevice pid. */
        public pid: number;

        /** AirGradientDevice serialNumber. */
        public serialNumber: string;

        /** AirGradientDevice manufacturer. */
        public manufacturer: string;

        /** AirGradientDevice product. */
        public product: string;

        /** AirGradientDevice portBaudRate. */
        public portBaudRate: number;

        /** AirGradientDevice deviceId. */
        public deviceId: string;

        /**
         * Creates a new AirGradientDevice instance using the specified properties.
         * @param [properties] Properties to set
         * @returns AirGradientDevice instance
         */
        public static create(properties?: airgradient_open_air_o_1pst.IAirGradientDevice): airgradient_open_air_o_1pst.AirGradientDevice;

        /**
         * Encodes the specified AirGradientDevice message. Does not implicitly {@link airgradient_open_air_o_1pst.AirGradientDevice.verify|verify} messages.
         * @param message AirGradientDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: airgradient_open_air_o_1pst.IAirGradientDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified AirGradientDevice message, length delimited. Does not implicitly {@link airgradient_open_air_o_1pst.AirGradientDevice.verify|verify} messages.
         * @param message AirGradientDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: airgradient_open_air_o_1pst.IAirGradientDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an AirGradientDevice message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns AirGradientDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): airgradient_open_air_o_1pst.AirGradientDevice;

        /**
         * Decodes an AirGradientDevice message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns AirGradientDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): airgradient_open_air_o_1pst.AirGradientDevice;

        /**
         * Verifies an AirGradientDevice message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an AirGradientDevice message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns AirGradientDevice
         */
        public static fromObject(object: { [k: string]: any }): airgradient_open_air_o_1pst.AirGradientDevice;

        /**
         * Creates a plain object from an AirGradientDevice message. Also converts values to other types if specified.
         * @param message AirGradientDevice
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: airgradient_open_air_o_1pst.AirGradientDevice, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this AirGradientDevice to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for AirGradientDevice
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope signalType */
        signalType?: (airgradient_open_air_o_1pst.AirGradientSignalType|null);

        /** RxEnvelope device */
        device?: (airgradient_open_air_o_1pst.IAirGradientDevice|null);

        /** RxEnvelope data */
        data?: (Uint8Array|null);

        /** RxEnvelope error */
        error?: (string|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: airgradient_open_air_o_1pst.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope signalType. */
        public signalType: airgradient_open_air_o_1pst.AirGradientSignalType;

        /** RxEnvelope device. */
        public device?: (airgradient_open_air_o_1pst.IAirGradientDevice|null);

        /** RxEnvelope data. */
        public data: Uint8Array;

        /** RxEnvelope error. */
        public error: string;

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: airgradient_open_air_o_1pst.IRxEnvelope): airgradient_open_air_o_1pst.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link airgradient_open_air_o_1pst.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: airgradient_open_air_o_1pst.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link airgradient_open_air_o_1pst.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: airgradient_open_air_o_1pst.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): airgradient_open_air_o_1pst.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): airgradient_open_air_o_1pst.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): airgradient_open_air_o_1pst.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: airgradient_open_air_o_1pst.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace victron_smartsolar_mppt. */
export namespace victron_smartsolar_mppt {

    /** VictronSignalType enum. */
    enum VictronSignalType {
        VICTRON_SIGNAL_TYPE_UNSPECIFIED = 0,
        VICTRON_CONNECTED = 1,
        VICTRON_DISCONNECTED = 2,
        VICTRON_TEXT_BLOCK = 3,
        VICTRON_HEX_FRAME = 4,
        VICTRON_ERROR = 5
    }

    /** Properties of a VictronDevice. */
    interface IVictronDevice {

        /** VictronDevice portName */
        portName?: (string|null);

        /** VictronDevice vid */
        vid?: (number|null);

        /** VictronDevice pid */
        pid?: (number|null);

        /** VictronDevice serialNumber */
        serialNumber?: (string|null);

        /** VictronDevice manufacturer */
        manufacturer?: (string|null);

        /** VictronDevice product */
        product?: (string|null);

        /** VictronDevice portBaudRate */
        portBaudRate?: (number|null);

        /** VictronDevice productId */
        productId?: (number|null);

        /** VictronDevice modelName */
        modelName?: (string|null);

        /** VictronDevice firmwareVersion */
        firmwareVersion?: (string|null);

        /** VictronDevice deviceSerial */
        deviceSerial?: (string|null);
    }

    /** Represents a VictronDevice. */
    class VictronDevice implements IVictronDevice {

        /**
         * Constructs a new VictronDevice.
         * @param [properties] Properties to set
         */
        constructor(properties?: victron_smartsolar_mppt.IVictronDevice);

        /** VictronDevice portName. */
        public portName: string;

        /** VictronDevice vid. */
        public vid: number;

        /** VictronDevice pid. */
        public pid: number;

        /** VictronDevice serialNumber. */
        public serialNumber: string;

        /** VictronDevice manufacturer. */
        public manufacturer: string;

        /** VictronDevice product. */
        public product: string;

        /** VictronDevice portBaudRate. */
        public portBaudRate: number;

        /** VictronDevice productId. */
        public productId: number;

        /** VictronDevice modelName. */
        public modelName: string;

        /** VictronDevice firmwareVersion. */
        public firmwareVersion: string;

        /** VictronDevice deviceSerial. */
        public deviceSerial: string;

        /**
         * Creates a new VictronDevice instance using the specified properties.
         * @param [properties] Properties to set
         * @returns VictronDevice instance
         */
        public static create(properties?: victron_smartsolar_mppt.IVictronDevice): victron_smartsolar_mppt.VictronDevice;

        /**
         * Encodes the specified VictronDevice message. Does not implicitly {@link victron_smartsolar_mppt.VictronDevice.verify|verify} messages.
         * @param message VictronDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: victron_smartsolar_mppt.IVictronDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified VictronDevice message, length delimited. Does not implicitly {@link victron_smartsolar_mppt.VictronDevice.verify|verify} messages.
         * @param message VictronDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: victron_smartsolar_mppt.IVictronDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a VictronDevice message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns VictronDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): victron_smartsolar_mppt.VictronDevice;

        /**
         * Decodes a VictronDevice message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns VictronDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): victron_smartsolar_mppt.VictronDevice;

        /**
         * Verifies a VictronDevice message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a VictronDevice message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns VictronDevice
         */
        public static fromObject(object: { [k: string]: any }): victron_smartsolar_mppt.VictronDevice;

        /**
         * Creates a plain object from a VictronDevice message. Also converts values to other types if specified.
         * @param message VictronDevice
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: victron_smartsolar_mppt.VictronDevice, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this VictronDevice to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for VictronDevice
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope signalType */
        signalType?: (victron_smartsolar_mppt.VictronSignalType|null);

        /** RxEnvelope device */
        device?: (victron_smartsolar_mppt.IVictronDevice|null);

        /** RxEnvelope data */
        data?: (Uint8Array|null);

        /** RxEnvelope hexFrame */
        hexFrame?: (Uint8Array|null);

        /** RxEnvelope hexFrames */
        hexFrames?: (Uint8Array[]|null);

        /** RxEnvelope error */
        error?: (string|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: victron_smartsolar_mppt.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope signalType. */
        public signalType: victron_smartsolar_mppt.VictronSignalType;

        /** RxEnvelope device. */
        public device?: (victron_smartsolar_mppt.IVictronDevice|null);

        /** RxEnvelope data. */
        public data: Uint8Array;

        /** RxEnvelope hexFrame. */
        public hexFrame: Uint8Array;

        /** RxEnvelope hexFrames. */
        public hexFrames: Uint8Array[];

        /** RxEnvelope error. */
        public error: string;

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: victron_smartsolar_mppt.IRxEnvelope): victron_smartsolar_mppt.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link victron_smartsolar_mppt.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: victron_smartsolar_mppt.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link victron_smartsolar_mppt.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: victron_smartsolar_mppt.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): victron_smartsolar_mppt.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): victron_smartsolar_mppt.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): victron_smartsolar_mppt.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: victron_smartsolar_mppt.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace pwm_output. */
export namespace pwm_output {

    /** PwmOutputSignalType enum. */
    enum PwmOutputSignalType {
        PWM_OUTPUT_SIGNAL_TYPE_UNSPECIFIED = 0,
        PWM_OUTPUT_CONFIGURED = 1,
        PWM_OUTPUT_COMMAND = 2,
        PWM_OUTPUT_COMMAND_SUCCESS = 3,
        PWM_OUTPUT_COMMAND_REJECTED = 4,
        PWM_OUTPUT_COMMAND_FAILED = 5,
        PWM_OUTPUT_ERROR = 6
    }

    /** Properties of a PwmOutputDevice. */
    interface IPwmOutputDevice {

        /** PwmOutputDevice id */
        id?: (string|null);
    }

    /** Represents a PwmOutputDevice. */
    class PwmOutputDevice implements IPwmOutputDevice {

        /**
         * Constructs a new PwmOutputDevice.
         * @param [properties] Properties to set
         */
        constructor(properties?: pwm_output.IPwmOutputDevice);

        /** PwmOutputDevice id. */
        public id: string;

        /**
         * Creates a new PwmOutputDevice instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PwmOutputDevice instance
         */
        public static create(properties?: pwm_output.IPwmOutputDevice): pwm_output.PwmOutputDevice;

        /**
         * Encodes the specified PwmOutputDevice message. Does not implicitly {@link pwm_output.PwmOutputDevice.verify|verify} messages.
         * @param message PwmOutputDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: pwm_output.IPwmOutputDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PwmOutputDevice message, length delimited. Does not implicitly {@link pwm_output.PwmOutputDevice.verify|verify} messages.
         * @param message PwmOutputDevice message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: pwm_output.IPwmOutputDevice, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PwmOutputDevice message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns PwmOutputDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): pwm_output.PwmOutputDevice;

        /**
         * Decodes a PwmOutputDevice message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns PwmOutputDevice
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): pwm_output.PwmOutputDevice;

        /**
         * Verifies a PwmOutputDevice message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PwmOutputDevice message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PwmOutputDevice
         */
        public static fromObject(object: { [k: string]: any }): pwm_output.PwmOutputDevice;

        /**
         * Creates a plain object from a PwmOutputDevice message. Also converts values to other types if specified.
         * @param message PwmOutputDevice
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: pwm_output.PwmOutputDevice, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PwmOutputDevice to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for PwmOutputDevice
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an OutputState. */
    interface IOutputState {

        /** OutputState id */
        id?: (string|null);

        /** OutputState enabled */
        enabled?: (boolean|null);

        /** OutputState wave */
        wave?: (pwm_output.IWaveCommand|null);
    }

    /** Represents an OutputState. */
    class OutputState implements IOutputState {

        /**
         * Constructs a new OutputState.
         * @param [properties] Properties to set
         */
        constructor(properties?: pwm_output.IOutputState);

        /** OutputState id. */
        public id: string;

        /** OutputState enabled. */
        public enabled: boolean;

        /** OutputState wave. */
        public wave?: (pwm_output.IWaveCommand|null);

        /**
         * Creates a new OutputState instance using the specified properties.
         * @param [properties] Properties to set
         * @returns OutputState instance
         */
        public static create(properties?: pwm_output.IOutputState): pwm_output.OutputState;

        /**
         * Encodes the specified OutputState message. Does not implicitly {@link pwm_output.OutputState.verify|verify} messages.
         * @param message OutputState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: pwm_output.IOutputState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified OutputState message, length delimited. Does not implicitly {@link pwm_output.OutputState.verify|verify} messages.
         * @param message OutputState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: pwm_output.IOutputState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an OutputState message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns OutputState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): pwm_output.OutputState;

        /**
         * Decodes an OutputState message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns OutputState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): pwm_output.OutputState;

        /**
         * Verifies an OutputState message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an OutputState message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns OutputState
         */
        public static fromObject(object: { [k: string]: any }): pwm_output.OutputState;

        /**
         * Creates a plain object from an OutputState message. Also converts values to other types if specified.
         * @param message OutputState
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: pwm_output.OutputState, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this OutputState to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for OutputState
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** WaveLevel enum. */
    enum WaveLevel {
        WAVE_LEVEL_UNSPECIFIED = 0,
        WAVE_LEVEL_LOW = 1,
        WAVE_LEVEL_HIGH = 2
    }

    /** Properties of a WaveSegment. */
    interface IWaveSegment {

        /** WaveSegment level */
        level?: (pwm_output.WaveLevel|null);

        /** WaveSegment durationUs */
        durationUs?: (number|null);
    }

    /** Represents a WaveSegment. */
    class WaveSegment implements IWaveSegment {

        /**
         * Constructs a new WaveSegment.
         * @param [properties] Properties to set
         */
        constructor(properties?: pwm_output.IWaveSegment);

        /** WaveSegment level. */
        public level: pwm_output.WaveLevel;

        /** WaveSegment durationUs. */
        public durationUs: number;

        /**
         * Creates a new WaveSegment instance using the specified properties.
         * @param [properties] Properties to set
         * @returns WaveSegment instance
         */
        public static create(properties?: pwm_output.IWaveSegment): pwm_output.WaveSegment;

        /**
         * Encodes the specified WaveSegment message. Does not implicitly {@link pwm_output.WaveSegment.verify|verify} messages.
         * @param message WaveSegment message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: pwm_output.IWaveSegment, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified WaveSegment message, length delimited. Does not implicitly {@link pwm_output.WaveSegment.verify|verify} messages.
         * @param message WaveSegment message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: pwm_output.IWaveSegment, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a WaveSegment message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns WaveSegment
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): pwm_output.WaveSegment;

        /**
         * Decodes a WaveSegment message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns WaveSegment
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): pwm_output.WaveSegment;

        /**
         * Verifies a WaveSegment message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a WaveSegment message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns WaveSegment
         */
        public static fromObject(object: { [k: string]: any }): pwm_output.WaveSegment;

        /**
         * Creates a plain object from a WaveSegment message. Also converts values to other types if specified.
         * @param message WaveSegment
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: pwm_output.WaveSegment, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this WaveSegment to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for WaveSegment
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** WaveRepeatMode enum. */
    enum WaveRepeatMode {
        WAVE_REPEAT_MODE_FINITE = 0,
        WAVE_REPEAT_MODE_FOREVER = 1
    }

    /** Properties of a WaveCommand. */
    interface IWaveCommand {

        /** WaveCommand channel */
        channel?: (number|null);

        /** WaveCommand segments */
        segments?: (pwm_output.IWaveSegment[]|null);

        /** WaveCommand repeat */
        repeat?: (number|null);

        /** WaveCommand repeatMode */
        repeatMode?: (pwm_output.WaveRepeatMode|null);
    }

    /** Represents a WaveCommand. */
    class WaveCommand implements IWaveCommand {

        /**
         * Constructs a new WaveCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: pwm_output.IWaveCommand);

        /** WaveCommand channel. */
        public channel: number;

        /** WaveCommand segments. */
        public segments: pwm_output.IWaveSegment[];

        /** WaveCommand repeat. */
        public repeat: number;

        /** WaveCommand repeatMode. */
        public repeatMode: pwm_output.WaveRepeatMode;

        /**
         * Creates a new WaveCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns WaveCommand instance
         */
        public static create(properties?: pwm_output.IWaveCommand): pwm_output.WaveCommand;

        /**
         * Encodes the specified WaveCommand message. Does not implicitly {@link pwm_output.WaveCommand.verify|verify} messages.
         * @param message WaveCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: pwm_output.IWaveCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified WaveCommand message, length delimited. Does not implicitly {@link pwm_output.WaveCommand.verify|verify} messages.
         * @param message WaveCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: pwm_output.IWaveCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a WaveCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns WaveCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): pwm_output.WaveCommand;

        /**
         * Decodes a WaveCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns WaveCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): pwm_output.WaveCommand;

        /**
         * Verifies a WaveCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a WaveCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns WaveCommand
         */
        public static fromObject(object: { [k: string]: any }): pwm_output.WaveCommand;

        /**
         * Creates a plain object from a WaveCommand message. Also converts values to other types if specified.
         * @param message WaveCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: pwm_output.WaveCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this WaveCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for WaveCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a DisableCommand. */
    interface IDisableCommand {

        /** DisableCommand channel */
        channel?: (number|null);
    }

    /** Represents a DisableCommand. */
    class DisableCommand implements IDisableCommand {

        /**
         * Constructs a new DisableCommand.
         * @param [properties] Properties to set
         */
        constructor(properties?: pwm_output.IDisableCommand);

        /** DisableCommand channel. */
        public channel: number;

        /**
         * Creates a new DisableCommand instance using the specified properties.
         * @param [properties] Properties to set
         * @returns DisableCommand instance
         */
        public static create(properties?: pwm_output.IDisableCommand): pwm_output.DisableCommand;

        /**
         * Encodes the specified DisableCommand message. Does not implicitly {@link pwm_output.DisableCommand.verify|verify} messages.
         * @param message DisableCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: pwm_output.IDisableCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified DisableCommand message, length delimited. Does not implicitly {@link pwm_output.DisableCommand.verify|verify} messages.
         * @param message DisableCommand message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: pwm_output.IDisableCommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a DisableCommand message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns DisableCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): pwm_output.DisableCommand;

        /**
         * Decodes a DisableCommand message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns DisableCommand
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): pwm_output.DisableCommand;

        /**
         * Verifies a DisableCommand message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a DisableCommand message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns DisableCommand
         */
        public static fromObject(object: { [k: string]: any }): pwm_output.DisableCommand;

        /**
         * Creates a plain object from a DisableCommand message. Also converts values to other types if specified.
         * @param message DisableCommand
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: pwm_output.DisableCommand, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this DisableCommand to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for DisableCommand
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Command. */
    interface ICommand {

        /** Command targetOutputId */
        targetOutputId?: (string|null);

        /** Command wave */
        wave?: (pwm_output.IWaveCommand|null);

        /** Command disable */
        disable?: (pwm_output.IDisableCommand|null);
    }

    /** Represents a Command. */
    class Command implements ICommand {

        /**
         * Constructs a new Command.
         * @param [properties] Properties to set
         */
        constructor(properties?: pwm_output.ICommand);

        /** Command targetOutputId. */
        public targetOutputId: string;

        /** Command wave. */
        public wave?: (pwm_output.IWaveCommand|null);

        /** Command disable. */
        public disable?: (pwm_output.IDisableCommand|null);

        /**
         * Creates a new Command instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Command instance
         */
        public static create(properties?: pwm_output.ICommand): pwm_output.Command;

        /**
         * Encodes the specified Command message. Does not implicitly {@link pwm_output.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: pwm_output.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Command message, length delimited. Does not implicitly {@link pwm_output.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: pwm_output.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Command message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): pwm_output.Command;

        /**
         * Decodes a Command message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): pwm_output.Command;

        /**
         * Verifies a Command message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Command message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Command
         */
        public static fromObject(object: { [k: string]: any }): pwm_output.Command;

        /**
         * Creates a plain object from a Command message. Also converts values to other types if specified.
         * @param message Command
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: pwm_output.Command, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Command to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Command
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a TxEnvelope. */
    interface ITxEnvelope {

        /** TxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** TxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** TxEnvelope appStartId */
        appStartId?: (Long|null);

        /** TxEnvelope commandId */
        commandId?: (Uint8Array|null);

        /** TxEnvelope targetOutputId */
        targetOutputId?: (string|null);

        /** TxEnvelope command */
        command?: (pwm_output.ICommand|null);
    }

    /** Represents a TxEnvelope. */
    class TxEnvelope implements ITxEnvelope {

        /**
         * Constructs a new TxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: pwm_output.ITxEnvelope);

        /** TxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** TxEnvelope localStampNs. */
        public localStampNs: Long;

        /** TxEnvelope appStartId. */
        public appStartId: Long;

        /** TxEnvelope commandId. */
        public commandId: Uint8Array;

        /** TxEnvelope targetOutputId. */
        public targetOutputId: string;

        /** TxEnvelope command. */
        public command?: (pwm_output.ICommand|null);

        /**
         * Creates a new TxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TxEnvelope instance
         */
        public static create(properties?: pwm_output.ITxEnvelope): pwm_output.TxEnvelope;

        /**
         * Encodes the specified TxEnvelope message. Does not implicitly {@link pwm_output.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: pwm_output.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TxEnvelope message, length delimited. Does not implicitly {@link pwm_output.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: pwm_output.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): pwm_output.TxEnvelope;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): pwm_output.TxEnvelope;

        /**
         * Verifies a TxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): pwm_output.TxEnvelope;

        /**
         * Creates a plain object from a TxEnvelope message. Also converts values to other types if specified.
         * @param message TxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: pwm_output.TxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for TxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope signalType */
        signalType?: (pwm_output.PwmOutputSignalType|null);

        /** RxEnvelope device */
        device?: (pwm_output.IPwmOutputDevice|null);

        /** RxEnvelope state */
        state?: (pwm_output.IOutputState|null);

        /** RxEnvelope command */
        command?: (pwm_output.ITxEnvelope|null);

        /** RxEnvelope error */
        error?: (string|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: pwm_output.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope signalType. */
        public signalType: pwm_output.PwmOutputSignalType;

        /** RxEnvelope device. */
        public device?: (pwm_output.IPwmOutputDevice|null);

        /** RxEnvelope state. */
        public state?: (pwm_output.IOutputState|null);

        /** RxEnvelope command. */
        public command?: (pwm_output.ITxEnvelope|null);

        /** RxEnvelope error. */
        public error: string;

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: pwm_output.IRxEnvelope): pwm_output.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link pwm_output.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: pwm_output.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link pwm_output.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: pwm_output.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): pwm_output.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): pwm_output.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): pwm_output.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: pwm_output.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace wifi_lamp. */
export namespace wifi_lamp {

    /** WifiLampSignalType enum. */
    enum WifiLampSignalType {
        WIFI_LAMP_SIGNAL_TYPE_UNSPECIFIED = 0,
        WIFI_LAMP_STATE = 1,
        WIFI_LAMP_COMMAND = 2,
        WIFI_LAMP_COMMAND_SUCCESS = 3,
        WIFI_LAMP_COMMAND_REJECTED = 4,
        WIFI_LAMP_COMMAND_FAILED = 5,
        WIFI_LAMP_UNREACHABLE = 6
    }

    /** Properties of a Joint. */
    interface IJoint {

        /** Joint name */
        name?: (string|null);

        /** Joint id */
        id?: (number|null);

        /** Joint ok */
        ok?: (boolean|null);

        /** Joint target */
        target?: (number|null);

        /** Joint deg */
        deg?: (number|null);

        /** Joint ticks */
        ticks?: (number|null);

        /** Joint load */
        load?: (number|null);

        /** Joint temp */
        temp?: (number|null);

        /** Joint volts */
        volts?: (number|null);

        /** Joint ma */
        ma?: (number|null);

        /** Joint min */
        min?: (number|null);

        /** Joint max */
        max?: (number|null);
    }

    /** Represents a Joint. */
    class Joint implements IJoint {

        /**
         * Constructs a new Joint.
         * @param [properties] Properties to set
         */
        constructor(properties?: wifi_lamp.IJoint);

        /** Joint name. */
        public name: string;

        /** Joint id. */
        public id: number;

        /** Joint ok. */
        public ok: boolean;

        /** Joint target. */
        public target: number;

        /** Joint deg. */
        public deg: number;

        /** Joint ticks. */
        public ticks: number;

        /** Joint load. */
        public load: number;

        /** Joint temp. */
        public temp: number;

        /** Joint volts. */
        public volts: number;

        /** Joint ma. */
        public ma: number;

        /** Joint min. */
        public min: number;

        /** Joint max. */
        public max: number;

        /**
         * Creates a new Joint instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Joint instance
         */
        public static create(properties?: wifi_lamp.IJoint): wifi_lamp.Joint;

        /**
         * Encodes the specified Joint message. Does not implicitly {@link wifi_lamp.Joint.verify|verify} messages.
         * @param message Joint message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: wifi_lamp.IJoint, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Joint message, length delimited. Does not implicitly {@link wifi_lamp.Joint.verify|verify} messages.
         * @param message Joint message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: wifi_lamp.IJoint, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Joint message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Joint
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): wifi_lamp.Joint;

        /**
         * Decodes a Joint message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Joint
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): wifi_lamp.Joint;

        /**
         * Verifies a Joint message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Joint message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Joint
         */
        public static fromObject(object: { [k: string]: any }): wifi_lamp.Joint;

        /**
         * Creates a plain object from a Joint message. Also converts values to other types if specified.
         * @param message Joint
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: wifi_lamp.Joint, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Joint to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Joint
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Light. */
    interface ILight {

        /** Light ok */
        ok?: (boolean|null);

        /** Light mode */
        mode?: (string|null);

        /** Light color */
        color?: (string|null);

        /** Light color2 */
        color2?: (string|null);

        /** Light bri */
        bri?: (number|null);

        /** Light spd */
        spd?: (number|null);

        /** Light ct */
        ct?: (number|null);

        /** Light pixels */
        pixels?: (Uint8Array|null);

        /** Light modes */
        modes?: (string[]|null);

        /** Light idleSet */
        idleSet?: (string|null);

        /** Light idleNow */
        idleNow?: (string|null);
    }

    /** Represents a Light. */
    class Light implements ILight {

        /**
         * Constructs a new Light.
         * @param [properties] Properties to set
         */
        constructor(properties?: wifi_lamp.ILight);

        /** Light ok. */
        public ok: boolean;

        /** Light mode. */
        public mode: string;

        /** Light color. */
        public color: string;

        /** Light color2. */
        public color2: string;

        /** Light bri. */
        public bri: number;

        /** Light spd. */
        public spd: number;

        /** Light ct. */
        public ct: number;

        /** Light pixels. */
        public pixels: Uint8Array;

        /** Light modes. */
        public modes: string[];

        /** Light idleSet. */
        public idleSet: string;

        /** Light idleNow. */
        public idleNow: string;

        /**
         * Creates a new Light instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Light instance
         */
        public static create(properties?: wifi_lamp.ILight): wifi_lamp.Light;

        /**
         * Encodes the specified Light message. Does not implicitly {@link wifi_lamp.Light.verify|verify} messages.
         * @param message Light message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: wifi_lamp.ILight, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Light message, length delimited. Does not implicitly {@link wifi_lamp.Light.verify|verify} messages.
         * @param message Light message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: wifi_lamp.ILight, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Light message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Light
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): wifi_lamp.Light;

        /**
         * Decodes a Light message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Light
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): wifi_lamp.Light;

        /**
         * Verifies a Light message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Light message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Light
         */
        public static fromObject(object: { [k: string]: any }): wifi_lamp.Light;

        /**
         * Creates a plain object from a Light message. Also converts values to other types if specified.
         * @param message Light
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: wifi_lamp.Light, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Light to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Light
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a SafePose. */
    interface ISafePose {

        /** SafePose name */
        name?: (string|null);

        /** SafePose q */
        q?: (number[]|null);
    }

    /** Represents a SafePose. */
    class SafePose implements ISafePose {

        /**
         * Constructs a new SafePose.
         * @param [properties] Properties to set
         */
        constructor(properties?: wifi_lamp.ISafePose);

        /** SafePose name. */
        public name: string;

        /** SafePose q. */
        public q: number[];

        /**
         * Creates a new SafePose instance using the specified properties.
         * @param [properties] Properties to set
         * @returns SafePose instance
         */
        public static create(properties?: wifi_lamp.ISafePose): wifi_lamp.SafePose;

        /**
         * Encodes the specified SafePose message. Does not implicitly {@link wifi_lamp.SafePose.verify|verify} messages.
         * @param message SafePose message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: wifi_lamp.ISafePose, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified SafePose message, length delimited. Does not implicitly {@link wifi_lamp.SafePose.verify|verify} messages.
         * @param message SafePose message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: wifi_lamp.ISafePose, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a SafePose message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns SafePose
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): wifi_lamp.SafePose;

        /**
         * Decodes a SafePose message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns SafePose
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): wifi_lamp.SafePose;

        /**
         * Verifies a SafePose message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a SafePose message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns SafePose
         */
        public static fromObject(object: { [k: string]: any }): wifi_lamp.SafePose;

        /**
         * Creates a plain object from a SafePose message. Also converts values to other types if specified.
         * @param message SafePose
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: wifi_lamp.SafePose, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this SafePose to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for SafePose
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a LampState. */
    interface ILampState {

        /** LampState torque */
        torque?: (boolean|null);

        /** LampState speed */
        speed?: (number|null);

        /** LampState acc */
        acc?: (number|null);

        /** LampState action */
        action?: (string|null);

        /** LampState inSafePose */
        inSafePose?: (boolean|null);

        /** LampState floorBlocked */
        floorBlocked?: (boolean|null);

        /** LampState joints */
        joints?: (wifi_lamp.IJoint[]|null);

        /** LampState light */
        light?: (wifi_lamp.ILight|null);

        /** LampState actions */
        actions?: (string[]|null);

        /** LampState safePoses */
        safePoses?: (wifi_lamp.ISafePose[]|null);

        /** LampState uptimeS */
        uptimeS?: (number|null);

        /** LampState heapFree */
        heapFree?: (number|null);

        /** LampState chipTemp */
        chipTemp?: (number|null);

        /** LampState wifiSsid */
        wifiSsid?: (string|null);

        /** LampState wifiRssi */
        wifiRssi?: (number|null);

        /** LampState appVersion */
        appVersion?: (string|null);

        /** LampState appSlot */
        appSlot?: (string|null);

        /** LampState bootReason */
        bootReason?: (string|null);

        /** LampState camPresent */
        camPresent?: (boolean|null);

        /** LampState searchOn */
        searchOn?: (boolean|null);

        /** LampState searchState */
        searchState?: (string|null);
    }

    /** Represents a LampState. */
    class LampState implements ILampState {

        /**
         * Constructs a new LampState.
         * @param [properties] Properties to set
         */
        constructor(properties?: wifi_lamp.ILampState);

        /** LampState torque. */
        public torque: boolean;

        /** LampState speed. */
        public speed: number;

        /** LampState acc. */
        public acc: number;

        /** LampState action. */
        public action: string;

        /** LampState inSafePose. */
        public inSafePose: boolean;

        /** LampState floorBlocked. */
        public floorBlocked: boolean;

        /** LampState joints. */
        public joints: wifi_lamp.IJoint[];

        /** LampState light. */
        public light?: (wifi_lamp.ILight|null);

        /** LampState actions. */
        public actions: string[];

        /** LampState safePoses. */
        public safePoses: wifi_lamp.ISafePose[];

        /** LampState uptimeS. */
        public uptimeS: number;

        /** LampState heapFree. */
        public heapFree: number;

        /** LampState chipTemp. */
        public chipTemp: number;

        /** LampState wifiSsid. */
        public wifiSsid: string;

        /** LampState wifiRssi. */
        public wifiRssi: number;

        /** LampState appVersion. */
        public appVersion: string;

        /** LampState appSlot. */
        public appSlot: string;

        /** LampState bootReason. */
        public bootReason: string;

        /** LampState camPresent. */
        public camPresent: boolean;

        /** LampState searchOn. */
        public searchOn: boolean;

        /** LampState searchState. */
        public searchState: string;

        /**
         * Creates a new LampState instance using the specified properties.
         * @param [properties] Properties to set
         * @returns LampState instance
         */
        public static create(properties?: wifi_lamp.ILampState): wifi_lamp.LampState;

        /**
         * Encodes the specified LampState message. Does not implicitly {@link wifi_lamp.LampState.verify|verify} messages.
         * @param message LampState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: wifi_lamp.ILampState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified LampState message, length delimited. Does not implicitly {@link wifi_lamp.LampState.verify|verify} messages.
         * @param message LampState message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: wifi_lamp.ILampState, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a LampState message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns LampState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): wifi_lamp.LampState;

        /**
         * Decodes a LampState message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns LampState
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): wifi_lamp.LampState;

        /**
         * Verifies a LampState message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a LampState message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns LampState
         */
        public static fromObject(object: { [k: string]: any }): wifi_lamp.LampState;

        /**
         * Creates a plain object from a LampState message. Also converts values to other types if specified.
         * @param message LampState
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: wifi_lamp.LampState, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this LampState to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for LampState
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** LampAction enum. */
    enum LampAction {
        LAMP_ACTION_STOP = 0,
        LAMP_ACTION_DESK = 1,
        LAMP_ACTION_REST = 2,
        LAMP_ACTION_CLOSE = 3,
        LAMP_ACTION_FAR = 4,
        LAMP_ACTION_DOWN = 5,
        LAMP_ACTION_AHEAD = 6,
        LAMP_ACTION_CEILING = 7,
        LAMP_ACTION_UP = 20,
        LAMP_ACTION_LOOKDOWN = 21,
        LAMP_ACTION_REACH = 22,
        LAMP_ACTION_WAKE = 40,
        LAMP_ACTION_SCAN = 41,
        LAMP_ACTION_SPIN = 42,
        LAMP_ACTION_BOUNCE = 43,
        LAMP_ACTION_NO = 44,
        LAMP_ACTION_YES = 45,
        LAMP_ACTION_PEEK = 46,
        LAMP_ACTION_WARNING = 47,
        LAMP_ACTION_RESOLVED = 48
    }

    /** Properties of a SetAction. */
    interface ISetAction {

        /** SetAction action */
        action?: (wifi_lamp.LampAction|null);
    }

    /** Represents a SetAction. */
    class SetAction implements ISetAction {

        /**
         * Constructs a new SetAction.
         * @param [properties] Properties to set
         */
        constructor(properties?: wifi_lamp.ISetAction);

        /** SetAction action. */
        public action: wifi_lamp.LampAction;

        /**
         * Creates a new SetAction instance using the specified properties.
         * @param [properties] Properties to set
         * @returns SetAction instance
         */
        public static create(properties?: wifi_lamp.ISetAction): wifi_lamp.SetAction;

        /**
         * Encodes the specified SetAction message. Does not implicitly {@link wifi_lamp.SetAction.verify|verify} messages.
         * @param message SetAction message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: wifi_lamp.ISetAction, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified SetAction message, length delimited. Does not implicitly {@link wifi_lamp.SetAction.verify|verify} messages.
         * @param message SetAction message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: wifi_lamp.ISetAction, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a SetAction message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns SetAction
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): wifi_lamp.SetAction;

        /**
         * Decodes a SetAction message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns SetAction
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): wifi_lamp.SetAction;

        /**
         * Verifies a SetAction message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a SetAction message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns SetAction
         */
        public static fromObject(object: { [k: string]: any }): wifi_lamp.SetAction;

        /**
         * Creates a plain object from a SetAction message. Also converts values to other types if specified.
         * @param message SetAction
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: wifi_lamp.SetAction, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this SetAction to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for SetAction
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a SetTorque. */
    interface ISetTorque {

        /** SetTorque on */
        on?: (boolean|null);
    }

    /** Represents a SetTorque. */
    class SetTorque implements ISetTorque {

        /**
         * Constructs a new SetTorque.
         * @param [properties] Properties to set
         */
        constructor(properties?: wifi_lamp.ISetTorque);

        /** SetTorque on. */
        public on: boolean;

        /**
         * Creates a new SetTorque instance using the specified properties.
         * @param [properties] Properties to set
         * @returns SetTorque instance
         */
        public static create(properties?: wifi_lamp.ISetTorque): wifi_lamp.SetTorque;

        /**
         * Encodes the specified SetTorque message. Does not implicitly {@link wifi_lamp.SetTorque.verify|verify} messages.
         * @param message SetTorque message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: wifi_lamp.ISetTorque, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified SetTorque message, length delimited. Does not implicitly {@link wifi_lamp.SetTorque.verify|verify} messages.
         * @param message SetTorque message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: wifi_lamp.ISetTorque, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a SetTorque message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns SetTorque
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): wifi_lamp.SetTorque;

        /**
         * Decodes a SetTorque message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns SetTorque
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): wifi_lamp.SetTorque;

        /**
         * Verifies a SetTorque message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a SetTorque message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns SetTorque
         */
        public static fromObject(object: { [k: string]: any }): wifi_lamp.SetTorque;

        /**
         * Creates a plain object from a SetTorque message. Also converts values to other types if specified.
         * @param message SetTorque
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: wifi_lamp.SetTorque, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this SetTorque to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for SetTorque
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a SetLight. */
    interface ISetLight {

        /** SetLight mode */
        mode?: (string|null);

        /** SetLight color */
        color?: (string|null);

        /** SetLight setBri */
        setBri?: (boolean|null);

        /** SetLight bri */
        bri?: (number|null);

        /** SetLight spd */
        spd?: (number|null);
    }

    /** Represents a SetLight. */
    class SetLight implements ISetLight {

        /**
         * Constructs a new SetLight.
         * @param [properties] Properties to set
         */
        constructor(properties?: wifi_lamp.ISetLight);

        /** SetLight mode. */
        public mode: string;

        /** SetLight color. */
        public color: string;

        /** SetLight setBri. */
        public setBri: boolean;

        /** SetLight bri. */
        public bri: number;

        /** SetLight spd. */
        public spd: number;

        /**
         * Creates a new SetLight instance using the specified properties.
         * @param [properties] Properties to set
         * @returns SetLight instance
         */
        public static create(properties?: wifi_lamp.ISetLight): wifi_lamp.SetLight;

        /**
         * Encodes the specified SetLight message. Does not implicitly {@link wifi_lamp.SetLight.verify|verify} messages.
         * @param message SetLight message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: wifi_lamp.ISetLight, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified SetLight message, length delimited. Does not implicitly {@link wifi_lamp.SetLight.verify|verify} messages.
         * @param message SetLight message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: wifi_lamp.ISetLight, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a SetLight message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns SetLight
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): wifi_lamp.SetLight;

        /**
         * Decodes a SetLight message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns SetLight
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): wifi_lamp.SetLight;

        /**
         * Verifies a SetLight message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a SetLight message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns SetLight
         */
        public static fromObject(object: { [k: string]: any }): wifi_lamp.SetLight;

        /**
         * Creates a plain object from a SetLight message. Also converts values to other types if specified.
         * @param message SetLight
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: wifi_lamp.SetLight, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this SetLight to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for SetLight
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a JointTarget. */
    interface IJointTarget {

        /** JointTarget name */
        name?: (string|null);

        /** JointTarget deg */
        deg?: (number|null);
    }

    /** Represents a JointTarget. */
    class JointTarget implements IJointTarget {

        /**
         * Constructs a new JointTarget.
         * @param [properties] Properties to set
         */
        constructor(properties?: wifi_lamp.IJointTarget);

        /** JointTarget name. */
        public name: string;

        /** JointTarget deg. */
        public deg: number;

        /**
         * Creates a new JointTarget instance using the specified properties.
         * @param [properties] Properties to set
         * @returns JointTarget instance
         */
        public static create(properties?: wifi_lamp.IJointTarget): wifi_lamp.JointTarget;

        /**
         * Encodes the specified JointTarget message. Does not implicitly {@link wifi_lamp.JointTarget.verify|verify} messages.
         * @param message JointTarget message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: wifi_lamp.IJointTarget, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified JointTarget message, length delimited. Does not implicitly {@link wifi_lamp.JointTarget.verify|verify} messages.
         * @param message JointTarget message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: wifi_lamp.IJointTarget, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a JointTarget message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns JointTarget
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): wifi_lamp.JointTarget;

        /**
         * Decodes a JointTarget message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns JointTarget
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): wifi_lamp.JointTarget;

        /**
         * Verifies a JointTarget message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a JointTarget message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns JointTarget
         */
        public static fromObject(object: { [k: string]: any }): wifi_lamp.JointTarget;

        /**
         * Creates a plain object from a JointTarget message. Also converts values to other types if specified.
         * @param message JointTarget
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: wifi_lamp.JointTarget, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this JointTarget to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for JointTarget
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a SetPose. */
    interface ISetPose {

        /** SetPose joints */
        joints?: (wifi_lamp.IJointTarget[]|null);

        /** SetPose speed */
        speed?: (number|null);
    }

    /** Represents a SetPose. */
    class SetPose implements ISetPose {

        /**
         * Constructs a new SetPose.
         * @param [properties] Properties to set
         */
        constructor(properties?: wifi_lamp.ISetPose);

        /** SetPose joints. */
        public joints: wifi_lamp.IJointTarget[];

        /** SetPose speed. */
        public speed: number;

        /**
         * Creates a new SetPose instance using the specified properties.
         * @param [properties] Properties to set
         * @returns SetPose instance
         */
        public static create(properties?: wifi_lamp.ISetPose): wifi_lamp.SetPose;

        /**
         * Encodes the specified SetPose message. Does not implicitly {@link wifi_lamp.SetPose.verify|verify} messages.
         * @param message SetPose message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: wifi_lamp.ISetPose, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified SetPose message, length delimited. Does not implicitly {@link wifi_lamp.SetPose.verify|verify} messages.
         * @param message SetPose message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: wifi_lamp.ISetPose, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a SetPose message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns SetPose
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): wifi_lamp.SetPose;

        /**
         * Decodes a SetPose message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns SetPose
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): wifi_lamp.SetPose;

        /**
         * Verifies a SetPose message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a SetPose message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns SetPose
         */
        public static fromObject(object: { [k: string]: any }): wifi_lamp.SetPose;

        /**
         * Creates a plain object from a SetPose message. Also converts values to other types if specified.
         * @param message SetPose
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: wifi_lamp.SetPose, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this SetPose to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for SetPose
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Command. */
    interface ICommand {

        /** Command target */
        target?: (string|null);

        /** Command action */
        action?: (wifi_lamp.ISetAction|null);

        /** Command torque */
        torque?: (wifi_lamp.ISetTorque|null);

        /** Command light */
        light?: (wifi_lamp.ISetLight|null);

        /** Command pose */
        pose?: (wifi_lamp.ISetPose|null);
    }

    /** Represents a Command. */
    class Command implements ICommand {

        /**
         * Constructs a new Command.
         * @param [properties] Properties to set
         */
        constructor(properties?: wifi_lamp.ICommand);

        /** Command target. */
        public target: string;

        /** Command action. */
        public action?: (wifi_lamp.ISetAction|null);

        /** Command torque. */
        public torque?: (wifi_lamp.ISetTorque|null);

        /** Command light. */
        public light?: (wifi_lamp.ISetLight|null);

        /** Command pose. */
        public pose?: (wifi_lamp.ISetPose|null);

        /**
         * Creates a new Command instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Command instance
         */
        public static create(properties?: wifi_lamp.ICommand): wifi_lamp.Command;

        /**
         * Encodes the specified Command message. Does not implicitly {@link wifi_lamp.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: wifi_lamp.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Command message, length delimited. Does not implicitly {@link wifi_lamp.Command.verify|verify} messages.
         * @param message Command message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: wifi_lamp.ICommand, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Command message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): wifi_lamp.Command;

        /**
         * Decodes a Command message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Command
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): wifi_lamp.Command;

        /**
         * Verifies a Command message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Command message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Command
         */
        public static fromObject(object: { [k: string]: any }): wifi_lamp.Command;

        /**
         * Creates a plain object from a Command message. Also converts values to other types if specified.
         * @param message Command
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: wifi_lamp.Command, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Command to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Command
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a TxEnvelope. */
    interface ITxEnvelope {

        /** TxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** TxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** TxEnvelope appStartId */
        appStartId?: (Long|null);

        /** TxEnvelope commandId */
        commandId?: (Uint8Array|null);

        /** TxEnvelope target */
        target?: (string|null);

        /** TxEnvelope command */
        command?: (wifi_lamp.ICommand|null);
    }

    /** Represents a TxEnvelope. */
    class TxEnvelope implements ITxEnvelope {

        /**
         * Constructs a new TxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: wifi_lamp.ITxEnvelope);

        /** TxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** TxEnvelope localStampNs. */
        public localStampNs: Long;

        /** TxEnvelope appStartId. */
        public appStartId: Long;

        /** TxEnvelope commandId. */
        public commandId: Uint8Array;

        /** TxEnvelope target. */
        public target: string;

        /** TxEnvelope command. */
        public command?: (wifi_lamp.ICommand|null);

        /**
         * Creates a new TxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TxEnvelope instance
         */
        public static create(properties?: wifi_lamp.ITxEnvelope): wifi_lamp.TxEnvelope;

        /**
         * Encodes the specified TxEnvelope message. Does not implicitly {@link wifi_lamp.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: wifi_lamp.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TxEnvelope message, length delimited. Does not implicitly {@link wifi_lamp.TxEnvelope.verify|verify} messages.
         * @param message TxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: wifi_lamp.ITxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): wifi_lamp.TxEnvelope;

        /**
         * Decodes a TxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns TxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): wifi_lamp.TxEnvelope;

        /**
         * Verifies a TxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): wifi_lamp.TxEnvelope;

        /**
         * Creates a plain object from a TxEnvelope message. Also converts values to other types if specified.
         * @param message TxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: wifi_lamp.TxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for TxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope signalType */
        signalType?: (wifi_lamp.WifiLampSignalType|null);

        /** RxEnvelope address */
        address?: (string|null);

        /** RxEnvelope online */
        online?: (boolean|null);

        /** RxEnvelope state */
        state?: (wifi_lamp.ILampState|null);

        /** RxEnvelope command */
        command?: (wifi_lamp.ITxEnvelope|null);

        /** RxEnvelope error */
        error?: (string|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: wifi_lamp.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope signalType. */
        public signalType: wifi_lamp.WifiLampSignalType;

        /** RxEnvelope address. */
        public address: string;

        /** RxEnvelope online. */
        public online: boolean;

        /** RxEnvelope state. */
        public state?: (wifi_lamp.ILampState|null);

        /** RxEnvelope command. */
        public command?: (wifi_lamp.ITxEnvelope|null);

        /** RxEnvelope error. */
        public error: string;

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: wifi_lamp.IRxEnvelope): wifi_lamp.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link wifi_lamp.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: wifi_lamp.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link wifi_lamp.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: wifi_lamp.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): wifi_lamp.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): wifi_lamp.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): wifi_lamp.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: wifi_lamp.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace dmesg. */
export namespace dmesg {

    /** DmesgSignalType enum. */
    enum DmesgSignalType {
        DMESG_SIGNAL_TYPE_UNSPECIFIED = 0,
        DMESG_STARTED = 1,
        DMESG_MESSAGES = 2,
        DMESG_BACKLOG_COMPLETE = 3,
        DMESG_GAP = 4,
        DMESG_SOURCE_UNAVAILABLE = 5,
        DMESG_ERROR = 6
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** RxEnvelope localStampNs */
        localStampNs?: (Long|null);

        /** RxEnvelope appStartId */
        appStartId?: (Long|null);

        /** RxEnvelope signalType */
        signalType?: (dmesg.DmesgSignalType|null);

        /** RxEnvelope records */
        records?: (string[]|null);

        /** RxEnvelope fromBacklog */
        fromBacklog?: (boolean|null);

        /** RxEnvelope droppedRecords */
        droppedRecords?: (Long|null);

        /** RxEnvelope error */
        error?: (string|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: dmesg.IRxEnvelope);

        /** RxEnvelope monotonicStampNs. */
        public monotonicStampNs: Long;

        /** RxEnvelope localStampNs. */
        public localStampNs: Long;

        /** RxEnvelope appStartId. */
        public appStartId: Long;

        /** RxEnvelope signalType. */
        public signalType: dmesg.DmesgSignalType;

        /** RxEnvelope records. */
        public records: string[];

        /** RxEnvelope fromBacklog. */
        public fromBacklog: boolean;

        /** RxEnvelope droppedRecords. */
        public droppedRecords: Long;

        /** RxEnvelope error. */
        public error: string;

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: dmesg.IRxEnvelope): dmesg.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link dmesg.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: dmesg.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link dmesg.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: dmesg.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): dmesg.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): dmesg.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): dmesg.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: dmesg.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace normvla. */
export namespace normvla {

    /** Properties of a Frame. */
    interface IFrame {

        /** Frame globalFrameId */
        globalFrameId?: (Uint8Array|null);

        /** Frame monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** Frame joints */
        joints?: (normvla.IJoint[]|null);

        /** Frame images */
        images?: (normvla.IImage[]|null);
    }

    /** Represents a Frame. */
    class Frame implements IFrame {

        /**
         * Constructs a new Frame.
         * @param [properties] Properties to set
         */
        constructor(properties?: normvla.IFrame);

        /** Frame globalFrameId. */
        public globalFrameId: Uint8Array;

        /** Frame monotonicStampNs. */
        public monotonicStampNs: Long;

        /** Frame joints. */
        public joints: normvla.IJoint[];

        /** Frame images. */
        public images: normvla.IImage[];

        /**
         * Creates a new Frame instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Frame instance
         */
        public static create(properties?: normvla.IFrame): normvla.Frame;

        /**
         * Encodes the specified Frame message. Does not implicitly {@link normvla.Frame.verify|verify} messages.
         * @param message Frame message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normvla.IFrame, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Frame message, length delimited. Does not implicitly {@link normvla.Frame.verify|verify} messages.
         * @param message Frame message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normvla.IFrame, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Frame message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Frame
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normvla.Frame;

        /**
         * Decodes a Frame message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Frame
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normvla.Frame;

        /**
         * Verifies a Frame message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Frame message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Frame
         */
        public static fromObject(object: { [k: string]: any }): normvla.Frame;

        /**
         * Creates a plain object from a Frame message. Also converts values to other types if specified.
         * @param message Frame
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normvla.Frame, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Frame to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Frame
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Joint. */
    interface IJoint {

        /** Joint rangeMin */
        rangeMin?: (number|null);

        /** Joint rangeMax */
        rangeMax?: (number|null);

        /** Joint position */
        position?: (number|null);

        /** Joint positionNorm */
        positionNorm?: (number|null);

        /** Joint goal */
        goal?: (number|null);

        /** Joint goalNorm */
        goalNorm?: (number|null);

        /** Joint currentMa */
        currentMa?: (number|null);

        /** Joint velocity */
        velocity?: (number|null);

        /** Joint monotonicStampNs */
        monotonicStampNs?: (Long|null);
    }

    /** Represents a Joint. */
    class Joint implements IJoint {

        /**
         * Constructs a new Joint.
         * @param [properties] Properties to set
         */
        constructor(properties?: normvla.IJoint);

        /** Joint rangeMin. */
        public rangeMin: number;

        /** Joint rangeMax. */
        public rangeMax: number;

        /** Joint position. */
        public position: number;

        /** Joint positionNorm. */
        public positionNorm: number;

        /** Joint goal. */
        public goal: number;

        /** Joint goalNorm. */
        public goalNorm: number;

        /** Joint currentMa. */
        public currentMa: number;

        /** Joint velocity. */
        public velocity: number;

        /** Joint monotonicStampNs. */
        public monotonicStampNs: Long;

        /**
         * Creates a new Joint instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Joint instance
         */
        public static create(properties?: normvla.IJoint): normvla.Joint;

        /**
         * Encodes the specified Joint message. Does not implicitly {@link normvla.Joint.verify|verify} messages.
         * @param message Joint message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normvla.IJoint, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Joint message, length delimited. Does not implicitly {@link normvla.Joint.verify|verify} messages.
         * @param message Joint message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normvla.IJoint, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Joint message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Joint
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normvla.Joint;

        /**
         * Decodes a Joint message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Joint
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normvla.Joint;

        /**
         * Verifies a Joint message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Joint message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Joint
         */
        public static fromObject(object: { [k: string]: any }): normvla.Joint;

        /**
         * Creates a plain object from a Joint message. Also converts values to other types if specified.
         * @param message Joint
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normvla.Joint, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Joint to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Joint
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an Image. */
    interface IImage {

        /** Image jpeg */
        jpeg?: (Uint8Array|null);

        /** Image monotonicStampNs */
        monotonicStampNs?: (Long|null);
    }

    /** Represents an Image. */
    class Image implements IImage {

        /**
         * Constructs a new Image.
         * @param [properties] Properties to set
         */
        constructor(properties?: normvla.IImage);

        /** Image jpeg. */
        public jpeg: Uint8Array;

        /** Image monotonicStampNs. */
        public monotonicStampNs: Long;

        /**
         * Creates a new Image instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Image instance
         */
        public static create(properties?: normvla.IImage): normvla.Image;

        /**
         * Encodes the specified Image message. Does not implicitly {@link normvla.Image.verify|verify} messages.
         * @param message Image message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normvla.IImage, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Image message, length delimited. Does not implicitly {@link normvla.Image.verify|verify} messages.
         * @param message Image message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normvla.IImage, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an Image message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Image
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normvla.Image;

        /**
         * Decodes an Image message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Image
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normvla.Image;

        /**
         * Verifies an Image message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an Image message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Image
         */
        public static fromObject(object: { [k: string]: any }): normvla.Image;

        /**
         * Creates a plain object from an Image message. Also converts values to other types if specified.
         * @param message Image
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normvla.Image, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Image to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Image
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace hikmicro. */
export namespace hikmicro {

    /** Properties of a UsbDeviceInfo. */
    interface IUsbDeviceInfo {

        /** UsbDeviceInfo vendorId */
        vendorId?: (number|null);

        /** UsbDeviceInfo productId */
        productId?: (number|null);

        /** UsbDeviceInfo busNumber */
        busNumber?: (number|null);

        /** UsbDeviceInfo deviceNumber */
        deviceNumber?: (number|null);

        /** UsbDeviceInfo portNumbers */
        portNumbers?: (number[]|null);

        /** UsbDeviceInfo uniqueId */
        uniqueId?: (string|null);

        /** UsbDeviceInfo manufacturer */
        manufacturer?: (string|null);

        /** UsbDeviceInfo product */
        product?: (string|null);

        /** UsbDeviceInfo serialNumber */
        serialNumber?: (string|null);

        /** UsbDeviceInfo usbBcd */
        usbBcd?: (number|null);

        /** UsbDeviceInfo deviceBcd */
        deviceBcd?: (number|null);

        /** UsbDeviceInfo deviceClass */
        deviceClass?: (number|null);

        /** UsbDeviceInfo deviceSubclass */
        deviceSubclass?: (number|null);

        /** UsbDeviceInfo deviceProtocol */
        deviceProtocol?: (number|null);

        /** UsbDeviceInfo maxPacketSize0 */
        maxPacketSize0?: (number|null);

        /** UsbDeviceInfo numConfigurations */
        numConfigurations?: (number|null);

        /** UsbDeviceInfo deviceDescriptor */
        deviceDescriptor?: (Uint8Array|null);

        /** UsbDeviceInfo configDescriptors */
        configDescriptors?: (Uint8Array[]|null);
    }

    /** Represents a UsbDeviceInfo. */
    class UsbDeviceInfo implements IUsbDeviceInfo {

        /**
         * Constructs a new UsbDeviceInfo.
         * @param [properties] Properties to set
         */
        constructor(properties?: hikmicro.IUsbDeviceInfo);

        /** UsbDeviceInfo vendorId. */
        public vendorId: number;

        /** UsbDeviceInfo productId. */
        public productId: number;

        /** UsbDeviceInfo busNumber. */
        public busNumber: number;

        /** UsbDeviceInfo deviceNumber. */
        public deviceNumber: number;

        /** UsbDeviceInfo portNumbers. */
        public portNumbers: number[];

        /** UsbDeviceInfo uniqueId. */
        public uniqueId: string;

        /** UsbDeviceInfo manufacturer. */
        public manufacturer: string;

        /** UsbDeviceInfo product. */
        public product: string;

        /** UsbDeviceInfo serialNumber. */
        public serialNumber: string;

        /** UsbDeviceInfo usbBcd. */
        public usbBcd: number;

        /** UsbDeviceInfo deviceBcd. */
        public deviceBcd: number;

        /** UsbDeviceInfo deviceClass. */
        public deviceClass: number;

        /** UsbDeviceInfo deviceSubclass. */
        public deviceSubclass: number;

        /** UsbDeviceInfo deviceProtocol. */
        public deviceProtocol: number;

        /** UsbDeviceInfo maxPacketSize0. */
        public maxPacketSize0: number;

        /** UsbDeviceInfo numConfigurations. */
        public numConfigurations: number;

        /** UsbDeviceInfo deviceDescriptor. */
        public deviceDescriptor: Uint8Array;

        /** UsbDeviceInfo configDescriptors. */
        public configDescriptors: Uint8Array[];

        /**
         * Creates a new UsbDeviceInfo instance using the specified properties.
         * @param [properties] Properties to set
         * @returns UsbDeviceInfo instance
         */
        public static create(properties?: hikmicro.IUsbDeviceInfo): hikmicro.UsbDeviceInfo;

        /**
         * Encodes the specified UsbDeviceInfo message. Does not implicitly {@link hikmicro.UsbDeviceInfo.verify|verify} messages.
         * @param message UsbDeviceInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: hikmicro.IUsbDeviceInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified UsbDeviceInfo message, length delimited. Does not implicitly {@link hikmicro.UsbDeviceInfo.verify|verify} messages.
         * @param message UsbDeviceInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: hikmicro.IUsbDeviceInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a UsbDeviceInfo message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns UsbDeviceInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): hikmicro.UsbDeviceInfo;

        /**
         * Decodes a UsbDeviceInfo message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns UsbDeviceInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): hikmicro.UsbDeviceInfo;

        /**
         * Verifies a UsbDeviceInfo message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a UsbDeviceInfo message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns UsbDeviceInfo
         */
        public static fromObject(object: { [k: string]: any }): hikmicro.UsbDeviceInfo;

        /**
         * Creates a plain object from a UsbDeviceInfo message. Also converts values to other types if specified.
         * @param message UsbDeviceInfo
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: hikmicro.UsbDeviceInfo, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this UsbDeviceInfo to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for UsbDeviceInfo
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CompactStreamFormat. */
    interface ICompactStreamFormat {

        /** CompactStreamFormat fourcc */
        fourcc?: (number|null);

        /** CompactStreamFormat formatIndex */
        formatIndex?: (number|null);

        /** CompactStreamFormat frameIndex */
        frameIndex?: (number|null);

        /** CompactStreamFormat uvcWidth */
        uvcWidth?: (number|null);

        /** CompactStreamFormat uvcHeight */
        uvcHeight?: (number|null);

        /** CompactStreamFormat framesPerSecond */
        framesPerSecond?: (number|null);

        /** CompactStreamFormat guid */
        guid?: (Uint8Array|null);

        /** CompactStreamFormat sourceFormat */
        sourceFormat?: (number|null);
    }

    /** Represents a CompactStreamFormat. */
    class CompactStreamFormat implements ICompactStreamFormat {

        /**
         * Constructs a new CompactStreamFormat.
         * @param [properties] Properties to set
         */
        constructor(properties?: hikmicro.ICompactStreamFormat);

        /** CompactStreamFormat fourcc. */
        public fourcc: number;

        /** CompactStreamFormat formatIndex. */
        public formatIndex: number;

        /** CompactStreamFormat frameIndex. */
        public frameIndex: number;

        /** CompactStreamFormat uvcWidth. */
        public uvcWidth: number;

        /** CompactStreamFormat uvcHeight. */
        public uvcHeight: number;

        /** CompactStreamFormat framesPerSecond. */
        public framesPerSecond: number;

        /** CompactStreamFormat guid. */
        public guid: Uint8Array;

        /** CompactStreamFormat sourceFormat. */
        public sourceFormat: number;

        /**
         * Creates a new CompactStreamFormat instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CompactStreamFormat instance
         */
        public static create(properties?: hikmicro.ICompactStreamFormat): hikmicro.CompactStreamFormat;

        /**
         * Encodes the specified CompactStreamFormat message. Does not implicitly {@link hikmicro.CompactStreamFormat.verify|verify} messages.
         * @param message CompactStreamFormat message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: hikmicro.ICompactStreamFormat, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CompactStreamFormat message, length delimited. Does not implicitly {@link hikmicro.CompactStreamFormat.verify|verify} messages.
         * @param message CompactStreamFormat message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: hikmicro.ICompactStreamFormat, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CompactStreamFormat message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CompactStreamFormat
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): hikmicro.CompactStreamFormat;

        /**
         * Decodes a CompactStreamFormat message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CompactStreamFormat
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): hikmicro.CompactStreamFormat;

        /**
         * Verifies a CompactStreamFormat message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CompactStreamFormat message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CompactStreamFormat
         */
        public static fromObject(object: { [k: string]: any }): hikmicro.CompactStreamFormat;

        /**
         * Creates a plain object from a CompactStreamFormat message. Also converts values to other types if specified.
         * @param message CompactStreamFormat
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: hikmicro.CompactStreamFormat, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CompactStreamFormat to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CompactStreamFormat
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CompactPayloadLayout. */
    interface ICompactPayloadLayout {

        /** CompactPayloadLayout sensorWidth */
        sensorWidth?: (number|null);

        /** CompactPayloadLayout sensorHeight */
        sensorHeight?: (number|null);

        /** CompactPayloadLayout payloadLength */
        payloadLength?: (number|null);

        /** CompactPayloadLayout thermalY16Offset */
        thermalY16Offset?: (number|null);

        /** CompactPayloadLayout thermalY16Length */
        thermalY16Length?: (number|null);

        /** CompactPayloadLayout runtimeBlockOffset */
        runtimeBlockOffset?: (number|null);

        /** CompactPayloadLayout runtimeBlockLength */
        runtimeBlockLength?: (number|null);
    }

    /** Represents a CompactPayloadLayout. */
    class CompactPayloadLayout implements ICompactPayloadLayout {

        /**
         * Constructs a new CompactPayloadLayout.
         * @param [properties] Properties to set
         */
        constructor(properties?: hikmicro.ICompactPayloadLayout);

        /** CompactPayloadLayout sensorWidth. */
        public sensorWidth: number;

        /** CompactPayloadLayout sensorHeight. */
        public sensorHeight: number;

        /** CompactPayloadLayout payloadLength. */
        public payloadLength: number;

        /** CompactPayloadLayout thermalY16Offset. */
        public thermalY16Offset: number;

        /** CompactPayloadLayout thermalY16Length. */
        public thermalY16Length: number;

        /** CompactPayloadLayout runtimeBlockOffset. */
        public runtimeBlockOffset: number;

        /** CompactPayloadLayout runtimeBlockLength. */
        public runtimeBlockLength: number;

        /**
         * Creates a new CompactPayloadLayout instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CompactPayloadLayout instance
         */
        public static create(properties?: hikmicro.ICompactPayloadLayout): hikmicro.CompactPayloadLayout;

        /**
         * Encodes the specified CompactPayloadLayout message. Does not implicitly {@link hikmicro.CompactPayloadLayout.verify|verify} messages.
         * @param message CompactPayloadLayout message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: hikmicro.ICompactPayloadLayout, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CompactPayloadLayout message, length delimited. Does not implicitly {@link hikmicro.CompactPayloadLayout.verify|verify} messages.
         * @param message CompactPayloadLayout message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: hikmicro.ICompactPayloadLayout, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CompactPayloadLayout message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CompactPayloadLayout
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): hikmicro.CompactPayloadLayout;

        /**
         * Decodes a CompactPayloadLayout message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CompactPayloadLayout
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): hikmicro.CompactPayloadLayout;

        /**
         * Verifies a CompactPayloadLayout message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CompactPayloadLayout message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CompactPayloadLayout
         */
        public static fromObject(object: { [k: string]: any }): hikmicro.CompactPayloadLayout;

        /**
         * Creates a plain object from a CompactPayloadLayout message. Also converts values to other types if specified.
         * @param message CompactPayloadLayout
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: hikmicro.CompactPayloadLayout, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CompactPayloadLayout to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CompactPayloadLayout
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a RuntimeBlockInfo. */
    interface IRuntimeBlockInfo {

        /** RuntimeBlockInfo markerOk */
        markerOk?: (boolean|null);

        /** RuntimeBlockInfo marker */
        marker?: (number|null);

        /** RuntimeBlockInfo rawSensor */
        rawSensor?: (number|null);

        /** RuntimeBlockInfo mtlibSensor */
        mtlibSensor?: (number|null);

        /** RuntimeBlockInfo interParam_0 */
        interParam_0?: (number|null);

        /** RuntimeBlockInfo interParam_1 */
        interParam_1?: (number|null);

        /** RuntimeBlockInfo interParam_2 */
        interParam_2?: (number|null);

        /** RuntimeBlockInfo frameHeight */
        frameHeight?: (number|null);

        /** RuntimeBlockInfo frameWidth */
        frameWidth?: (number|null);

        /** RuntimeBlockInfo rawSensorHeader */
        rawSensorHeader?: (number|null);

        /** RuntimeBlockInfo mode */
        mode?: (number|null);

        /** RuntimeBlockInfo range */
        range?: (number|null);
    }

    /** Represents a RuntimeBlockInfo. */
    class RuntimeBlockInfo implements IRuntimeBlockInfo {

        /**
         * Constructs a new RuntimeBlockInfo.
         * @param [properties] Properties to set
         */
        constructor(properties?: hikmicro.IRuntimeBlockInfo);

        /** RuntimeBlockInfo markerOk. */
        public markerOk: boolean;

        /** RuntimeBlockInfo marker. */
        public marker: number;

        /** RuntimeBlockInfo rawSensor. */
        public rawSensor: number;

        /** RuntimeBlockInfo mtlibSensor. */
        public mtlibSensor: number;

        /** RuntimeBlockInfo interParam_0. */
        public interParam_0: number;

        /** RuntimeBlockInfo interParam_1. */
        public interParam_1: number;

        /** RuntimeBlockInfo interParam_2. */
        public interParam_2: number;

        /** RuntimeBlockInfo frameHeight. */
        public frameHeight: number;

        /** RuntimeBlockInfo frameWidth. */
        public frameWidth: number;

        /** RuntimeBlockInfo rawSensorHeader. */
        public rawSensorHeader: number;

        /** RuntimeBlockInfo mode. */
        public mode: number;

        /** RuntimeBlockInfo range. */
        public range: number;

        /**
         * Creates a new RuntimeBlockInfo instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RuntimeBlockInfo instance
         */
        public static create(properties?: hikmicro.IRuntimeBlockInfo): hikmicro.RuntimeBlockInfo;

        /**
         * Encodes the specified RuntimeBlockInfo message. Does not implicitly {@link hikmicro.RuntimeBlockInfo.verify|verify} messages.
         * @param message RuntimeBlockInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: hikmicro.IRuntimeBlockInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RuntimeBlockInfo message, length delimited. Does not implicitly {@link hikmicro.RuntimeBlockInfo.verify|verify} messages.
         * @param message RuntimeBlockInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: hikmicro.IRuntimeBlockInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RuntimeBlockInfo message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RuntimeBlockInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): hikmicro.RuntimeBlockInfo;

        /**
         * Decodes a RuntimeBlockInfo message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RuntimeBlockInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): hikmicro.RuntimeBlockInfo;

        /**
         * Verifies a RuntimeBlockInfo message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RuntimeBlockInfo message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RuntimeBlockInfo
         */
        public static fromObject(object: { [k: string]: any }): hikmicro.RuntimeBlockInfo;

        /**
         * Creates a plain object from a RuntimeBlockInfo message. Also converts values to other types if specified.
         * @param message RuntimeBlockInfo
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: hikmicro.RuntimeBlockInfo, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RuntimeBlockInfo to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RuntimeBlockInfo
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CalibrationChunk. */
    interface ICalibrationChunk {

        /** CalibrationChunk index */
        index?: (number|null);

        /** CalibrationChunk header */
        header?: (Uint8Array|null);

        /** CalibrationChunk payload */
        payload?: (Uint8Array|null);
    }

    /** Represents a CalibrationChunk. */
    class CalibrationChunk implements ICalibrationChunk {

        /**
         * Constructs a new CalibrationChunk.
         * @param [properties] Properties to set
         */
        constructor(properties?: hikmicro.ICalibrationChunk);

        /** CalibrationChunk index. */
        public index: number;

        /** CalibrationChunk header. */
        public header: Uint8Array;

        /** CalibrationChunk payload. */
        public payload: Uint8Array;

        /**
         * Creates a new CalibrationChunk instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CalibrationChunk instance
         */
        public static create(properties?: hikmicro.ICalibrationChunk): hikmicro.CalibrationChunk;

        /**
         * Encodes the specified CalibrationChunk message. Does not implicitly {@link hikmicro.CalibrationChunk.verify|verify} messages.
         * @param message CalibrationChunk message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: hikmicro.ICalibrationChunk, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CalibrationChunk message, length delimited. Does not implicitly {@link hikmicro.CalibrationChunk.verify|verify} messages.
         * @param message CalibrationChunk message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: hikmicro.ICalibrationChunk, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CalibrationChunk message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CalibrationChunk
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): hikmicro.CalibrationChunk;

        /**
         * Decodes a CalibrationChunk message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CalibrationChunk
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): hikmicro.CalibrationChunk;

        /**
         * Verifies a CalibrationChunk message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CalibrationChunk message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CalibrationChunk
         */
        public static fromObject(object: { [k: string]: any }): hikmicro.CalibrationChunk;

        /**
         * Creates a plain object from a CalibrationChunk message. Also converts values to other types if specified.
         * @param message CalibrationChunk
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: hikmicro.CalibrationChunk, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CalibrationChunk to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CalibrationChunk
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a CalibrationData. */
    interface ICalibrationData {

        /** CalibrationData attempted */
        attempted?: (boolean|null);

        /** CalibrationData ok */
        ok?: (boolean|null);

        /** CalibrationData error */
        error?: (string|null);

        /** CalibrationData lengthHeader */
        lengthHeader?: (Uint8Array|null);

        /** CalibrationData declaredLength */
        declaredLength?: (number|null);

        /** CalibrationData container */
        container?: (Uint8Array|null);

        /** CalibrationData factoryBlobOffset */
        factoryBlobOffset?: (number|null);

        /** CalibrationData factoryBlobLength */
        factoryBlobLength?: (number|null);

        /** CalibrationData chunks */
        chunks?: (hikmicro.ICalibrationChunk[]|null);
    }

    /** Represents a CalibrationData. */
    class CalibrationData implements ICalibrationData {

        /**
         * Constructs a new CalibrationData.
         * @param [properties] Properties to set
         */
        constructor(properties?: hikmicro.ICalibrationData);

        /** CalibrationData attempted. */
        public attempted: boolean;

        /** CalibrationData ok. */
        public ok: boolean;

        /** CalibrationData error. */
        public error: string;

        /** CalibrationData lengthHeader. */
        public lengthHeader: Uint8Array;

        /** CalibrationData declaredLength. */
        public declaredLength: number;

        /** CalibrationData container. */
        public container: Uint8Array;

        /** CalibrationData factoryBlobOffset. */
        public factoryBlobOffset: number;

        /** CalibrationData factoryBlobLength. */
        public factoryBlobLength: number;

        /** CalibrationData chunks. */
        public chunks: hikmicro.ICalibrationChunk[];

        /**
         * Creates a new CalibrationData instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CalibrationData instance
         */
        public static create(properties?: hikmicro.ICalibrationData): hikmicro.CalibrationData;

        /**
         * Encodes the specified CalibrationData message. Does not implicitly {@link hikmicro.CalibrationData.verify|verify} messages.
         * @param message CalibrationData message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: hikmicro.ICalibrationData, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CalibrationData message, length delimited. Does not implicitly {@link hikmicro.CalibrationData.verify|verify} messages.
         * @param message CalibrationData message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: hikmicro.ICalibrationData, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CalibrationData message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns CalibrationData
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): hikmicro.CalibrationData;

        /**
         * Decodes a CalibrationData message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns CalibrationData
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): hikmicro.CalibrationData;

        /**
         * Verifies a CalibrationData message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CalibrationData message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CalibrationData
         */
        public static fromObject(object: { [k: string]: any }): hikmicro.CalibrationData;

        /**
         * Creates a plain object from a CalibrationData message. Also converts values to other types if specified.
         * @param message CalibrationData
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: hikmicro.CalibrationData, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CalibrationData to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for CalibrationData
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a DeviceInfo. */
    interface IDeviceInfo {

        /** DeviceInfo driver */
        driver?: (string|null);

        /** DeviceInfo usb */
        usb?: (hikmicro.IUsbDeviceInfo|null);

        /** DeviceInfo streamFormat */
        streamFormat?: (hikmicro.ICompactStreamFormat|null);

        /** DeviceInfo layout */
        layout?: (hikmicro.ICompactPayloadLayout|null);

        /** DeviceInfo calibration */
        calibration?: (hikmicro.ICalibrationData|null);
    }

    /** Represents a DeviceInfo. */
    class DeviceInfo implements IDeviceInfo {

        /**
         * Constructs a new DeviceInfo.
         * @param [properties] Properties to set
         */
        constructor(properties?: hikmicro.IDeviceInfo);

        /** DeviceInfo driver. */
        public driver: string;

        /** DeviceInfo usb. */
        public usb?: (hikmicro.IUsbDeviceInfo|null);

        /** DeviceInfo streamFormat. */
        public streamFormat?: (hikmicro.ICompactStreamFormat|null);

        /** DeviceInfo layout. */
        public layout?: (hikmicro.ICompactPayloadLayout|null);

        /** DeviceInfo calibration. */
        public calibration?: (hikmicro.ICalibrationData|null);

        /**
         * Creates a new DeviceInfo instance using the specified properties.
         * @param [properties] Properties to set
         * @returns DeviceInfo instance
         */
        public static create(properties?: hikmicro.IDeviceInfo): hikmicro.DeviceInfo;

        /**
         * Encodes the specified DeviceInfo message. Does not implicitly {@link hikmicro.DeviceInfo.verify|verify} messages.
         * @param message DeviceInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: hikmicro.IDeviceInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified DeviceInfo message, length delimited. Does not implicitly {@link hikmicro.DeviceInfo.verify|verify} messages.
         * @param message DeviceInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: hikmicro.IDeviceInfo, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a DeviceInfo message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns DeviceInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): hikmicro.DeviceInfo;

        /**
         * Decodes a DeviceInfo message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns DeviceInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): hikmicro.DeviceInfo;

        /**
         * Verifies a DeviceInfo message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a DeviceInfo message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns DeviceInfo
         */
        public static fromObject(object: { [k: string]: any }): hikmicro.DeviceInfo;

        /**
         * Creates a plain object from a DeviceInfo message. Also converts values to other types if specified.
         * @param message DeviceInfo
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: hikmicro.DeviceInfo, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this DeviceInfo to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for DeviceInfo
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Y16Encoding enum. */
    enum Y16Encoding {
        Y16_RAW = 0,
        Y16_MED_SPLIT_ZSTD = 1
    }

    /** Properties of a ThermalFrame. */
    interface IThermalFrame {

        /** ThermalFrame sequence */
        sequence?: (number|null);

        /** ThermalFrame monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** ThermalFrame localStampNs */
        localStampNs?: (Long|null);

        /** ThermalFrame runtime */
        runtime?: (hikmicro.IRuntimeBlockInfo|null);

        /** ThermalFrame payload */
        payload?: (Uint8Array|null);

        /** ThermalFrame y16Encoding */
        y16Encoding?: (hikmicro.Y16Encoding|null);

        /** ThermalFrame y16 */
        y16?: (Uint8Array|null);

        /** ThermalFrame runtimeBlock */
        runtimeBlock?: (Uint8Array|null);
    }

    /** Represents a ThermalFrame. */
    class ThermalFrame implements IThermalFrame {

        /**
         * Constructs a new ThermalFrame.
         * @param [properties] Properties to set
         */
        constructor(properties?: hikmicro.IThermalFrame);

        /** ThermalFrame sequence. */
        public sequence: number;

        /** ThermalFrame monotonicStampNs. */
        public monotonicStampNs: Long;

        /** ThermalFrame localStampNs. */
        public localStampNs: Long;

        /** ThermalFrame runtime. */
        public runtime?: (hikmicro.IRuntimeBlockInfo|null);

        /** ThermalFrame payload. */
        public payload: Uint8Array;

        /** ThermalFrame y16Encoding. */
        public y16Encoding: hikmicro.Y16Encoding;

        /** ThermalFrame y16. */
        public y16: Uint8Array;

        /** ThermalFrame runtimeBlock. */
        public runtimeBlock: Uint8Array;

        /**
         * Creates a new ThermalFrame instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ThermalFrame instance
         */
        public static create(properties?: hikmicro.IThermalFrame): hikmicro.ThermalFrame;

        /**
         * Encodes the specified ThermalFrame message. Does not implicitly {@link hikmicro.ThermalFrame.verify|verify} messages.
         * @param message ThermalFrame message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: hikmicro.IThermalFrame, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ThermalFrame message, length delimited. Does not implicitly {@link hikmicro.ThermalFrame.verify|verify} messages.
         * @param message ThermalFrame message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: hikmicro.IThermalFrame, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ThermalFrame message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ThermalFrame
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): hikmicro.ThermalFrame;

        /**
         * Decodes a ThermalFrame message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ThermalFrame
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): hikmicro.ThermalFrame;

        /**
         * Verifies a ThermalFrame message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ThermalFrame message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ThermalFrame
         */
        public static fromObject(object: { [k: string]: any }): hikmicro.ThermalFrame;

        /**
         * Creates a plain object from a ThermalFrame message. Also converts values to other types if specified.
         * @param message ThermalFrame
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: hikmicro.ThermalFrame, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ThermalFrame to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ThermalFrame
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ThermalFramesBlock. */
    interface IThermalFramesBlock {

        /** ThermalFramesBlock sequence */
        sequence?: (number|null);

        /** ThermalFramesBlock frameCount */
        frameCount?: (number|null);

        /** ThermalFramesBlock monotonicStartNs */
        monotonicStartNs?: (Long|null);

        /** ThermalFramesBlock monotonicEndNs */
        monotonicEndNs?: (Long|null);

        /** ThermalFramesBlock localStartNs */
        localStartNs?: (Long|null);

        /** ThermalFramesBlock localEndNs */
        localEndNs?: (Long|null);

        /** ThermalFramesBlock streamFormat */
        streamFormat?: (hikmicro.ICompactStreamFormat|null);

        /** ThermalFramesBlock layout */
        layout?: (hikmicro.ICompactPayloadLayout|null);

        /** ThermalFramesBlock frames */
        frames?: (hikmicro.IThermalFrame[]|null);
    }

    /** Represents a ThermalFramesBlock. */
    class ThermalFramesBlock implements IThermalFramesBlock {

        /**
         * Constructs a new ThermalFramesBlock.
         * @param [properties] Properties to set
         */
        constructor(properties?: hikmicro.IThermalFramesBlock);

        /** ThermalFramesBlock sequence. */
        public sequence: number;

        /** ThermalFramesBlock frameCount. */
        public frameCount: number;

        /** ThermalFramesBlock monotonicStartNs. */
        public monotonicStartNs: Long;

        /** ThermalFramesBlock monotonicEndNs. */
        public monotonicEndNs: Long;

        /** ThermalFramesBlock localStartNs. */
        public localStartNs: Long;

        /** ThermalFramesBlock localEndNs. */
        public localEndNs: Long;

        /** ThermalFramesBlock streamFormat. */
        public streamFormat?: (hikmicro.ICompactStreamFormat|null);

        /** ThermalFramesBlock layout. */
        public layout?: (hikmicro.ICompactPayloadLayout|null);

        /** ThermalFramesBlock frames. */
        public frames: hikmicro.IThermalFrame[];

        /**
         * Creates a new ThermalFramesBlock instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ThermalFramesBlock instance
         */
        public static create(properties?: hikmicro.IThermalFramesBlock): hikmicro.ThermalFramesBlock;

        /**
         * Encodes the specified ThermalFramesBlock message. Does not implicitly {@link hikmicro.ThermalFramesBlock.verify|verify} messages.
         * @param message ThermalFramesBlock message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: hikmicro.IThermalFramesBlock, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ThermalFramesBlock message, length delimited. Does not implicitly {@link hikmicro.ThermalFramesBlock.verify|verify} messages.
         * @param message ThermalFramesBlock message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: hikmicro.IThermalFramesBlock, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ThermalFramesBlock message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ThermalFramesBlock
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): hikmicro.ThermalFramesBlock;

        /**
         * Decodes a ThermalFramesBlock message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ThermalFramesBlock
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): hikmicro.ThermalFramesBlock;

        /**
         * Verifies a ThermalFramesBlock message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ThermalFramesBlock message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ThermalFramesBlock
         */
        public static fromObject(object: { [k: string]: any }): hikmicro.ThermalFramesBlock;

        /**
         * Creates a plain object from a ThermalFramesBlock message. Also converts values to other types if specified.
         * @param message ThermalFramesBlock
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: hikmicro.ThermalFramesBlock, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ThermalFramesBlock to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ThermalFramesBlock
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a DeviceInfoRef. */
    interface IDeviceInfoRef {

        /** DeviceInfoRef queue */
        queue?: (string|null);

        /** DeviceInfoRef id */
        id?: (Uint8Array|null);
    }

    /** Represents a DeviceInfoRef. */
    class DeviceInfoRef implements IDeviceInfoRef {

        /**
         * Constructs a new DeviceInfoRef.
         * @param [properties] Properties to set
         */
        constructor(properties?: hikmicro.IDeviceInfoRef);

        /** DeviceInfoRef queue. */
        public queue: string;

        /** DeviceInfoRef id. */
        public id: Uint8Array;

        /**
         * Creates a new DeviceInfoRef instance using the specified properties.
         * @param [properties] Properties to set
         * @returns DeviceInfoRef instance
         */
        public static create(properties?: hikmicro.IDeviceInfoRef): hikmicro.DeviceInfoRef;

        /**
         * Encodes the specified DeviceInfoRef message. Does not implicitly {@link hikmicro.DeviceInfoRef.verify|verify} messages.
         * @param message DeviceInfoRef message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: hikmicro.IDeviceInfoRef, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified DeviceInfoRef message, length delimited. Does not implicitly {@link hikmicro.DeviceInfoRef.verify|verify} messages.
         * @param message DeviceInfoRef message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: hikmicro.IDeviceInfoRef, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a DeviceInfoRef message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns DeviceInfoRef
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): hikmicro.DeviceInfoRef;

        /**
         * Decodes a DeviceInfoRef message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns DeviceInfoRef
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): hikmicro.DeviceInfoRef;

        /**
         * Verifies a DeviceInfoRef message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a DeviceInfoRef message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns DeviceInfoRef
         */
        public static fromObject(object: { [k: string]: any }): hikmicro.DeviceInfoRef;

        /**
         * Creates a plain object from a DeviceInfoRef message. Also converts values to other types if specified.
         * @param message DeviceInfoRef
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: hikmicro.DeviceInfoRef, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this DeviceInfoRef to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for DeviceInfoRef
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a RxEnvelope. */
    interface IRxEnvelope {

        /** RxEnvelope deviceInfo */
        deviceInfo?: (hikmicro.IDeviceInfo|null);

        /** RxEnvelope frames */
        frames?: (hikmicro.IThermalFramesBlock|null);

        /** RxEnvelope deviceInfoRef */
        deviceInfoRef?: (hikmicro.IDeviceInfoRef|null);
    }

    /** Represents a RxEnvelope. */
    class RxEnvelope implements IRxEnvelope {

        /**
         * Constructs a new RxEnvelope.
         * @param [properties] Properties to set
         */
        constructor(properties?: hikmicro.IRxEnvelope);

        /** RxEnvelope deviceInfo. */
        public deviceInfo?: (hikmicro.IDeviceInfo|null);

        /** RxEnvelope frames. */
        public frames?: (hikmicro.IThermalFramesBlock|null);

        /** RxEnvelope deviceInfoRef. */
        public deviceInfoRef?: (hikmicro.IDeviceInfoRef|null);

        /**
         * Creates a new RxEnvelope instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RxEnvelope instance
         */
        public static create(properties?: hikmicro.IRxEnvelope): hikmicro.RxEnvelope;

        /**
         * Encodes the specified RxEnvelope message. Does not implicitly {@link hikmicro.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: hikmicro.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RxEnvelope message, length delimited. Does not implicitly {@link hikmicro.RxEnvelope.verify|verify} messages.
         * @param message RxEnvelope message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: hikmicro.IRxEnvelope, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): hikmicro.RxEnvelope;

        /**
         * Decodes a RxEnvelope message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns RxEnvelope
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): hikmicro.RxEnvelope;

        /**
         * Verifies a RxEnvelope message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RxEnvelope message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RxEnvelope
         */
        public static fromObject(object: { [k: string]: any }): hikmicro.RxEnvelope;

        /**
         * Creates a plain object from a RxEnvelope message. Also converts values to other types if specified.
         * @param message RxEnvelope
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: hikmicro.RxEnvelope, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RxEnvelope to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for RxEnvelope
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }
}

/** Namespace normfs. */
export namespace normfs {

    /** Properties of a ClientRequest. */
    interface IClientRequest {

        /** ClientRequest setup */
        setup?: (normfs.ISetupRequest|null);

        /** ClientRequest ping */
        ping?: (normfs.IPingRequest|null);

        /** ClientRequest write */
        write?: (normfs.IWriteRequest|null);

        /** ClientRequest read */
        read?: (normfs.IReadRequest|null);
    }

    /** Represents a ClientRequest. */
    class ClientRequest implements IClientRequest {

        /**
         * Constructs a new ClientRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.IClientRequest);

        /** ClientRequest setup. */
        public setup?: (normfs.ISetupRequest|null);

        /** ClientRequest ping. */
        public ping?: (normfs.IPingRequest|null);

        /** ClientRequest write. */
        public write?: (normfs.IWriteRequest|null);

        /** ClientRequest read. */
        public read?: (normfs.IReadRequest|null);

        /**
         * Creates a new ClientRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ClientRequest instance
         */
        public static create(properties?: normfs.IClientRequest): normfs.ClientRequest;

        /**
         * Encodes the specified ClientRequest message. Does not implicitly {@link normfs.ClientRequest.verify|verify} messages.
         * @param message ClientRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.IClientRequest, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ClientRequest message, length delimited. Does not implicitly {@link normfs.ClientRequest.verify|verify} messages.
         * @param message ClientRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.IClientRequest, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ClientRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ClientRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.ClientRequest;

        /**
         * Decodes a ClientRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ClientRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.ClientRequest;

        /**
         * Verifies a ClientRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ClientRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ClientRequest
         */
        public static fromObject(object: { [k: string]: any }): normfs.ClientRequest;

        /**
         * Creates a plain object from a ClientRequest message. Also converts values to other types if specified.
         * @param message ClientRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.ClientRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ClientRequest to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ClientRequest
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ServerResponse. */
    interface IServerResponse {

        /** ServerResponse setup */
        setup?: (normfs.ISetupResponse|null);

        /** ServerResponse ping */
        ping?: (normfs.IPingResponse|null);

        /** ServerResponse write */
        write?: (normfs.IWriteResponse|null);

        /** ServerResponse read */
        read?: (normfs.IReadResponse|null);
    }

    /** Represents a ServerResponse. */
    class ServerResponse implements IServerResponse {

        /**
         * Constructs a new ServerResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.IServerResponse);

        /** ServerResponse setup. */
        public setup?: (normfs.ISetupResponse|null);

        /** ServerResponse ping. */
        public ping?: (normfs.IPingResponse|null);

        /** ServerResponse write. */
        public write?: (normfs.IWriteResponse|null);

        /** ServerResponse read. */
        public read?: (normfs.IReadResponse|null);

        /**
         * Creates a new ServerResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ServerResponse instance
         */
        public static create(properties?: normfs.IServerResponse): normfs.ServerResponse;

        /**
         * Encodes the specified ServerResponse message. Does not implicitly {@link normfs.ServerResponse.verify|verify} messages.
         * @param message ServerResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.IServerResponse, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ServerResponse message, length delimited. Does not implicitly {@link normfs.ServerResponse.verify|verify} messages.
         * @param message ServerResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.IServerResponse, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ServerResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ServerResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.ServerResponse;

        /**
         * Decodes a ServerResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ServerResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.ServerResponse;

        /**
         * Verifies a ServerResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ServerResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ServerResponse
         */
        public static fromObject(object: { [k: string]: any }): normfs.ServerResponse;

        /**
         * Creates a plain object from a ServerResponse message. Also converts values to other types if specified.
         * @param message ServerResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.ServerResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ServerResponse to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ServerResponse
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of an Id. */
    interface IId {

        /** Id raw */
        raw?: (Uint8Array|null);
    }

    /** Represents an Id. */
    class Id implements IId {

        /**
         * Constructs a new Id.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.IId);

        /** Id raw. */
        public raw: Uint8Array;

        /**
         * Creates a new Id instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Id instance
         */
        public static create(properties?: normfs.IId): normfs.Id;

        /**
         * Encodes the specified Id message. Does not implicitly {@link normfs.Id.verify|verify} messages.
         * @param message Id message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.IId, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Id message, length delimited. Does not implicitly {@link normfs.Id.verify|verify} messages.
         * @param message Id message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.IId, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an Id message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Id
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.Id;

        /**
         * Decodes an Id message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Id
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.Id;

        /**
         * Verifies an Id message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an Id message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Id
         */
        public static fromObject(object: { [k: string]: any }): normfs.Id;

        /**
         * Creates a plain object from an Id message. Also converts values to other types if specified.
         * @param message Id
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.Id, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Id to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Id
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a Stamp. */
    interface IStamp {

        /** Stamp monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** Stamp localStampNs */
        localStampNs?: (Long|null);

        /** Stamp appStartId */
        appStartId?: (Long|null);
    }

    /** Represents a Stamp. */
    class Stamp implements IStamp {

        /**
         * Constructs a new Stamp.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.IStamp);

        /** Stamp monotonicStampNs. */
        public monotonicStampNs: Long;

        /** Stamp localStampNs. */
        public localStampNs: Long;

        /** Stamp appStartId. */
        public appStartId: Long;

        /**
         * Creates a new Stamp instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Stamp instance
         */
        public static create(properties?: normfs.IStamp): normfs.Stamp;

        /**
         * Encodes the specified Stamp message. Does not implicitly {@link normfs.Stamp.verify|verify} messages.
         * @param message Stamp message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.IStamp, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Stamp message, length delimited. Does not implicitly {@link normfs.Stamp.verify|verify} messages.
         * @param message Stamp message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.IStamp, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Stamp message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Stamp
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.Stamp;

        /**
         * Decodes a Stamp message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Stamp
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.Stamp;

        /**
         * Verifies a Stamp message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Stamp message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Stamp
         */
        public static fromObject(object: { [k: string]: any }): normfs.Stamp;

        /**
         * Creates a plain object from a Stamp message. Also converts values to other types if specified.
         * @param message Stamp
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.Stamp, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Stamp to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Stamp
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** OffsetType enum. */
    enum OffsetType {
        OT_ABSOLUTE = 0,
        OT_SHIFT_FROM_TAIL = 1
    }

    /** Properties of an Offset. */
    interface IOffset {

        /** Offset id */
        id?: (normfs.IId|null);

        /** Offset type */
        type?: (normfs.OffsetType|null);
    }

    /** Represents an Offset. */
    class Offset implements IOffset {

        /**
         * Constructs a new Offset.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.IOffset);

        /** Offset id. */
        public id?: (normfs.IId|null);

        /** Offset type. */
        public type: normfs.OffsetType;

        /**
         * Creates a new Offset instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Offset instance
         */
        public static create(properties?: normfs.IOffset): normfs.Offset;

        /**
         * Encodes the specified Offset message. Does not implicitly {@link normfs.Offset.verify|verify} messages.
         * @param message Offset message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.IOffset, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Offset message, length delimited. Does not implicitly {@link normfs.Offset.verify|verify} messages.
         * @param message Offset message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.IOffset, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an Offset message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns Offset
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.Offset;

        /**
         * Decodes an Offset message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns Offset
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.Offset;

        /**
         * Verifies an Offset message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an Offset message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Offset
         */
        public static fromObject(object: { [k: string]: any }): normfs.Offset;

        /**
         * Creates a plain object from an Offset message. Also converts values to other types if specified.
         * @param message Offset
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.Offset, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Offset to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for Offset
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** MeshShare enum. */
    enum MeshShare {
        MSH_NONE = 0,
        MSH_INVITE = 1
    }

    /** Properties of a SetupRequest. */
    interface ISetupRequest {

        /** SetupRequest version */
        version?: (Long|null);

        /** SetupRequest meshShare */
        meshShare?: (normfs.MeshShare|null);
    }

    /** Represents a SetupRequest. */
    class SetupRequest implements ISetupRequest {

        /**
         * Constructs a new SetupRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.ISetupRequest);

        /** SetupRequest version. */
        public version: Long;

        /** SetupRequest meshShare. */
        public meshShare: normfs.MeshShare;

        /**
         * Creates a new SetupRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns SetupRequest instance
         */
        public static create(properties?: normfs.ISetupRequest): normfs.SetupRequest;

        /**
         * Encodes the specified SetupRequest message. Does not implicitly {@link normfs.SetupRequest.verify|verify} messages.
         * @param message SetupRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.ISetupRequest, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified SetupRequest message, length delimited. Does not implicitly {@link normfs.SetupRequest.verify|verify} messages.
         * @param message SetupRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.ISetupRequest, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a SetupRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns SetupRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.SetupRequest;

        /**
         * Decodes a SetupRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns SetupRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.SetupRequest;

        /**
         * Verifies a SetupRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a SetupRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns SetupRequest
         */
        public static fromObject(object: { [k: string]: any }): normfs.SetupRequest;

        /**
         * Creates a plain object from a SetupRequest message. Also converts values to other types if specified.
         * @param message SetupRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.SetupRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this SetupRequest to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for SetupRequest
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** MeshStatus enum. */
    enum MeshStatus {
        MS_UNSPECIFIED = 0,
        MS_DISABLED = 1,
        MS_ENABLED = 2
    }

    /** Properties of a SetupResponse. */
    interface ISetupResponse {

        /** SetupResponse version */
        version?: (Long|null);

        /** SetupResponse instanceIdBytes */
        instanceIdBytes?: (Uint8Array|null);

        /** SetupResponse instanceId */
        instanceId?: (string|null);

        /** SetupResponse meshPeerId */
        meshPeerId?: (Uint8Array|null);

        /** SetupResponse meshStatus */
        meshStatus?: (normfs.MeshStatus|null);

        /** SetupResponse meshInvite */
        meshInvite?: (string|null);
    }

    /** Represents a SetupResponse. */
    class SetupResponse implements ISetupResponse {

        /**
         * Constructs a new SetupResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.ISetupResponse);

        /** SetupResponse version. */
        public version: Long;

        /** SetupResponse instanceIdBytes. */
        public instanceIdBytes: Uint8Array;

        /** SetupResponse instanceId. */
        public instanceId: string;

        /** SetupResponse meshPeerId. */
        public meshPeerId: Uint8Array;

        /** SetupResponse meshStatus. */
        public meshStatus: normfs.MeshStatus;

        /** SetupResponse meshInvite. */
        public meshInvite: string;

        /**
         * Creates a new SetupResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns SetupResponse instance
         */
        public static create(properties?: normfs.ISetupResponse): normfs.SetupResponse;

        /**
         * Encodes the specified SetupResponse message. Does not implicitly {@link normfs.SetupResponse.verify|verify} messages.
         * @param message SetupResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.ISetupResponse, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified SetupResponse message, length delimited. Does not implicitly {@link normfs.SetupResponse.verify|verify} messages.
         * @param message SetupResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.ISetupResponse, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a SetupResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns SetupResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.SetupResponse;

        /**
         * Decodes a SetupResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns SetupResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.SetupResponse;

        /**
         * Verifies a SetupResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a SetupResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns SetupResponse
         */
        public static fromObject(object: { [k: string]: any }): normfs.SetupResponse;

        /**
         * Creates a plain object from a SetupResponse message. Also converts values to other types if specified.
         * @param message SetupResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.SetupResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this SetupResponse to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for SetupResponse
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a PingRequest. */
    interface IPingRequest {

        /** PingRequest sequence */
        sequence?: (Long|null);

        /** PingRequest clientTimestampNs */
        clientTimestampNs?: (Long|null);
    }

    /** Represents a PingRequest. */
    class PingRequest implements IPingRequest {

        /**
         * Constructs a new PingRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.IPingRequest);

        /** PingRequest sequence. */
        public sequence: Long;

        /** PingRequest clientTimestampNs. */
        public clientTimestampNs: Long;

        /**
         * Creates a new PingRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PingRequest instance
         */
        public static create(properties?: normfs.IPingRequest): normfs.PingRequest;

        /**
         * Encodes the specified PingRequest message. Does not implicitly {@link normfs.PingRequest.verify|verify} messages.
         * @param message PingRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.IPingRequest, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PingRequest message, length delimited. Does not implicitly {@link normfs.PingRequest.verify|verify} messages.
         * @param message PingRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.IPingRequest, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PingRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns PingRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.PingRequest;

        /**
         * Decodes a PingRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns PingRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.PingRequest;

        /**
         * Verifies a PingRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PingRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PingRequest
         */
        public static fromObject(object: { [k: string]: any }): normfs.PingRequest;

        /**
         * Creates a plain object from a PingRequest message. Also converts values to other types if specified.
         * @param message PingRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.PingRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PingRequest to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for PingRequest
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a PingResponse. */
    interface IPingResponse {

        /** PingResponse localStampNs */
        localStampNs?: (Long|null);

        /** PingResponse monotonicStampNs */
        monotonicStampNs?: (Long|null);

        /** PingResponse request */
        request?: (normfs.IPingRequest|null);
    }

    /** Represents a PingResponse. */
    class PingResponse implements IPingResponse {

        /**
         * Constructs a new PingResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.IPingResponse);

        /** PingResponse localStampNs. */
        public localStampNs: Long;

        /** PingResponse monotonicStampNs. */
        public monotonicStampNs: Long;

        /** PingResponse request. */
        public request?: (normfs.IPingRequest|null);

        /**
         * Creates a new PingResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PingResponse instance
         */
        public static create(properties?: normfs.IPingResponse): normfs.PingResponse;

        /**
         * Encodes the specified PingResponse message. Does not implicitly {@link normfs.PingResponse.verify|verify} messages.
         * @param message PingResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.IPingResponse, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PingResponse message, length delimited. Does not implicitly {@link normfs.PingResponse.verify|verify} messages.
         * @param message PingResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.IPingResponse, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PingResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns PingResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.PingResponse;

        /**
         * Decodes a PingResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns PingResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.PingResponse;

        /**
         * Verifies a PingResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PingResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PingResponse
         */
        public static fromObject(object: { [k: string]: any }): normfs.PingResponse;

        /**
         * Creates a plain object from a PingResponse message. Also converts values to other types if specified.
         * @param message PingResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.PingResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PingResponse to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for PingResponse
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a WriteRequest. */
    interface IWriteRequest {

        /** WriteRequest writeId */
        writeId?: (Long|null);

        /** WriteRequest queueId */
        queueId?: (string|null);

        /** WriteRequest packets */
        packets?: (Uint8Array[]|null);
    }

    /** Represents a WriteRequest. */
    class WriteRequest implements IWriteRequest {

        /**
         * Constructs a new WriteRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.IWriteRequest);

        /** WriteRequest writeId. */
        public writeId: Long;

        /** WriteRequest queueId. */
        public queueId: string;

        /** WriteRequest packets. */
        public packets: Uint8Array[];

        /**
         * Creates a new WriteRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns WriteRequest instance
         */
        public static create(properties?: normfs.IWriteRequest): normfs.WriteRequest;

        /**
         * Encodes the specified WriteRequest message. Does not implicitly {@link normfs.WriteRequest.verify|verify} messages.
         * @param message WriteRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.IWriteRequest, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified WriteRequest message, length delimited. Does not implicitly {@link normfs.WriteRequest.verify|verify} messages.
         * @param message WriteRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.IWriteRequest, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a WriteRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns WriteRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.WriteRequest;

        /**
         * Decodes a WriteRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns WriteRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.WriteRequest;

        /**
         * Verifies a WriteRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a WriteRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns WriteRequest
         */
        public static fromObject(object: { [k: string]: any }): normfs.WriteRequest;

        /**
         * Creates a plain object from a WriteRequest message. Also converts values to other types if specified.
         * @param message WriteRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.WriteRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this WriteRequest to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for WriteRequest
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a WriteResponse. */
    interface IWriteResponse {

        /** WriteResponse writeId */
        writeId?: (Long|null);

        /** WriteResponse result */
        result?: (normfs.WriteResponse.Result|null);

        /** WriteResponse ids */
        ids?: (normfs.IId[]|null);
    }

    /** Represents a WriteResponse. */
    class WriteResponse implements IWriteResponse {

        /**
         * Constructs a new WriteResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.IWriteResponse);

        /** WriteResponse writeId. */
        public writeId: Long;

        /** WriteResponse result. */
        public result: normfs.WriteResponse.Result;

        /** WriteResponse ids. */
        public ids: normfs.IId[];

        /**
         * Creates a new WriteResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns WriteResponse instance
         */
        public static create(properties?: normfs.IWriteResponse): normfs.WriteResponse;

        /**
         * Encodes the specified WriteResponse message. Does not implicitly {@link normfs.WriteResponse.verify|verify} messages.
         * @param message WriteResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.IWriteResponse, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified WriteResponse message, length delimited. Does not implicitly {@link normfs.WriteResponse.verify|verify} messages.
         * @param message WriteResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.IWriteResponse, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a WriteResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns WriteResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.WriteResponse;

        /**
         * Decodes a WriteResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns WriteResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.WriteResponse;

        /**
         * Verifies a WriteResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a WriteResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns WriteResponse
         */
        public static fromObject(object: { [k: string]: any }): normfs.WriteResponse;

        /**
         * Creates a plain object from a WriteResponse message. Also converts values to other types if specified.
         * @param message WriteResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.WriteResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this WriteResponse to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for WriteResponse
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    namespace WriteResponse {

        /** Result enum. */
        enum Result {
            WR_DONE = 0,
            WR_SERVER_ERROR = 1
        }
    }

    /** Encoding enum. */
    enum Encoding {
        ENC_NONE = 0,
        ENC_ZSTD = 1
    }

    /** Properties of a ReadRequest. */
    interface IReadRequest {

        /** ReadRequest readId */
        readId?: (Long|null);

        /** ReadRequest queueId */
        queueId?: (string|null);

        /** ReadRequest step */
        step?: (Long|null);

        /** ReadRequest acceptEncodings */
        acceptEncodings?: (normfs.Encoding[]|null);

        /** ReadRequest offset */
        offset?: (normfs.IOffset|null);

        /** ReadRequest limit */
        limit?: (Long|null);
    }

    /** Represents a ReadRequest. */
    class ReadRequest implements IReadRequest {

        /**
         * Constructs a new ReadRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.IReadRequest);

        /** ReadRequest readId. */
        public readId: Long;

        /** ReadRequest queueId. */
        public queueId: string;

        /** ReadRequest step. */
        public step: Long;

        /** ReadRequest acceptEncodings. */
        public acceptEncodings: normfs.Encoding[];

        /** ReadRequest offset. */
        public offset?: (normfs.IOffset|null);

        /** ReadRequest limit. */
        public limit: Long;

        /**
         * Creates a new ReadRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ReadRequest instance
         */
        public static create(properties?: normfs.IReadRequest): normfs.ReadRequest;

        /**
         * Encodes the specified ReadRequest message. Does not implicitly {@link normfs.ReadRequest.verify|verify} messages.
         * @param message ReadRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.IReadRequest, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ReadRequest message, length delimited. Does not implicitly {@link normfs.ReadRequest.verify|verify} messages.
         * @param message ReadRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.IReadRequest, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ReadRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ReadRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.ReadRequest;

        /**
         * Decodes a ReadRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ReadRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.ReadRequest;

        /**
         * Verifies a ReadRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ReadRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ReadRequest
         */
        public static fromObject(object: { [k: string]: any }): normfs.ReadRequest;

        /**
         * Creates a plain object from a ReadRequest message. Also converts values to other types if specified.
         * @param message ReadRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.ReadRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ReadRequest to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ReadRequest
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    /** Properties of a ReadResponse. */
    interface IReadResponse {

        /** ReadResponse readId */
        readId?: (Long|null);

        /** ReadResponse result */
        result?: (normfs.ReadResponse.Result|null);

        /** ReadResponse id */
        id?: (normfs.IId|null);

        /** ReadResponse data */
        data?: (Uint8Array|null);

        /** ReadResponse dataSource */
        dataSource?: (normfs.ReadResponse.DataSource|null);

        /** ReadResponse encoding */
        encoding?: (normfs.Encoding|null);
    }

    /** Represents a ReadResponse. */
    class ReadResponse implements IReadResponse {

        /**
         * Constructs a new ReadResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: normfs.IReadResponse);

        /** ReadResponse readId. */
        public readId: Long;

        /** ReadResponse result. */
        public result: normfs.ReadResponse.Result;

        /** ReadResponse id. */
        public id?: (normfs.IId|null);

        /** ReadResponse data. */
        public data: Uint8Array;

        /** ReadResponse dataSource. */
        public dataSource: normfs.ReadResponse.DataSource;

        /** ReadResponse encoding. */
        public encoding: normfs.Encoding;

        /**
         * Creates a new ReadResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ReadResponse instance
         */
        public static create(properties?: normfs.IReadResponse): normfs.ReadResponse;

        /**
         * Encodes the specified ReadResponse message. Does not implicitly {@link normfs.ReadResponse.verify|verify} messages.
         * @param message ReadResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encode(message: normfs.IReadResponse, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ReadResponse message, length delimited. Does not implicitly {@link normfs.ReadResponse.verify|verify} messages.
         * @param message ReadResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        public static encodeDelimited(message: normfs.IReadResponse, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ReadResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns ReadResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.ReadResponse;

        /**
         * Decodes a ReadResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns ReadResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.ReadResponse;

        /**
         * Verifies a ReadResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        public static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ReadResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ReadResponse
         */
        public static fromObject(object: { [k: string]: any }): normfs.ReadResponse;

        /**
         * Creates a plain object from a ReadResponse message. Also converts values to other types if specified.
         * @param message ReadResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        public static toObject(message: normfs.ReadResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ReadResponse to JSON.
         * @returns JSON object
         */
        public toJSON(): { [k: string]: any };

        /**
         * Gets the default type url for ReadResponse
         * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns The default type url
         */
        public static getTypeUrl(typeUrlPrefix?: string): string;
    }

    namespace ReadResponse {

        /** Result enum. */
        enum Result {
            RR_START = 0,
            RR_ENTRY = 1,
            RR_END = 2,
            RR_QUEUE_NOT_FOUND = 3,
            RR_NOT_FOUND = 4,
            RR_SERVER_ERROR = 5
        }

        /** DataSource enum. */
        enum DataSource {
            DS_NONE = 0,
            DS_CLOUD = 1,
            DS_DISK_STORE = 2,
            DS_DISK_WAL = 3,
            DS_MEMORY = 4
        }
    }

    /** Namespace connections. */
    namespace connections {

        /** Kind enum. */
        enum Kind {
            CK_UNSPECIFIED = 0,
            CK_CONNECTED = 1,
            CK_DISCONNECTED = 2,
            CK_PATH_CHANGED = 3,
            CK_UPGRADED = 4,
            CK_STATUS = 5,
            CK_STARTED = 6
        }

        /** Service enum. */
        enum Service {
            CS_UNSPECIFIED = 0,
            CS_MESH_SESSION = 1,
            CS_NORMFS = 2,
            CS_HTTP = 3,
            CS_WEBSOCKET = 4
        }

        /** Transport enum. */
        enum Transport {
            CT_UNKNOWN = 0,
            CT_TCP = 1,
            CT_DIRECT_UDP = 2,
            CT_RELAY_UDP = 3,
            CT_RELAY_TCP = 4
        }

        /** Probe enum. */
        enum Probe {
            CP_UNSAMPLED = 0,
            CP_REPLY = 1,
            CP_TIMEOUT = 2
        }

        /** Properties of a Measurement. */
        interface IMeasurement {

            /** Measurement probe */
            probe?: (normfs.connections.Probe|null);

            /** Measurement rttMs */
            rttMs?: (Long|null);

            /** Measurement lossBp */
            lossBp?: (number|null);
        }

        /** Represents a Measurement. */
        class Measurement implements IMeasurement {

            /**
             * Constructs a new Measurement.
             * @param [properties] Properties to set
             */
            constructor(properties?: normfs.connections.IMeasurement);

            /** Measurement probe. */
            public probe: normfs.connections.Probe;

            /** Measurement rttMs. */
            public rttMs: Long;

            /** Measurement lossBp. */
            public lossBp: number;

            /**
             * Creates a new Measurement instance using the specified properties.
             * @param [properties] Properties to set
             * @returns Measurement instance
             */
            public static create(properties?: normfs.connections.IMeasurement): normfs.connections.Measurement;

            /**
             * Encodes the specified Measurement message. Does not implicitly {@link normfs.connections.Measurement.verify|verify} messages.
             * @param message Measurement message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encode(message: normfs.connections.IMeasurement, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Encodes the specified Measurement message, length delimited. Does not implicitly {@link normfs.connections.Measurement.verify|verify} messages.
             * @param message Measurement message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encodeDelimited(message: normfs.connections.IMeasurement, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Decodes a Measurement message from the specified reader or buffer.
             * @param reader Reader or buffer to decode from
             * @param [length] Message length if known beforehand
             * @returns Measurement
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.connections.Measurement;

            /**
             * Decodes a Measurement message from the specified reader or buffer, length delimited.
             * @param reader Reader or buffer to decode from
             * @returns Measurement
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.connections.Measurement;

            /**
             * Verifies a Measurement message.
             * @param message Plain object to verify
             * @returns `null` if valid, otherwise the reason why it is not
             */
            public static verify(message: { [k: string]: any }): (string|null);

            /**
             * Creates a Measurement message from a plain object. Also converts values to their respective internal types.
             * @param object Plain object
             * @returns Measurement
             */
            public static fromObject(object: { [k: string]: any }): normfs.connections.Measurement;

            /**
             * Creates a plain object from a Measurement message. Also converts values to other types if specified.
             * @param message Measurement
             * @param [options] Conversion options
             * @returns Plain object
             */
            public static toObject(message: normfs.connections.Measurement, options?: $protobuf.IConversionOptions): { [k: string]: any };

            /**
             * Converts this Measurement to JSON.
             * @returns JSON object
             */
            public toJSON(): { [k: string]: any };

            /**
             * Gets the default type url for Measurement
             * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
             * @returns The default type url
             */
            public static getTypeUrl(typeUrlPrefix?: string): string;
        }

        /** CloseReason enum. */
        enum CloseReason {
            CR_UNSPECIFIED = 0,
            CR_PEER_CLOSED = 1,
            CR_SERVER_STOPPED = 2,
            CR_END_OF_STREAM = 3,
            CR_IO_ERROR = 4,
            CR_PROTOCOL_ERROR = 5,
            CR_TIMED_OUT = 6,
            CR_WEBSOCKET_CLOSE = 7
        }

        /** ClientTransport enum. */
        enum ClientTransport {
            CCT_UNKNOWN = 0,
            CCT_UDP = 1,
            CCT_TCP = 2,
            CCT_WEBRTC = 3
        }

        /** Properties of a Path. */
        interface IPath {

            /** Path transport */
            transport?: (normfs.connections.Transport|null);

            /** Path remote */
            remote?: (string|null);

            /** Path local */
            local?: (string|null);

            /** Path peerId */
            peerId?: (Uint8Array|null);

            /** Path localId */
            localId?: (Uint8Array|null);

            /** Path via */
            via?: (Uint8Array|null);

            /** Path tcpMask */
            tcpMask?: (number|null);

            /** Path clientTransport */
            clientTransport?: (normfs.connections.ClientTransport|null);
        }

        /** Represents a Path. */
        class Path implements IPath {

            /**
             * Constructs a new Path.
             * @param [properties] Properties to set
             */
            constructor(properties?: normfs.connections.IPath);

            /** Path transport. */
            public transport: normfs.connections.Transport;

            /** Path remote. */
            public remote: string;

            /** Path local. */
            public local: string;

            /** Path peerId. */
            public peerId: Uint8Array;

            /** Path localId. */
            public localId: Uint8Array;

            /** Path via. */
            public via: Uint8Array;

            /** Path tcpMask. */
            public tcpMask: number;

            /** Path clientTransport. */
            public clientTransport: normfs.connections.ClientTransport;

            /**
             * Creates a new Path instance using the specified properties.
             * @param [properties] Properties to set
             * @returns Path instance
             */
            public static create(properties?: normfs.connections.IPath): normfs.connections.Path;

            /**
             * Encodes the specified Path message. Does not implicitly {@link normfs.connections.Path.verify|verify} messages.
             * @param message Path message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encode(message: normfs.connections.IPath, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Encodes the specified Path message, length delimited. Does not implicitly {@link normfs.connections.Path.verify|verify} messages.
             * @param message Path message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encodeDelimited(message: normfs.connections.IPath, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Decodes a Path message from the specified reader or buffer.
             * @param reader Reader or buffer to decode from
             * @param [length] Message length if known beforehand
             * @returns Path
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.connections.Path;

            /**
             * Decodes a Path message from the specified reader or buffer, length delimited.
             * @param reader Reader or buffer to decode from
             * @returns Path
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.connections.Path;

            /**
             * Verifies a Path message.
             * @param message Plain object to verify
             * @returns `null` if valid, otherwise the reason why it is not
             */
            public static verify(message: { [k: string]: any }): (string|null);

            /**
             * Creates a Path message from a plain object. Also converts values to their respective internal types.
             * @param object Plain object
             * @returns Path
             */
            public static fromObject(object: { [k: string]: any }): normfs.connections.Path;

            /**
             * Creates a plain object from a Path message. Also converts values to other types if specified.
             * @param message Path
             * @param [options] Conversion options
             * @returns Plain object
             */
            public static toObject(message: normfs.connections.Path, options?: $protobuf.IConversionOptions): { [k: string]: any };

            /**
             * Converts this Path to JSON.
             * @returns JSON object
             */
            public toJSON(): { [k: string]: any };

            /**
             * Gets the default type url for Path
             * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
             * @returns The default type url
             */
            public static getTypeUrl(typeUrlPrefix?: string): string;
        }

        /** Properties of an Event. */
        interface IEvent {

            /** Event monotonicStampNs */
            monotonicStampNs?: (Long|null);

            /** Event localStampNs */
            localStampNs?: (Long|null);

            /** Event appStartId */
            appStartId?: (Long|null);

            /** Event kind */
            kind?: (normfs.connections.Kind|null);

            /** Event connectionId */
            connectionId?: (Uint8Array|null);

            /** Event durationNs */
            durationNs?: (Long|null);

            /** Event service */
            service?: (normfs.connections.Service|null);

            /** Event streamId */
            streamId?: (Long|null);

            /** Event virtualPort */
            virtualPort?: (number|null);

            /** Event path */
            path?: (normfs.connections.IPath|null);

            /** Event measurement */
            measurement?: (normfs.connections.IMeasurement|null);

            /** Event closeReason */
            closeReason?: (normfs.connections.CloseReason|null);

            /** Event peerCode */
            peerCode?: (number|null);

            /** Event activeCount */
            activeCount?: (number|null);

            /** Event startupOffset */
            startupOffset?: (Uint8Array|null);
        }

        /** Represents an Event. */
        class Event implements IEvent {

            /**
             * Constructs a new Event.
             * @param [properties] Properties to set
             */
            constructor(properties?: normfs.connections.IEvent);

            /** Event monotonicStampNs. */
            public monotonicStampNs: Long;

            /** Event localStampNs. */
            public localStampNs: Long;

            /** Event appStartId. */
            public appStartId: Long;

            /** Event kind. */
            public kind: normfs.connections.Kind;

            /** Event connectionId. */
            public connectionId: Uint8Array;

            /** Event durationNs. */
            public durationNs: Long;

            /** Event service. */
            public service: normfs.connections.Service;

            /** Event streamId. */
            public streamId: Long;

            /** Event virtualPort. */
            public virtualPort: number;

            /** Event path. */
            public path?: (normfs.connections.IPath|null);

            /** Event measurement. */
            public measurement?: (normfs.connections.IMeasurement|null);

            /** Event closeReason. */
            public closeReason: normfs.connections.CloseReason;

            /** Event peerCode. */
            public peerCode: number;

            /** Event activeCount. */
            public activeCount: number;

            /** Event startupOffset. */
            public startupOffset: Uint8Array;

            /**
             * Creates a new Event instance using the specified properties.
             * @param [properties] Properties to set
             * @returns Event instance
             */
            public static create(properties?: normfs.connections.IEvent): normfs.connections.Event;

            /**
             * Encodes the specified Event message. Does not implicitly {@link normfs.connections.Event.verify|verify} messages.
             * @param message Event message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encode(message: normfs.connections.IEvent, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Encodes the specified Event message, length delimited. Does not implicitly {@link normfs.connections.Event.verify|verify} messages.
             * @param message Event message or plain object to encode
             * @param [writer] Writer to encode to
             * @returns Writer
             */
            public static encodeDelimited(message: normfs.connections.IEvent, writer?: $protobuf.Writer): $protobuf.Writer;

            /**
             * Decodes an Event message from the specified reader or buffer.
             * @param reader Reader or buffer to decode from
             * @param [length] Message length if known beforehand
             * @returns Event
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): normfs.connections.Event;

            /**
             * Decodes an Event message from the specified reader or buffer, length delimited.
             * @param reader Reader or buffer to decode from
             * @returns Event
             * @throws {Error} If the payload is not a reader or valid buffer
             * @throws {$protobuf.util.ProtocolError} If required fields are missing
             */
            public static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): normfs.connections.Event;

            /**
             * Verifies an Event message.
             * @param message Plain object to verify
             * @returns `null` if valid, otherwise the reason why it is not
             */
            public static verify(message: { [k: string]: any }): (string|null);

            /**
             * Creates an Event message from a plain object. Also converts values to their respective internal types.
             * @param object Plain object
             * @returns Event
             */
            public static fromObject(object: { [k: string]: any }): normfs.connections.Event;

            /**
             * Creates a plain object from an Event message. Also converts values to other types if specified.
             * @param message Event
             * @param [options] Conversion options
             * @returns Plain object
             */
            public static toObject(message: normfs.connections.Event, options?: $protobuf.IConversionOptions): { [k: string]: any };

            /**
             * Converts this Event to JSON.
             * @returns JSON object
             */
            public toJSON(): { [k: string]: any };

            /**
             * Gets the default type url for Event
             * @param [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
             * @returns The default type url
             */
            public static getTypeUrl(typeUrlPrefix?: string): string;
        }
    }
}
