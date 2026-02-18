import {Color, int, Notifier, Nullable, Observer, Subscription, Terminable} from "@opendaw/lib-std"
import {CanvasUnitPainter} from "@/ui/canvas/painter.ts"
import {AutomatableParameterFieldAdapter, SculptBandParameters} from "@opendaw/studio-adapters"
import {biquad, SLOPE_STAGES, SculptFilterType} from "./constants.ts"
import {gainToDb} from "@opendaw/lib-dsp"

export type ColorSet = {
    full: Color
    line: Color
    min: Color
    max: Color
}

export class SculptCurveRenderer implements Terminable {
    readonly #subscriptions: Subscription
    readonly #notifier: Notifier<void>
    #needsUpdate = true
    #gradient: Nullable<CanvasGradient> = null
    #curve: Nullable<Curve> = null

    constructor(readonly parameters: SculptBandParameters,
                readonly colorSet: ColorSet,
                readonly sampleRate: number) {
        this.#notifier = new Notifier<void>()
        const {enabled, frequency, gain, q, filterType, solo, slope, shape} = this.parameters
        const onChange: Observer<AutomatableParameterFieldAdapter> = () => {
            this.#needsUpdate = true
            this.#notifier.notify()
        }
        this.#subscriptions = Notifier.subscribeMany(onChange, enabled, frequency, gain, q, filterType, solo, slope, shape)
    }

    onResize(): void {
        this.#curve = null
        this.#gradient = null
        this.#needsUpdate = true
    }

    subscribe(observer: Observer<void>): Subscription {return this.#notifier.subscribe(observer)}

    update(painter: CanvasUnitPainter,
           frequencies: Float32Array,
           phaseResponse: Float32Array,
           totalResponse: Float32Array,
           dynGainOffset: number = 0.0,
           dynTotalResponse?: Float32Array): void {
        if (this.parameters.enabled.getValue()) {
            const curve = this.#curve === null || this.#needsUpdate
                ? this.#getOrCreateCurve(painter, frequencies, phaseResponse)
                : this.#curve
            this.#needsUpdate = false
            curve.magResponse.forEach((value, index) => { totalResponse[index] += value })
            const hasDynOffset = Math.abs(dynGainOffset) > 0.01
            if (dynTotalResponse !== undefined) {
                if (hasDynOffset) {
                    const dynMag = this.#computeDynResponse(frequencies, phaseResponse, dynGainOffset)
                    dynMag.forEach((value, index) => { dynTotalResponse[index] += value })
                } else {
                    curve.magResponse.forEach((value, index) => { dynTotalResponse[index] += value })
                }
            }
            const {full, line, max, min} = this.colorSet
            const context = painter.context
            context.strokeStyle = line.toString()
            if (this.#gradient === null) {
                const gradient: CanvasGradient = context.createLinearGradient(0, 0, 0, painter.actualHeight)
                gradient.addColorStop(0.0, max.toString())
                gradient.addColorStop(0.5, min.toString())
                gradient.addColorStop(1.0, max.toString())
                this.#gradient = gradient
            }
            context.fillStyle = this.#gradient
            const {strokePath, fillPath} = curve
            context.stroke(strokePath)
            context.fill(fillPath)
            if (hasDynOffset) {
                const dynMag = this.#computeDynResponse(frequencies, phaseResponse, dynGainOffset)
                const dynStroke = new Path2D()
                const dynFill = new Path2D()
                for (let x = 0; x < dynMag.length; x++) {
                    const y = painter.unitToY(dynMag[x])
                    if (x === 0) {
                        dynStroke.moveTo(x, y)
                        dynFill.moveTo(x, y)
                    } else {
                        dynStroke.lineTo(x, y)
                        dynFill.lineTo(x, y)
                    }
                }
                dynFill.lineTo(painter.actualWidth, painter.unitToY(0.0))
                dynFill.lineTo(0, painter.unitToY(0.0))
                dynFill.closePath()
                context.fillStyle = full.opacity(0.08).toString()
                context.fill(dynFill)
                context.strokeStyle = full.opacity(0.5).toString()
                context.setLineDash([3, 3])
                context.stroke(dynStroke)
                context.setLineDash([])
            }
            this.#curve = curve
        } else {
            this.#curve = null
        }
    }

    terminate(): void {
        this.#notifier.terminate()
        this.#subscriptions.terminate()
    }

    #getNumStages(): int {
        const type = this.parameters.filterType.getControlledValue()
        if (type === SculptFilterType.HighCut || type === SculptFilterType.LowCut) {
            return SLOPE_STAGES[this.parameters.slope.getControlledValue()]
        }
        if (type === SculptFilterType.Bell || type === SculptFilterType.LowShelf || type === SculptFilterType.HighShelf) {
            const shape = this.parameters.shape.getControlledValue()
            return Math.max(1, 1 + Math.round(shape * 7))
        }
        return 1
    }

    #isGainBasedType(): boolean {
        const type = this.parameters.filterType.getControlledValue()
        return type === SculptFilterType.Bell || type === SculptFilterType.LowShelf || type === SculptFilterType.HighShelf
    }

    #computeDynResponse(frequencies: Float32Array, phaseResponse: Float32Array, dynGainOffset: number): Float32Array {
        const magResponse = new Float32Array(frequencies.length)
        const {frequency, gain, q, filterType} = this.parameters
        const freq = frequency.getControlledValue() / this.sampleRate
        const gainVal = gain.getControlledValue() + dynGainOffset
        const qVal = q.getControlledValue()
        const type = filterType.getControlledValue()
        const numStages = this.#getNumStages()
        const gainBased = this.#isGainBasedType()
        const dynStageGain = gainBased && numStages > 1 ? gainVal / numStages : gainVal
        const dynStageQ = gainBased && numStages > 1 ? qVal * Math.sqrt(numStages) : qVal
        switch (type) {
            case SculptFilterType.Bell: biquad.setPeakingParams(freq, dynStageQ, dynStageGain); break
            case SculptFilterType.LowShelf: biquad.setLowShelfParams(freq, dynStageGain); break
            case SculptFilterType.HighShelf: biquad.setHighShelfParams(freq, dynStageGain); break
            case SculptFilterType.HighCut: biquad.setLowpassParams(freq, qVal); break
            case SculptFilterType.LowCut: biquad.setHighpassParams(freq, qVal); break
            case SculptFilterType.Notch: biquad.setNotchParams(freq, qVal); break
            case SculptFilterType.Bandpass: biquad.setBandpassParams(freq, qVal); break
            case SculptFilterType.Allpass: biquad.setAllpassParams(freq, qVal); break
        }
        biquad.getFrequencyResponse(frequencies, magResponse, phaseResponse)
        if (numStages > 1) {
            magResponse.forEach((value, index, array) => { array[index] = Math.pow(value, numStages) })
        }
        magResponse.forEach((value, index, array) => { array[index] = gainToDb(value) })
        return magResponse
    }

    #getOrCreateCurve(painter: CanvasUnitPainter,
                      frequencies: Float32Array,
                      phaseResponse: Float32Array): Curve {
        const magResponse = this.#curve === null || this.#curve.magResponse.length !== frequencies.length
            ? new Float32Array(frequencies.length)
            : this.#curve.magResponse
        const {frequency, gain, q, filterType} = this.parameters
        const freq = frequency.getControlledValue() / this.sampleRate
        const gainVal = gain.getControlledValue()
        const qVal = q.getControlledValue()
        const type = filterType.getControlledValue()
        const numStages = this.#getNumStages()
        const gainBased = this.#isGainBasedType()
        const stageGain = gainBased && numStages > 1 ? gainVal / numStages : gainVal
        const stageQ = gainBased && numStages > 1 ? qVal * Math.sqrt(numStages) : qVal
        switch (type) {
            case SculptFilterType.Bell:
                biquad.setPeakingParams(freq, stageQ, stageGain)
                break
            case SculptFilterType.LowShelf:
                biquad.setLowShelfParams(freq, stageGain)
                break
            case SculptFilterType.HighShelf:
                biquad.setHighShelfParams(freq, stageGain)
                break
            case SculptFilterType.HighCut:
                biquad.setLowpassParams(freq, qVal)
                break
            case SculptFilterType.LowCut:
                biquad.setHighpassParams(freq, qVal)
                break
            case SculptFilterType.Notch:
                biquad.setNotchParams(freq, qVal)
                break
            case SculptFilterType.Bandpass:
                biquad.setBandpassParams(freq, qVal)
                break
            case SculptFilterType.Allpass:
                biquad.setAllpassParams(freq, qVal)
                break
        }
        biquad.getFrequencyResponse(frequencies, magResponse, phaseResponse)
        if (numStages > 1) {
            magResponse.forEach((value, index, array) => { array[index] = Math.pow(value, numStages) })
        }
        magResponse.forEach((value, index, array) => { array[index] = gainToDb(value) })
        const strokePath = new Path2D()
        for (let x = 0; x < magResponse.length; x++) {
            const y = painter.unitToY(magResponse[x])
            if (x === 0) {strokePath.moveTo(x, y)} else {strokePath.lineTo(x, y)}
        }
        const fillPath = new Path2D()
        fillPath.addPath(strokePath)
        fillPath.lineTo(painter.actualWidth, painter.unitToY(0.0))
        fillPath.lineTo(0, painter.unitToY(0.0))
        fillPath.closePath()
        return new Curve(magResponse, strokePath, fillPath)
    }
}

class Curve {
    constructor(readonly magResponse: Float32Array,
                readonly strokePath: Path2D,
                readonly fillPath: Path2D) {}
}
