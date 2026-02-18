import {RevampDeviceBox, SculptDeviceBox} from "@opendaw/studio-boxes"
import {INVERSE_SQRT_2} from "@opendaw/lib-std"

export namespace EffectParameterDefaults {
    export const defaultSculptDeviceBox = (box: SculptDeviceBox) => {
        box.label.setValue("Sculpt")
        const bands = [box.band0, box.band1, box.band2, box.band3, box.band4, box.band5, box.band6, box.band7]
        bands.forEach(band => {
            band.enabled.setInitValue(false)
            band.frequency.setInitValue(1000.0)
            band.gain.setInitValue(0.0)
            band.q.setInitValue(Math.SQRT1_2)
            band.filterType.setInitValue(0)
            band.solo.setInitValue(false)
            band.stereoMode.setInitValue(0)
            band.dynamicEnabled.setInitValue(false)
            band.threshold.setInitValue(-20.0)
            band.ratio.setInitValue(2.0)
            band.attack.setInitValue(10.0)
            band.release.setInitValue(100.0)
            band.range.setInitValue(-12.0)
            band.slope.setInitValue(0)
            band.shape.setInitValue(0)
        })
        box.band0.enabled.setInitValue(true)
        box.band0.frequency.setInitValue(200.0)
        box.band1.enabled.setInitValue(true)
        box.band1.frequency.setInitValue(2000.0)
        box.outputGain.setInitValue(0.0)
    }
    export const defaultRevampDeviceBox = (box: RevampDeviceBox) => {
        box.label.setValue("Revamp")
        box.highPass.frequency.setInitValue(40.0)
        box.highPass.order.setInitValue(1)
        box.highPass.q.setInitValue(Math.SQRT1_2)
        box.highPass.enabled.setInitValue(true)
        box.lowShelf.frequency.setInitValue(80.0)
        box.lowShelf.gain.setInitValue(6)
        box.lowBell.frequency.setInitValue(120.0)
        box.lowBell.gain.setInitValue(6)
        box.lowBell.q.setInitValue(INVERSE_SQRT_2)
        box.midBell.frequency.setInitValue(640.0)
        box.midBell.q.setInitValue(INVERSE_SQRT_2)
        box.midBell.gain.setInitValue(6)
        box.highBell.frequency.setInitValue(3600.0)
        box.highBell.q.setInitValue(INVERSE_SQRT_2)
        box.highBell.gain.setInitValue(6)
        box.highShelf.frequency.setInitValue(10000.0)
        box.highShelf.gain.setInitValue(6)
        box.lowPass.frequency.setInitValue(15000.0)
        box.lowPass.order.setInitValue(1)
        box.lowPass.q.setInitValue(Math.SQRT1_2)
    }
}