import css from "./SculptDeviceEditor.sass?inline"
import {DeviceHost, SculptDeviceBoxAdapter} from "@opendaw/studio-adapters"
import {asDefined, int, isDefined, Lifecycle, Nullable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {DeviceEditor} from "@/ui/devices/DeviceEditor.tsx"
import {Column} from "@/ui/devices/Column.tsx"
import {ParameterLabel} from "@/ui/components/ParameterLabel.tsx"
import {Checkbox} from "@/ui/components/Checkbox.tsx"
import {createCurveRenderer, plotSpectrum} from "@/ui/devices/audio-effects/Sculpt/Renderer.ts"
import {createDisplay} from "@/ui/devices/audio-effects/Sculpt/Display.tsx"
import {createInteractiveCurve} from "@/ui/devices/audio-effects/Sculpt/InteractiveCurve.ts"
import {decibelValueGuide, xAxis, yAxis, filterTypeNames, ColorSets, SculptFilterType, slopeNames} from "@/ui/devices/audio-effects/Sculpt/constants.ts"
import {RelativeUnitValueDragging} from "@/ui/wrapper/RelativeUnitValueDragging.tsx"
import {EditWrapper} from "@/ui/wrapper/EditWrapper.ts"
import {MenuItems} from "@/ui/devices/menu-items.ts"
import {LinearScale} from "@/ui/canvas/scale.ts"
import {DevicePeakMeter} from "@/ui/devices/panel/DevicePeakMeter.tsx"
import {Html} from "@opendaw/lib-dom"
import {StudioService} from "@/service/StudioService"
import {EffectFactories} from "@opendaw/studio-core"
import {Colors} from "@opendaw/studio-enums"

const className = Html.adoptStyleSheet(css, "SculptDeviceEditor")
const ems = [7 / 6, 7 / 6, 7 / 6]

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    adapter: SculptDeviceBoxAdapter
    deviceHost: DeviceHost
}

export const SculptDeviceEditor = ({adapter, service, lifecycle, deviceHost}: Construct) => {
    const {project} = service
    const curves: HTMLCanvasElement = <canvas/>
    const spectrum: HTMLCanvasElement = <canvas/>
    const interactive: HTMLCanvasElement = <canvas className="interactive"/>
    const spectrumContext = asDefined(spectrum.getContext("2d"))
    const spectrumScale = new LinearScale(-60.0, -3.0)
    const toolbar: HTMLDivElement = <div className="toolbar" style={{display: "none"}}/>
    const dynamicGains = new Float32Array(8)
    let currentSelectedIndex: Nullable<int> = null
    let dynAnimFrame: Nullable<int> = null
    const onSelectionChanged = (selectedIndex: Nullable<int>) => {
        currentSelectedIndex = selectedIndex
        if (isDefined(selectedIndex)) {
            updateToolbar(selectedIndex)
            toolbar.style.display = ""
        } else {
            toolbar.style.display = "none"
        }
    }
    const updateToolbar = (bandIndex: int) => {
        toolbar.replaceChildren(buildToolbar(bandIndex))
    }
    const paramLabel = (param: Parameters, opts?: {bipolar?: boolean}) => {
        const {editing, midiLearning} = project
        return (
            <RelativeUnitValueDragging lifecycle={lifecycle}
                                       editing={editing}
                                       parameter={param}
                                       options={opts?.bipolar ? decibelValueGuide : undefined}>
                <ParameterLabel lifecycle={lifecycle}
                                editing={editing}
                                midiLearning={midiLearning}
                                adapter={adapter}
                                parameter={param}
                                framed standalone/>
            </RelativeUnitValueDragging>
        )
    }
    const buildToolbar = (bandIndex: int) => {
        const band = adapter.namedParameter.bands[bandIndex]
        const {editing} = project
        const color = ColorSets[bandIndex]
        const enableCheckbox: Element = (
            <Checkbox lifecycle={lifecycle}
                      model={EditWrapper.forAutomatableParameter(editing, band.enabled)}
                      appearance={{activeColor: color.full}}/>
        )
        const bandLabel: HTMLDivElement = (
            <div className="band-label" style={{color: color.full.toString()}}>
                {`${bandIndex + 1}`}
            </div>
        )
        const currentFilterType = band.filterType.getValue()
        const filterBtn: HTMLButtonElement = (
            <button className="filter-cycle" style={{borderColor: color.full.opacity(0.5).toString()}}
                    title="Click to cycle, right-click for menu">
                {filterTypeNames[currentFilterType]}
            </button>
        )
        filterBtn.addEventListener("click", () => {
            const next = (band.filterType.getValue() + 1) % filterTypeNames.length
            editing.modify(() => band.filterType.setValue(next))
        })
        filterBtn.addEventListener("contextmenu", (event: MouseEvent) => {
            event.preventDefault()
            const menu = document.createElement("div")
            menu.style.cssText = `position:fixed;left:${event.clientX}px;top:${event.clientY}px;background:#1a1a2e;border:1px solid #333;border-radius:6px;padding:4px 0;z-index:9999;font-size:11px;color:#ccc;min-width:120px;box-shadow:0 4px 16px rgba(0,0,0,0.5)`
            filterTypeNames.forEach((name, typeIndex) => {
                const item = document.createElement("div")
                item.textContent = name
                const isActive = band.filterType.getValue() === typeIndex
                item.style.cssText = `padding:5px 14px;cursor:pointer;${isActive ? "color:#fff;font-weight:600" : ""}`
                item.addEventListener("mouseenter", () => item.style.background = "rgba(255,255,255,0.08)")
                item.addEventListener("mouseleave", () => item.style.background = "transparent")
                item.addEventListener("click", () => {
                    editing.modify(() => band.filterType.setValue(typeIndex))
                    menu.remove()
                })
                menu.appendChild(item)
            })
            document.body.appendChild(menu)
            const closeMenu = (evt: MouseEvent) => {
                if (!menu.contains(evt.target as Node)) {
                    menu.remove()
                    document.removeEventListener("mousedown", closeMenu)
                }
            }
            setTimeout(() => document.addEventListener("mousedown", closeMenu), 0)
        })
        const isCutFilter = currentFilterType === SculptFilterType.HighCut || currentFilterType === SculptFilterType.LowCut
        const currentSlope = band.slope.getValue()
        const slopeBtn: Nullable<HTMLButtonElement> = isCutFilter ? (
            <button className="slope-btn" style={{borderColor: color.full.opacity(0.3).toString()}}
                    title="Click to cycle slope">
                {slopeNames[currentSlope]} dB/oct
            </button>
        ) : null
        if (isDefined(slopeBtn)) {
            slopeBtn.addEventListener("click", () => {
                const next = (band.slope.getValue() + 1) % slopeNames.length
                editing.modify(() => band.slope.setValue(next))
            })
        }
        const isGainBased = currentFilterType === SculptFilterType.Bell || currentFilterType === SculptFilterType.LowShelf || currentFilterType === SculptFilterType.HighShelf
        const shapeLabel: Nullable<Element> = isGainBased ? paramLabel(band.shape) : null
        const stereoMode = band.stereoMode.getValue()
        const stereoGroupBtns: HTMLDivElement = <div className="stereo-group"/>
        const stBtn: HTMLButtonElement = (
            <button className={`stereo-btn${stereoMode === 0 ? " active" : ""}`}>ST</button>
        )
        stBtn.addEventListener("click", () => editing.modify(() => band.stereoMode.setValue(0)))
        const lrLabel = stereoMode === 2 ? "R" : stereoMode === 1 ? "L" : "L/R"
        const lrBtn: HTMLButtonElement = (
            <button className={`stereo-btn${stereoMode === 1 || stereoMode === 2 ? " active" : ""}`}>{lrLabel}</button>
        )
        lrBtn.addEventListener("click", () => {
            const current = band.stereoMode.getValue()
            if (current === 1) {editing.modify(() => band.stereoMode.setValue(2))}
            else if (current === 2) {editing.modify(() => band.stereoMode.setValue(1))}
            else {editing.modify(() => band.stereoMode.setValue(1))}
        })
        const msLabel = stereoMode === 4 ? "S" : stereoMode === 3 ? "M" : "M/S"
        const msBtn: HTMLButtonElement = (
            <button className={`stereo-btn${stereoMode === 3 || stereoMode === 4 ? " active" : ""}`}>{msLabel}</button>
        )
        msBtn.addEventListener("click", () => {
            const current = band.stereoMode.getValue()
            if (current === 3) {editing.modify(() => band.stereoMode.setValue(4))}
            else if (current === 4) {editing.modify(() => band.stereoMode.setValue(3))}
            else {editing.modify(() => band.stereoMode.setValue(3))}
        })
        stereoGroupBtns.appendChild(stBtn)
        stereoGroupBtns.appendChild(lrBtn)
        stereoGroupBtns.appendChild(msBtn)
        const channelPreview = buildChannelPreview(stereoMode, color.full.toString())
        const paramSection: HTMLDivElement = (
            <div className="param-labels">
                {paramLabel(band.frequency)}
                {paramLabel(band.gain, {bipolar: true})}
                {paramLabel(band.q)}
            </div>
        )
        const dynEnabled = band.dynamicEnabled.getValue()
        const dynToggle: HTMLButtonElement = (
            <button className={`dyn-toggle${dynEnabled ? " active" : ""}`}>DYN</button>
        )
        dynToggle.addEventListener("click", () => editing.modify(() => band.dynamicEnabled.setValue(!dynEnabled)))
        const removeBtn: HTMLButtonElement = (
            <button className="remove-btn" title="Remove band">✕</button>
        )
        removeBtn.addEventListener("click", () => {
            editing.modify(() => band.enabled.setValue(false))
            onSelectionChanged(null)
        })
        return (
            <div className="toolbar-rows">
                <div className="toolbar-row">
                    {enableCheckbox}
                    {bandLabel}
                    {filterBtn}
                    {slopeBtn}
                    {shapeLabel}
                    <div className="separator"/>
                    {stereoGroupBtns}
                    {channelPreview}
                    <div className="separator"/>
                    {paramSection}
                    <div className="toolbar-spacer"/>
                    {dynToggle}
                    {removeBtn}
                </div>
                {dynEnabled ? (
                    <div className="toolbar-row dyn-row">
                        <div className="dyn-label">DYN</div>
                        {paramLabel(band.threshold, {bipolar: false})}
                        {paramLabel(band.ratio)}
                        {paramLabel(band.attack)}
                        {paramLabel(band.release)}
                        {paramLabel(band.range, {bipolar: true})}
                    </div>
                ) : null}
            </div>
        )
    }
    const buildChannelPreview = (stereoMode: int, colorStr: string): HTMLDivElement => {
        const preview: HTMLDivElement = <div className="channel-preview"/>
        if (stereoMode === 0) {return preview}
        const lBar: HTMLDivElement = <div className="ch-bar"/>
        const rBar: HTMLDivElement = <div className="ch-bar"/>
        const lLabel: HTMLSpanElement = <span className="ch-label">{stereoMode <= 2 ? "L" : "M"}</span>
        const rLabel: HTMLSpanElement = <span className="ch-label">{stereoMode <= 2 ? "R" : "S"}</span>
        const activeColor = colorStr
        const dimColor = "rgba(255,255,255,0.12)"
        lBar.style.background = (stereoMode === 1 || stereoMode === 3) ? activeColor : dimColor
        rBar.style.background = (stereoMode === 2 || stereoMode === 4) ? activeColor : dimColor
        preview.appendChild(<div className="ch-col">{lBar}{lLabel}</div>)
        preview.appendChild(<div className="ch-col">{rBar}{rLabel}</div>)
        return preview
    }
    lifecycle.ownAll(
        createCurveRenderer(curves, xAxis, yAxis, adapter, dynamicGains),
        project.liveStreamReceiver.subscribeFloats(adapter.spectrum,
            values => plotSpectrum(spectrumContext, xAxis, spectrumScale, values, project.engine.sampleRate)),
        project.liveStreamReceiver.subscribeFloats(adapter.dynamicGains, values => {
            dynamicGains.set(values)
        }),
        createInteractiveCurve(interactive, adapter, project.editing, onSelectionChanged))
    const startDynAnimation = () => {
        const hasDyn = adapter.namedParameter.bands.some(band => band.dynamicEnabled.getValue())
        if (hasDyn) {
            curves.dispatchEvent(new Event("dynupdate"))
            interactive.dispatchEvent(new Event("dynupdate"))
        }
        dynAnimFrame = requestAnimationFrame(startDynAnimation)
    }
    dynAnimFrame = requestAnimationFrame(startDynAnimation)
    lifecycle.own({terminate: () => {if (isDefined(dynAnimFrame)) {cancelAnimationFrame(dynAnimFrame)}}})
    const subscribeToolbarUpdates = () => {
        const {bands} = adapter.namedParameter
        for (const band of bands) {
            for (const param of [band.filterType, band.stereoMode, band.dynamicEnabled, band.enabled, band.slope, band.shape] as const) {
                lifecycle.own(param.subscribe(() => {
                    if (isDefined(currentSelectedIndex)) {updateToolbar(currentSelectedIndex)}
                }))
            }
        }
    }
    subscribeToolbarUpdates()
    const grid: SVGSVGElement = <svg/>
    lifecycle.own(createDisplay(xAxis, yAxis, grid))
    const {editing, midiLearning} = project
    const {outputGain} = adapter.namedParameter
    return (
        <DeviceEditor lifecycle={lifecycle}
                      project={project}
                      adapter={adapter}
                      populateMenu={parent => MenuItems.forEffectDevice(parent, service, deviceHost, adapter)}
                      populateControls={() => (
                          <div className={className}>
                              <div className="display" style={{gridArea: [1, 1, 3, -1].join("/")}}>
                                  {grid}
                                  {spectrum}
                                  {curves}
                                  {interactive}
                              </div>
                              {toolbar}
                              <Column ems={ems} space={0} color={Colors.cream}>
                                  <RelativeUnitValueDragging lifecycle={lifecycle}
                                                             editing={editing}
                                                             parameter={outputGain}
                                                             options={decibelValueGuide}>
                                      <ParameterLabel lifecycle={lifecycle}
                                                      editing={editing}
                                                      midiLearning={midiLearning}
                                                      adapter={adapter}
                                                      parameter={outputGain}
                                                      framed standalone/>
                                  </RelativeUnitValueDragging>
                              </Column>
                          </div>
                      )}
                      populateMeter={() => (
                          <DevicePeakMeter lifecycle={lifecycle}
                                           receiver={project.liveStreamReceiver}
                                           address={adapter.address}/>
                      )}
                      icon={EffectFactories.AudioNamed.Sculpt.defaultIcon}/>
    )
}

type Parameters = import("@opendaw/studio-adapters").AutomatableParameterFieldAdapter
