import {LinearScale, LogScale} from "@/ui/canvas/scale.ts"
import {BiquadCoeff} from "@opendaw/lib-dsp"
import {Arrays, Color, ValueGuide, ValueMapping} from "@opendaw/lib-std"
import {ColorSet} from "./Curves.ts"
import {IconSymbol} from "@opendaw/studio-enums"

export const ems = [7 / 6, 7 / 6, 7 / 6]
export const xAxis = new LogScale(20.0, 20_000.0)
export const yAxis = new LinearScale(-33, +33)
export const curveSampleRate = 96_000

export const SculptFilterType = {
    Bell: 0,
    LowShelf: 1,
    HighShelf: 2,
    HighCut: 3,
    LowCut: 4,
    Notch: 5,
    Bandpass: 6,
    Allpass: 7
} as const

export const filterTypeNames = ["Bell", "Low Shelf", "High Shelf", "High Cut", "Low Cut", "Notch", "Bandpass", "Allpass"] as const

export const symbols = [
    IconSymbol.Peak, IconSymbol.LowShelf, IconSymbol.HighShelf,
    IconSymbol.LowPass, IconSymbol.HighPass,
    IconSymbol.Peak, IconSymbol.Peak, IconSymbol.Peak
]

const hue = ValueMapping.linear(10.0, 330.0)
export const ColorSets: ReadonlyArray<ColorSet> = Arrays.create(index => {
    const color = new Color(hue.y(index / 7), 90, 66)
    return {
        full: color,
        line: color.opacity(0.08),
        min: color.opacity(0.01),
        max: color.opacity(0.30)
    }
}, 8)

export const biquad = new BiquadCoeff()
export const verticalUnits = [
    20, 50, 100, 200, 500, 1_000, 2_000, 5_000, 10_000, 20_000] as const
export const horizontalUnits = [-30, -24, -18, -12, -6, 0, 6, 12, 18, 24, 30]
export const decibelValueGuide: ValueGuide.Options = {
    snap: {
        snapLength: 8,
        threshold: 0.5
    }
}
export const filterTypeValueGuide: ValueGuide.Options = {
    trackLength: 32
}

export const SculptStereoMode = {
    Stereo: 0,
    Left: 1,
    Right: 2,
    Mid: 3,
    Side: 4
} as const

export const stereoModeNames = ["Stereo", "L", "R", "M", "S"] as const
export const slopeNames = ["12", "24", "48", "96"] as const
export const SLOPE_STAGES = [1, 2, 4, 8] as const
