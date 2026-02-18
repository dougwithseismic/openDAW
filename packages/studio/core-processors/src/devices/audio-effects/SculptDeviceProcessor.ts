import {Arrays, int, Option, Terminable, UUID} from "@opendaw/lib-std"
import {AudioAnalyser, AudioBuffer, BiquadCoeff, BiquadMono, dbToGain} from "@opendaw/lib-dsp"
import {AudioEffectDeviceAdapter, SculptDeviceBoxAdapter} from "@opendaw/studio-adapters"
import {EngineContext} from "../../EngineContext"
import {Block, Processor} from "../../processing"
import {PeakBroadcaster} from "../../PeakBroadcaster"
import {AudioProcessor} from "../../AudioProcessor"
import {AutomatableParameter} from "../../AutomatableParameter"
import {AudioEffectDeviceProcessor} from "../../AudioEffectDeviceProcessor"
import {LevelDetector} from "@opendaw/lib-dsp/ctagdrc"
import {gainToDecibels} from "@opendaw/lib-dsp/ctagdrc"

const MAX_STAGES = 8
const SLOPE_STAGES = [1, 2, 4, 8] as const

export class SculptDeviceProcessor extends AudioProcessor implements AudioEffectDeviceProcessor {
    static ID: int = 0 | 0
    readonly #id: int = SculptDeviceProcessor.ID++
    readonly #adapter: SculptDeviceBoxAdapter
    readonly #output: AudioBuffer
    readonly #peaks: PeakBroadcaster
    readonly #audioAnalyser: AudioAnalyser
    readonly #spectrum: Float32Array
    readonly #biquadCoeff: ReadonlyArray<BiquadCoeff>
    readonly #biquadStages: Array<Array<[BiquadMono, BiquadMono]>>
    readonly #sidechainBiquads: Array<[BiquadMono, BiquadMono]>
    readonly #levelDetectors: Array<LevelDetector>
    readonly #dynamicGainBuffer: Float32Array
    readonly #dynamicGainOffsets: Float32Array
    readonly #enabled: Array<boolean>
    readonly #solo: Array<boolean>
    readonly #filterType: Array<int>
    readonly #stereoMode: Array<int>
    readonly #dynamicEnabled: Array<boolean>
    readonly #threshold: Array<number>
    readonly #ratio: Array<number>
    readonly #range: Array<number>
    readonly #slope: Array<int>
    readonly #shape: Array<number>
    readonly #shapeCoeff: ReadonlyArray<BiquadCoeff>
    readonly #dynCoeff: BiquadCoeff
    readonly #bandParameters: Array<{
        enabled: AutomatableParameter<boolean>
        frequency: AutomatableParameter<number>
        gain: AutomatableParameter<number>
        q: AutomatableParameter<number>
        filterType: AutomatableParameter<int>
        solo: AutomatableParameter<boolean>
        stereoMode: AutomatableParameter<int>
        dynamicEnabled: AutomatableParameter<boolean>
        threshold: AutomatableParameter<number>
        ratio: AutomatableParameter<number>
        attack: AutomatableParameter<number>
        release: AutomatableParameter<number>
        range: AutomatableParameter<number>
        slope: AutomatableParameter<int>
        shape: AutomatableParameter<number>
    }>
    readonly #parameterOutputGain: AutomatableParameter<number>
    #source: Option<AudioBuffer> = Option.None
    #needsSpectrum: boolean = false
    #needsDynamicGains: boolean = false
    #outputGainLinear: number = 1.0
    #hasSolo: boolean = false

    constructor(context: EngineContext, adapter: SculptDeviceBoxAdapter) {
        super(context)
        this.#adapter = adapter
        this.#output = new AudioBuffer()
        this.#peaks = this.own(new PeakBroadcaster(context.broadcaster, adapter.address))
        this.#audioAnalyser = new AudioAnalyser()
        this.#spectrum = new Float32Array(this.#audioAnalyser.numBins())
        this.#biquadCoeff = Arrays.create(() => new BiquadCoeff(), 8)
        this.#biquadStages = Arrays.create(() => Arrays.create(() => [new BiquadMono(), new BiquadMono()] as [BiquadMono, BiquadMono], MAX_STAGES), 8)
        this.#sidechainBiquads = Arrays.create(() => [new BiquadMono(), new BiquadMono()] as [BiquadMono, BiquadMono], 8)
        this.#levelDetectors = Arrays.create(() => new LevelDetector(sampleRate), 8)
        this.#dynamicGainBuffer = new Float32Array(128)
        this.#dynamicGainOffsets = new Float32Array(8)
        this.#enabled = Arrays.create(() => false, 8)
        this.#solo = Arrays.create(() => false, 8)
        this.#filterType = Arrays.create(() => 0, 8)
        this.#stereoMode = Arrays.create(() => 0, 8)
        this.#dynamicEnabled = Arrays.create(() => false, 8)
        this.#threshold = Arrays.create(() => -20.0, 8)
        this.#ratio = Arrays.create(() => 2.0, 8)
        this.#range = Arrays.create(() => -30.0, 8)
        this.#slope = Arrays.create(() => 0, 8)
        this.#shape = Arrays.create(() => 0.0, 8)
        this.#shapeCoeff = Arrays.create(() => new BiquadCoeff(), 8)
        this.#dynCoeff = new BiquadCoeff()
        const namedParameter = this.#adapter.namedParameter
        this.#bandParameters = namedParameter.bands.map((band) => ({
            enabled: this.own(this.bindParameter(band.enabled)),
            frequency: this.own(this.bindParameter(band.frequency)),
            gain: this.own(this.bindParameter(band.gain)),
            q: this.own(this.bindParameter(band.q)),
            filterType: this.own(this.bindParameter(band.filterType)),
            solo: this.own(this.bindParameter(band.solo)),
            stereoMode: this.own(this.bindParameter(band.stereoMode)),
            dynamicEnabled: this.own(this.bindParameter(band.dynamicEnabled)),
            threshold: this.own(this.bindParameter(band.threshold)),
            ratio: this.own(this.bindParameter(band.ratio)),
            attack: this.own(this.bindParameter(band.attack)),
            release: this.own(this.bindParameter(band.release)),
            range: this.own(this.bindParameter(band.range)),
            slope: this.own(this.bindParameter(band.slope)),
            shape: this.own(this.bindParameter(band.shape))
        }))
        this.#parameterOutputGain = this.own(this.bindParameter(namedParameter.outputGain))
        this.ownAll(
            context.registerProcessor(this),
            context.audioOutputBufferRegistry.register(adapter.address, this.#output, this.outgoing),
            context.broadcaster.broadcastFloats(adapter.spectrum, this.#spectrum, (hasSubscribers) => {
                this.#needsSpectrum = hasSubscribers
                if (!hasSubscribers) {return}
                this.#spectrum.set(this.#audioAnalyser.bins())
                this.#audioAnalyser.decay = true
            }),
            context.broadcaster.broadcastFloats(adapter.dynamicGains, this.#dynamicGainOffsets, (hasSubscribers) => {
                this.#needsDynamicGains = hasSubscribers
            })
        )
        this.readAllParameters()
    }

    get incoming(): Processor {return this}
    get outgoing(): Processor {return this}

    reset(): void {
        this.#peaks.clear()
        this.#output.clear()
        this.#biquadStages.forEach(stages => stages.forEach(pair => pair.forEach(processor => processor.reset())))
        this.#sidechainBiquads.forEach(pair => pair.forEach(processor => processor.reset()))
        this.eventInput.clear()
    }

    get uuid(): UUID.Bytes {return this.#adapter.uuid}
    get audioOutput(): AudioBuffer {return this.#output}

    setAudioSource(source: AudioBuffer): Terminable {
        this.#source = Option.wrap(source)
        return {terminate: () => this.#source = Option.None}
    }

    index(): int {return this.#adapter.indexField.getValue()}
    adapter(): AudioEffectDeviceAdapter {return this.#adapter}

    processAudio(_block: Block, fromIndex: int, toIndex: int) {
        if (this.#source.isEmpty()) {return}
        const [outL, outR] = this.#output.channels()
        const input = this.#source.unwrap()
        const hasSolo = this.#hasSolo
        let hasActive = false
        for (let i = 0; i < 8; i++) {
            if (this.#enabled[i] && (!hasSolo || this.#solo[i])) {
                hasActive = true
                break
            }
        }
        if (hasActive) {
            let [inpL, inpR] = input.channels()
            for (let i = 0; i < 8; i++) {
                if (this.#enabled[i] && (!hasSolo || this.#solo[i])) {
                    this.#processBand(i, inpL, inpR, outL, outR, fromIndex, toIndex)
                    inpL = outL
                    inpR = outR
                }
            }
        } else {
            const [inpL, inpR] = input.channels()
            for (let i = fromIndex; i < toIndex; i++) {
                outL[i] = inpL[i]
                outR[i] = inpR[i]
            }
        }
        const gain = this.#outputGainLinear
        if (gain !== 1.0) {
            for (let i = fromIndex; i < toIndex; i++) {
                outL[i] *= gain
                outR[i] *= gain
            }
        }
        this.#peaks.process(outL, outR, fromIndex, toIndex)
        if (this.#needsSpectrum) {
            this.#audioAnalyser.process(outL, outR, fromIndex, toIndex)
        }
    }

    #processBand(bandIndex: int, inpL: Float32Array, inpR: Float32Array, outL: Float32Array, outR: Float32Array, fromIndex: int, toIndex: int): void {
        const stereoMode = this.#stereoMode[bandIndex]
        const dynEnabled = this.#dynamicEnabled[bandIndex]
        let coeff = this.#biquadCoeff[bandIndex]
        if (dynEnabled) {
            const dynGainDb = this.#computeDynamicEnvelope(bandIndex, inpL, inpR, fromIndex, toIndex, stereoMode)
            if (Math.abs(dynGainDb) > 0.01) {
                this.#recomputeCoeffWithGainOffset(this.#dynCoeff, bandIndex, dynGainDb)
                coeff = this.#dynCoeff
            }
            if (this.#needsDynamicGains) {
                this.#dynamicGainOffsets[bandIndex] = dynGainDb
            }
        } else if (this.#needsDynamicGains) {
            this.#dynamicGainOffsets[bandIndex] = 0.0
        }
        const stages = this.#biquadStages[bandIndex]
        const numStages = this.#getNumStages(bandIndex)
        const filterType = this.#filterType[bandIndex]
        const isGainBased = filterType === 0 || filterType === 1 || filterType === 2
        if (isGainBased && numStages > 1) {coeff = this.#shapeCoeff[bandIndex]}
        switch (stereoMode) {
            case 0: {
                stages[0][0].process(coeff, inpL, outL, fromIndex, toIndex)
                stages[0][1].process(coeff, inpR, outR, fromIndex, toIndex)
                for (let s = 1; s < numStages; s++) {
                    stages[s][0].process(coeff, outL, outL, fromIndex, toIndex)
                    stages[s][1].process(coeff, outR, outR, fromIndex, toIndex)
                }
                break
            }
            case 1: {
                stages[0][0].process(coeff, inpL, outL, fromIndex, toIndex)
                for (let s = 1; s < numStages; s++) {stages[s][0].process(coeff, outL, outL, fromIndex, toIndex)}
                for (let i = fromIndex; i < toIndex; i++) {outR[i] = inpR[i]}
                break
            }
            case 2: {
                for (let i = fromIndex; i < toIndex; i++) {outL[i] = inpL[i]}
                stages[0][1].process(coeff, inpR, outR, fromIndex, toIndex)
                for (let s = 1; s < numStages; s++) {stages[s][1].process(coeff, outR, outR, fromIndex, toIndex)}
                break
            }
            case 3: {
                for (let i = fromIndex; i < toIndex; i++) {
                    outL[i] = (inpL[i] + inpR[i]) * 0.5
                    outR[i] = (inpL[i] - inpR[i]) * 0.5
                }
                stages[0][0].process(coeff, outL, outL, fromIndex, toIndex)
                for (let s = 1; s < numStages; s++) {stages[s][0].process(coeff, outL, outL, fromIndex, toIndex)}
                const tempR3 = outR
                for (let i = fromIndex; i < toIndex; i++) {
                    const mid = outL[i]
                    const side = tempR3[i]
                    outL[i] = mid + side
                    outR[i] = mid - side
                }
                break
            }
            case 4: {
                for (let i = fromIndex; i < toIndex; i++) {
                    outL[i] = (inpL[i] + inpR[i]) * 0.5
                    outR[i] = (inpL[i] - inpR[i]) * 0.5
                }
                stages[0][1].process(coeff, outR, outR, fromIndex, toIndex)
                for (let s = 1; s < numStages; s++) {stages[s][1].process(coeff, outR, outR, fromIndex, toIndex)}
                const tempL4 = outL
                for (let i = fromIndex; i < toIndex; i++) {
                    const mid = tempL4[i]
                    const side = outR[i]
                    outL[i] = mid + side
                    outR[i] = mid - side
                }
                break
            }
        }
    }

    #getNumStages(bandIndex: int): int {
        const filterType = this.#filterType[bandIndex]
        if (filterType === 3 || filterType === 4) {
            return SLOPE_STAGES[this.#slope[bandIndex]]
        }
        if (filterType === 0 || filterType === 1 || filterType === 2) {
            const shape = this.#shape[bandIndex]
            return Math.max(1, 1 + Math.round(shape * 7))
        }
        return 1
    }

    #updateShapeCoeff(index: int): void {
        const band = this.#bandParameters[index]
        const filterType = this.#filterType[index]
        if (filterType !== 0 && filterType !== 1 && filterType !== 2) {return}
        const numStages = this.#getNumStages(index)
        if (numStages <= 1) {return}
        const coeff = this.#shapeCoeff[index]
        const frequency = band.frequency.getValue() / sampleRate
        const stageGain = band.gain.getValue() / numStages
        const stageQ = band.q.getValue() * Math.sqrt(numStages)
        switch (filterType) {
            case 0: coeff.setPeakingParams(frequency, stageQ, stageGain); break
            case 1: coeff.setLowShelfParams(frequency, stageGain); break
            case 2: coeff.setHighShelfParams(frequency, stageGain); break
        }
    }

    #computeDynamicEnvelope(bandIndex: int, inpL: Float32Array, inpR: Float32Array, fromIndex: int, toIndex: int, stereoMode: int): number {
        const [scL, scR] = this.#sidechainBiquads[bandIndex]
        const scCoeff = this.#biquadCoeff[bandIndex]
        const detector = this.#levelDetectors[bandIndex]
        const threshold = this.#threshold[bandIndex]
        const ratio = this.#ratio[bandIndex]
        const rangeDb = this.#range[bandIndex]
        const dynBuf = this.#dynamicGainBuffer
        if (stereoMode === 0 || stereoMode === 3) {
            for (let i = fromIndex; i < toIndex; i++) {
                const scSample = scL.processFrame(scCoeff, inpL[i]) + scR.processFrame(scCoeff, inpR[i])
                dynBuf[i] = Math.abs(scSample) * 0.5
            }
        } else if (stereoMode === 1) {
            for (let i = fromIndex; i < toIndex; i++) {
                dynBuf[i] = Math.abs(scL.processFrame(scCoeff, inpL[i]))
            }
        } else if (stereoMode === 2) {
            for (let i = fromIndex; i < toIndex; i++) {
                dynBuf[i] = Math.abs(scR.processFrame(scCoeff, inpR[i]))
            }
        } else {
            for (let i = fromIndex; i < toIndex; i++) {
                const side = (inpL[i] - inpR[i]) * 0.5
                dynBuf[i] = Math.abs(scL.processFrame(scCoeff, side))
            }
        }
        detector.applyBallistics(dynBuf, fromIndex, toIndex)
        const levelDb = gainToDecibels(dynBuf[toIndex - 1])
        const overshoot = levelDb - threshold
        if (overshoot <= 0) {return 0.0}
        let gainChange = overshoot * (1.0 - 1.0 / ratio)
        if (rangeDb < 0) {
            return -Math.min(gainChange, -rangeDb)
        }
        return Math.min(gainChange, rangeDb)
    }

    #recomputeCoeffWithGainOffset(coeff: BiquadCoeff, bandIndex: int, gainOffsetDb: number): void {
        const band = this.#bandParameters[bandIndex]
        const frequency = band.frequency.getValue() / sampleRate
        const gain = band.gain.getValue() + gainOffsetDb
        const q = band.q.getValue()
        switch (this.#filterType[bandIndex]) {
            case 0: coeff.setPeakingParams(frequency, q, gain); break
            case 1: coeff.setLowShelfParams(frequency, gain); break
            case 2: coeff.setHighShelfParams(frequency, gain); break
            case 3: coeff.setLowpassParams(frequency, q); break
            case 4: coeff.setHighpassParams(frequency, q); break
            case 5: coeff.setNotchParams(frequency, q); break
            case 6: coeff.setBandpassParams(frequency, q); break
            case 7: coeff.setAllpassParams(frequency, q); break
        }
    }

    parameterChanged(parameter: AutomatableParameter): void {
        if (parameter === this.#parameterOutputGain) {
            this.#outputGainLinear = dbToGain(this.#parameterOutputGain.getValue())
            return
        }
        for (let i = 0; i < 8; i++) {
            const band = this.#bandParameters[i]
            if (parameter === band.enabled) {
                this.#enabled[i] = band.enabled.getValue()
                return
            }
            if (parameter === band.solo) {
                this.#solo[i] = band.solo.getValue()
                this.#hasSolo = this.#solo.some(value => value)
                return
            }
            if (parameter === band.filterType) {
                this.#filterType[i] = band.filterType.getValue()
                this.#updateBiquadCoeff(i)
                this.#updateShapeCoeff(i)
                return
            }
            if (parameter === band.stereoMode) {
                this.#stereoMode[i] = band.stereoMode.getValue()
                return
            }
            if (parameter === band.dynamicEnabled) {
                this.#dynamicEnabled[i] = band.dynamicEnabled.getValue()
                return
            }
            if (parameter === band.threshold) {
                this.#threshold[i] = band.threshold.getValue()
                return
            }
            if (parameter === band.ratio) {
                this.#ratio[i] = band.ratio.getValue()
                return
            }
            if (parameter === band.attack) {
                this.#levelDetectors[i].setAttack(band.attack.getValue() / 1000.0)
                return
            }
            if (parameter === band.release) {
                this.#levelDetectors[i].setRelease(band.release.getValue() / 1000.0)
                return
            }
            if (parameter === band.range) {
                this.#range[i] = band.range.getValue()
                return
            }
            if (parameter === band.slope) {
                this.#slope[i] = band.slope.getValue()
                this.#updateBiquadCoeff(i)
                return
            }
            if (parameter === band.shape) {
                this.#shape[i] = band.shape.getValue()
                this.#updateShapeCoeff(i)
                return
            }
            if (parameter === band.frequency || parameter === band.gain || parameter === band.q) {
                this.#updateBiquadCoeff(i)
                this.#updateShapeCoeff(i)
                return
            }
        }
    }

    #updateBiquadCoeff(index: int): void {
        const band = this.#bandParameters[index]
        const coeff = this.#biquadCoeff[index]
        const frequency = band.frequency.getValue() / sampleRate
        const gain = band.gain.getValue()
        const q = band.q.getValue()
        switch (this.#filterType[index]) {
            case 0: coeff.setPeakingParams(frequency, q, gain); break
            case 1: coeff.setLowShelfParams(frequency, gain); break
            case 2: coeff.setHighShelfParams(frequency, gain); break
            case 3: coeff.setLowpassParams(frequency, q); break
            case 4: coeff.setHighpassParams(frequency, q); break
            case 5: coeff.setNotchParams(frequency, q); break
            case 6: coeff.setBandpassParams(frequency, q); break
            case 7: coeff.setAllpassParams(frequency, q); break
        }
    }

    toString(): string {return `{${this.constructor.name} (${this.#id})`}
}
