import {SculptBand, SculptDeviceBox} from "@opendaw/studio-boxes"
import {int, Option, StringMapping, UUID, ValueMapping} from "@opendaw/lib-std"
import {Address, BooleanField, Int32Field, PointerField, StringField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {AudioEffectDeviceAdapter, DeviceHost, Devices} from "../../DeviceAdapter"
import {LabeledAudioOutput} from "../../LabeledAudioOutputsOwner"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {DeviceManualUrls} from "../../DeviceManualUrls"
import {ParameterAdapterSet} from "../../ParameterAdapterSet"
import {AudioUnitBoxAdapter} from "../../audio-unit/AudioUnitBoxAdapter"
import {AutomatableParameterFieldAdapter} from "../../AutomatableParameterFieldAdapter"

export class SculptDeviceBoxAdapter implements AudioEffectDeviceAdapter {
    readonly type = "audio-effect"
    readonly accepts = "audio"
    readonly manualUrl = DeviceManualUrls.Sculpt

    readonly #context: BoxAdaptersContext
    readonly #box: SculptDeviceBox
    readonly #parametric: ParameterAdapterSet
    readonly namedParameter

    constructor(context: BoxAdaptersContext, box: SculptDeviceBox) {
        this.#context = context
        this.#box = box
        this.#parametric = new ParameterAdapterSet(this.#context)
        this.namedParameter = this.#wrapParameters(box)
    }

    get box(): SculptDeviceBox {return this.#box}
    get uuid(): UUID.Bytes {return this.#box.address.uuid}
    get address(): Address {return this.#box.address}
    get indexField(): Int32Field {return this.#box.index}
    get labelField(): StringField {return this.#box.label}
    get enabledField(): BooleanField {return this.#box.enabled}
    get minimizedField(): BooleanField {return this.#box.minimized}
    get host(): PointerField<Pointers.AudioEffectHost> {return this.#box.host}
    get spectrum(): Address {return this.#box.address.append(0xFFF)}
    get dynamicGains(): Address {return this.#box.address.append(0xFFE)}

    deviceHost(): DeviceHost {
        return this.#context.boxAdapters
            .adapterFor(this.#box.host.targetVertex.unwrap("no device-host").box, Devices.isHost)
    }

    audioUnitBoxAdapter(): AudioUnitBoxAdapter {return this.deviceHost().audioUnitBoxAdapter()}

    *labeledAudioOutputs(): Iterable<LabeledAudioOutput> {
        yield {address: this.address, label: this.labelField.getValue(), children: () => Option.None}
    }

    terminate(): void {
        this.#parametric.terminate()
    }

    #wrapParameters(box: SculptDeviceBox) {
        return {
            bands: [
                createBand(this.#parametric, box.band0, "Band 1"),
                createBand(this.#parametric, box.band1, "Band 2"),
                createBand(this.#parametric, box.band2, "Band 3"),
                createBand(this.#parametric, box.band3, "Band 4"),
                createBand(this.#parametric, box.band4, "Band 5"),
                createBand(this.#parametric, box.band5, "Band 6"),
                createBand(this.#parametric, box.band6, "Band 7"),
                createBand(this.#parametric, box.band7, "Band 8")
            ] as const,
            outputGain: this.#parametric.createParameter(
                box.outputGain,
                OutputGainMapping,
                StringMapping.numeric({unit: "dB", fractionDigits: 1, bipolar: true}),
                "Output Gain", 0.5)
        } as const
    }
}

export type SculptBandParameters = {
    enabled: AutomatableParameterFieldAdapter<boolean>
    frequency: AutomatableParameterFieldAdapter<number>
    gain: AutomatableParameterFieldAdapter<number>
    q: AutomatableParameterFieldAdapter<number>
    filterType: AutomatableParameterFieldAdapter<int>
    solo: AutomatableParameterFieldAdapter<boolean>
    stereoMode: AutomatableParameterFieldAdapter<int>
    dynamicEnabled: AutomatableParameterFieldAdapter<boolean>
    threshold: AutomatableParameterFieldAdapter<number>
    ratio: AutomatableParameterFieldAdapter<number>
    attack: AutomatableParameterFieldAdapter<number>
    release: AutomatableParameterFieldAdapter<number>
    range: AutomatableParameterFieldAdapter<number>
    slope: AutomatableParameterFieldAdapter<int>
    shape: AutomatableParameterFieldAdapter<number>
}

const FrequencyMapping = ValueMapping.exponential(20.0, 20_000.0)
const GainMapping = ValueMapping.linear(-30.0, 30.0)
const QMapping = ValueMapping.exponential(0.01, 30.0)
const FilterTypeMapping = ValueMapping.linearInteger(0, 7)
const StereoModeMapping = ValueMapping.linearInteger(0, 4)
const ThresholdMapping = ValueMapping.linear(-60.0, 0.0)
const RatioMapping = ValueMapping.exponential(1.0, 16.0)
const AttackMapping = ValueMapping.exponential(0.1, 200.0)
const ReleaseMapping = ValueMapping.exponential(5.0, 2000.0)
const RangeMapping = ValueMapping.linear(-30.0, 30.0)
const SlopeMapping = ValueMapping.linearInteger(0, 3)
const ShapeMapping = ValueMapping.linear(0.0, 1.0)
const OutputGainMapping = ValueMapping.linear(-18.0, 18.0)

const createBand = (parametric: ParameterAdapterSet, band: SculptBand, name: string): SculptBandParameters => ({
    enabled: parametric.createParameter(band.enabled, ValueMapping.bool, StringMapping.bool, "enabled"),
    frequency: parametric.createParameter(
        band.frequency,
        FrequencyMapping,
        StringMapping.numeric({unit: "Hz", fractionDigits: 0}),
        `${name} Freq`),
    gain: parametric.createParameter(
        band.gain,
        GainMapping,
        StringMapping.numeric({unit: "dB", fractionDigits: 1, bipolar: true}),
        `${name} Gain`, 0.5),
    q: parametric.createParameter(
        band.q,
        QMapping,
        StringMapping.numeric({fractionDigits: 3}),
        `${name} Q`),
    filterType: parametric.createParameter(
        band.filterType,
        FilterTypeMapping,
        StringMapping.indices("", ["Bell", "Low Shelf", "High Shelf", "High Cut", "Low Cut", "Notch", "Bandpass", "Allpass"]),
        `${name} Type`),
    solo: parametric.createParameter(band.solo, ValueMapping.bool, StringMapping.bool, `${name} Solo`),
    stereoMode: parametric.createParameter(
        band.stereoMode,
        StereoModeMapping,
        StringMapping.indices("", ["Stereo", "Left", "Right", "Mid", "Side"]),
        `${name} Stereo`),
    dynamicEnabled: parametric.createParameter(band.dynamicEnabled, ValueMapping.bool, StringMapping.bool, `${name} Dyn`),
    threshold: parametric.createParameter(
        band.threshold,
        ThresholdMapping,
        StringMapping.numeric({unit: "dB", fractionDigits: 1}),
        `${name} Threshold`),
    ratio: parametric.createParameter(
        band.ratio,
        RatioMapping,
        StringMapping.numeric({unit: ":1", fractionDigits: 1}),
        `${name} Ratio`),
    attack: parametric.createParameter(
        band.attack,
        AttackMapping,
        StringMapping.numeric({unit: "ms", fractionDigits: 1}),
        `${name} Attack`),
    release: parametric.createParameter(
        band.release,
        ReleaseMapping,
        StringMapping.numeric({unit: "ms", fractionDigits: 0}),
        `${name} Release`),
    range: parametric.createParameter(
        band.range,
        RangeMapping,
        StringMapping.numeric({unit: "dB", fractionDigits: 1, bipolar: true}),
        `${name} Range`),
    slope: parametric.createParameter(
        band.slope,
        SlopeMapping,
        StringMapping.indices("", ["12 dB/oct", "24 dB/oct", "48 dB/oct", "96 dB/oct"]),
        `${name} Slope`),
    shape: parametric.createParameter(
        band.shape,
        ShapeMapping,
        StringMapping.percent({fractionDigits: 0}),
        `${name} Shape`)
})
