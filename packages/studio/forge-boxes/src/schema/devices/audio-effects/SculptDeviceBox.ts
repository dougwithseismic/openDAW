import {BoxSchema, ClassSchema} from "@opendaw/lib-box-forge"
import {Pointers} from "@opendaw/studio-enums"
import {ParameterPointerRules} from "../../std/Defaults"
import {DeviceFactory} from "../../std/DeviceFactory"

const freqConstraints = {min: 20.0, max: 20_000.0, scaling: "exponential"} as const
const qConstraints = {min: 0.01, max: 30.0, scaling: "exponential"} as const
const gainConstraints = {min: -30.0, max: 30.0, scaling: "linear"} as const

const SculptBand = {
    name: "SculptBand",
    fields: {
        1: {type: "boolean", name: "enabled", pointerRules: ParameterPointerRules},
        10: {
            type: "float32", name: "frequency", pointerRules: ParameterPointerRules,
            constraints: freqConstraints, unit: "Hz"
        },
        11: {
            type: "float32", name: "gain", pointerRules: ParameterPointerRules,
            constraints: gainConstraints, unit: "dB"
        },
        12: {
            type: "float32", name: "q", pointerRules: ParameterPointerRules,
            constraints: qConstraints, unit: ""
        },
        13: {
            type: "int32", name: "filterType", pointerRules: ParameterPointerRules,
            constraints: {length: 8}, unit: ""
        },
        14: {type: "boolean", name: "solo", pointerRules: ParameterPointerRules},
        15: {
            type: "int32", name: "stereoMode", pointerRules: ParameterPointerRules,
            constraints: {length: 5}, unit: ""
        },
        20: {type: "boolean", name: "dynamicEnabled", pointerRules: ParameterPointerRules},
        21: {
            type: "float32", name: "threshold", pointerRules: ParameterPointerRules,
            constraints: {min: -60.0, max: 0.0, scaling: "linear"}, unit: "dB"
        },
        22: {
            type: "float32", name: "ratio", pointerRules: ParameterPointerRules,
            constraints: {min: 1.0, max: 16.0, scaling: "exponential"}, unit: ""
        },
        23: {
            type: "float32", name: "attack", pointerRules: ParameterPointerRules,
            constraints: {min: 0.1, max: 200.0, scaling: "exponential"}, unit: "ms"
        },
        24: {
            type: "float32", name: "release", pointerRules: ParameterPointerRules,
            constraints: {min: 5.0, max: 2000.0, scaling: "exponential"}, unit: "ms"
        },
        25: {
            type: "float32", name: "range", pointerRules: ParameterPointerRules,
            constraints: {min: -30.0, max: 30.0, scaling: "linear"}, unit: "dB"
        },
        30: {
            type: "int32", name: "slope", pointerRules: ParameterPointerRules,
            constraints: {length: 4}, unit: "dB/oct"
        },
        31: {
            type: "float32", name: "shape", pointerRules: ParameterPointerRules,
            constraints: {min: 0.0, max: 1.0, scaling: "linear"}, unit: ""
        }
    }
} satisfies ClassSchema<Pointers>

export const SculptDeviceBox: BoxSchema<Pointers> = DeviceFactory.createAudioEffect("SculptDeviceBox", {
    10: {type: "object", name: "band0", class: SculptBand},
    11: {type: "object", name: "band1", class: SculptBand},
    12: {type: "object", name: "band2", class: SculptBand},
    13: {type: "object", name: "band3", class: SculptBand},
    14: {type: "object", name: "band4", class: SculptBand},
    15: {type: "object", name: "band5", class: SculptBand},
    16: {type: "object", name: "band6", class: SculptBand},
    17: {type: "object", name: "band7", class: SculptBand},
    18: {
        type: "float32", name: "outputGain", pointerRules: ParameterPointerRules,
        constraints: {min: -18.0, max: 18.0, scaling: "linear"}, unit: "dB"
    }
})
