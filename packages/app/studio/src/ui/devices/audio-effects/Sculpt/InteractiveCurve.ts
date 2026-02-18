import {int, isDefined, Notifier, Nullable, Observer, Subscription, Terminable} from "@opendaw/lib-std"
import {BoxEditing} from "@opendaw/lib-box"
import {SculptDeviceBoxAdapter, SculptBandParameters, AutomatableParameterFieldAdapter} from "@opendaw/studio-adapters"
import {ColorSets, SculptFilterType, filterTypeNames, stereoModeNames, slopeNames, xAxis, yAxis} from "./constants.ts"
import {Html} from "@opendaw/lib-dom"

const NODE_RADIUS = 6
const NODE_HIT_RADIUS = 12
const SELECTED_OUTER_RADIUS = 10
const HANDLE_SIZE = 5
const HANDLE_HIT_RADIUS = 8

type BandNode = {
    index: int
    params: SculptBandParameters
    x: number
    y: number
}

type DynHandle = {
    index: int
    params: SculptBandParameters
    x: number
    y: number
}

type DragMode = "node" | "dynHandle"

export type SelectionCallback = (selectedIndex: Nullable<int>) => void

export const createInteractiveCurve = (
    canvas: HTMLCanvasElement,
    adapter: SculptDeviceBoxAdapter,
    editing: BoxEditing,
    onSelectionChanged?: SelectionCallback
): Terminable => {
    const {bands} = adapter.namedParameter
    let draggingIndex: Nullable<int> = null
    let dragMode: DragMode = "node"
    let selectedIndex: Nullable<int> = null
    let hoveredIndex: Nullable<int> = null
    let hoveredDynHandle: Nullable<int> = null
    let width = 0
    let height = 0
    const setSelectedIndex = (index: Nullable<int>) => {
        if (selectedIndex === index) {return}
        selectedIndex = index
        onSelectionChanged?.(selectedIndex)
        scheduleRedraw()
    }
    const freqToX = (freq: number): number => xAxis.unitToNorm(freq) * width
    const gainToY = (gain: number): number => (1.0 - yAxis.unitToNorm(gain)) * height
    const xToFreq = (px: number): number => xAxis.normToUnit(px / width)
    const yToGain = (py: number): number => yAxis.normToUnit(1.0 - py / height)
    const getActiveNodes = (): Array<BandNode> => {
        const nodes: Array<BandNode> = []
        for (let index = 0; index < 8; index++) {
            const params = bands[index]
            if (params.enabled.getValue()) {
                nodes.push({
                    index,
                    params,
                    x: freqToX(params.frequency.getValue()),
                    y: gainToY(params.gain.getValue())
                })
            }
        }
        return nodes
    }
    const getDynHandles = (): Array<DynHandle> => {
        const handles: Array<DynHandle> = []
        for (let index = 0; index < 8; index++) {
            const params = bands[index]
            if (params.enabled.getValue() && params.dynamicEnabled.getValue()) {
                const gain = params.gain.getValue()
                const range = params.range.getValue()
                handles.push({
                    index,
                    params,
                    x: freqToX(params.frequency.getValue()),
                    y: gainToY(gain + range)
                })
            }
        }
        return handles
    }
    const findDynHandleAt = (px: number, py: number): Nullable<DynHandle> => {
        const handles = getDynHandles()
        for (const handle of handles) {
            const dx = handle.x - px
            const dy = handle.y - py
            if (dx * dx + dy * dy <= HANDLE_HIT_RADIUS * HANDLE_HIT_RADIUS) {
                return handle
            }
        }
        return null
    }
    const findNodeAt = (px: number, py: number): Nullable<BandNode> => {
        const nodes = getActiveNodes()
        for (const node of nodes) {
            const dx = node.x - px
            const dy = node.y - py
            if (dx * dx + dy * dy <= NODE_HIT_RADIUS * NODE_HIT_RADIUS) {
                return node
            }
        }
        return null
    }
    const findFirstDisabledBand = (): Nullable<int> => {
        for (let index = 0; index < 8; index++) {
            if (!bands[index].enabled.getValue()) {return index}
        }
        return null
    }
    const drawTriangle = (ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, pointUp: boolean) => {
        const h = size * 0.866
        ctx.beginPath()
        if (pointUp) {
            ctx.moveTo(cx, cy - h * 0.67)
            ctx.lineTo(cx - size * 0.5, cy + h * 0.33)
            ctx.lineTo(cx + size * 0.5, cy + h * 0.33)
        } else {
            ctx.moveTo(cx, cy + h * 0.67)
            ctx.lineTo(cx - size * 0.5, cy - h * 0.33)
            ctx.lineTo(cx + size * 0.5, cy - h * 0.33)
        }
        ctx.closePath()
    }
    const drawFilterIcon = (ctx: CanvasRenderingContext2D, type: int, cx: number, cy: number, radius: number) => {
        const r = radius * 0.6
        ctx.beginPath()
        ctx.strokeStyle = "rgba(255,255,255,0.85)"
        ctx.lineWidth = 1.2
        ctx.lineCap = "round"
        ctx.lineJoin = "round"
        switch (type) {
            case SculptFilterType.Bell: {
                ctx.moveTo(cx - r, cy)
                ctx.quadraticCurveTo(cx - r * 0.4, cy, cx - r * 0.2, cy - r * 0.7)
                ctx.quadraticCurveTo(cx, cy - r * 1.2, cx + r * 0.2, cy - r * 0.7)
                ctx.quadraticCurveTo(cx + r * 0.4, cy, cx + r, cy)
                break
            }
            case SculptFilterType.LowShelf: {
                ctx.moveTo(cx - r, cy - r * 0.5)
                ctx.lineTo(cx - r * 0.3, cy - r * 0.5)
                ctx.quadraticCurveTo(cx, cy - r * 0.3, cx + r * 0.3, cy + r * 0.3)
                ctx.lineTo(cx + r, cy + r * 0.3)
                break
            }
            case SculptFilterType.HighShelf: {
                ctx.moveTo(cx - r, cy + r * 0.3)
                ctx.lineTo(cx - r * 0.3, cy + r * 0.3)
                ctx.quadraticCurveTo(cx, cy + r * 0.1, cx + r * 0.3, cy - r * 0.5)
                ctx.lineTo(cx + r, cy - r * 0.5)
                break
            }
            case SculptFilterType.HighCut: {
                ctx.moveTo(cx - r, cy)
                ctx.lineTo(cx - r * 0.2, cy)
                ctx.lineTo(cx + r * 0.2, cy - r * 0.2)
                ctx.lineTo(cx + r, cy + r * 0.8)
                break
            }
            case SculptFilterType.LowCut: {
                ctx.moveTo(cx - r, cy + r * 0.8)
                ctx.lineTo(cx - r * 0.2, cy - r * 0.2)
                ctx.lineTo(cx + r * 0.2, cy)
                ctx.lineTo(cx + r, cy)
                break
            }
            case SculptFilterType.Notch: {
                ctx.moveTo(cx - r, cy)
                ctx.lineTo(cx - r * 0.3, cy)
                ctx.lineTo(cx - r * 0.15, cy + r * 0.7)
                ctx.lineTo(cx + r * 0.15, cy + r * 0.7)
                ctx.lineTo(cx + r * 0.3, cy)
                ctx.lineTo(cx + r, cy)
                break
            }
            case SculptFilterType.Bandpass: {
                ctx.moveTo(cx - r, cy + r * 0.4)
                ctx.lineTo(cx - r * 0.3, cy + r * 0.4)
                ctx.quadraticCurveTo(cx, cy + r * 0.2, cx, cy - r * 0.5)
                ctx.quadraticCurveTo(cx, cy + r * 0.2, cx + r * 0.3, cy + r * 0.4)
                ctx.lineTo(cx + r, cy + r * 0.4)
                break
            }
            case SculptFilterType.Allpass: {
                ctx.moveTo(cx - r, cy)
                ctx.bezierCurveTo(cx - r * 0.3, cy - r * 0.6, cx + r * 0.3, cy + r * 0.6, cx + r, cy)
                break
            }
        }
        ctx.stroke()
    }
    const drawNodes = () => {
        const ctx = canvas.getContext("2d")
        if (!isDefined(ctx)) {return}
        const clientW = canvas.clientWidth
        const clientH = canvas.clientHeight
        if (clientW === 0 || clientH === 0) {return}
        const dpr = devicePixelRatio
        const newW = Math.round(clientW * dpr)
        const newH = Math.round(clientH * dpr)
        if (canvas.width !== newW || canvas.height !== newH) {
            canvas.width = newW
            canvas.height = newH
        }
        width = clientW
        height = clientH
        ctx.clearRect(0, 0, newW, newH)
        ctx.save()
        ctx.scale(dpr, dpr)
        const nodes = getActiveNodes()
        const dynHandles = getDynHandles()
        for (const handle of dynHandles) {
            const nodeY = gainToY(handle.params.gain.getValue())
            const color = ColorSets[handle.index]
            ctx.beginPath()
            ctx.setLineDash([2, 3])
            ctx.moveTo(handle.x, nodeY)
            ctx.lineTo(handle.x, handle.y)
            ctx.strokeStyle = color.full.opacity(0.3).toString()
            ctx.lineWidth = 1
            ctx.stroke()
            ctx.setLineDash([])
            const isHoveredHandle = handle.index === hoveredDynHandle
            const pointUp = handle.y < nodeY
            drawTriangle(ctx, handle.x, handle.y, isHoveredHandle ? HANDLE_SIZE + 2 : HANDLE_SIZE, pointUp)
            ctx.fillStyle = isHoveredHandle
                ? "rgba(79,195,247,0.9)"
                : color.full.opacity(0.6).toString()
            ctx.fill()
            ctx.strokeStyle = "rgba(79,195,247,0.6)"
            ctx.lineWidth = 1
            ctx.stroke()
        }
        for (const node of nodes) {
            const color = ColorSets[node.index]
            const isSelected = node.index === selectedIndex
            const isHovered = node.index === hoveredIndex
            if (isSelected) {
                ctx.beginPath()
                ctx.arc(node.x, node.y, SELECTED_OUTER_RADIUS, 0, Math.PI * 2)
                ctx.lineWidth = 1.5
                ctx.strokeStyle = color.full.opacity(0.6).toString()
                ctx.stroke()
            }
            ctx.beginPath()
            ctx.arc(node.x, node.y, NODE_RADIUS, 0, Math.PI * 2)
            const fillOpacity = isSelected ? 1.0 : isHovered ? 0.9 : 0.7
            ctx.fillStyle = color.full.opacity(fillOpacity).toString()
            ctx.fill()
            ctx.lineWidth = isSelected ? 2 : 1
            ctx.strokeStyle = isSelected ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.5)"
            ctx.stroke()
            const filterType = node.params.filterType.getValue()
            drawFilterIcon(ctx, filterType, node.x, node.y, NODE_RADIUS)
            const stereoMode = node.params.stereoMode.getValue()
            if (stereoMode > 0) {
                const badgeX = node.x + NODE_RADIUS + 2
                const badgeY = node.y - NODE_RADIUS - 2
                ctx.fillStyle = "rgba(255,255,255,0.7)"
                ctx.font = "bold 7px sans-serif"
                ctx.textAlign = "center"
                ctx.textBaseline = "middle"
                ctx.fillText(stereoModeNames[stereoMode], badgeX, badgeY)
            }
            if (filterType === SculptFilterType.HighCut || filterType === SculptFilterType.LowCut) {
                const slopeVal = node.params.slope.getValue()
                if (slopeVal > 0) {
                    const badgeX = node.x - NODE_RADIUS - 2
                    const badgeY = node.y - NODE_RADIUS - 2
                    ctx.fillStyle = color.full.opacity(0.8).toString()
                    ctx.font = "bold 7px sans-serif"
                    ctx.textAlign = "center"
                    ctx.textBaseline = "middle"
                    ctx.fillText(slopeNames[slopeVal], badgeX, badgeY)
                }
            }
        }
        ctx.restore()
    }
    const scheduleRedraw = () => requestAnimationFrame(drawNodes)
    const onChange: Observer<AutomatableParameterFieldAdapter> = () => scheduleRedraw()
    const subscriptions: Array<Subscription> = []
    for (const band of bands) {
        subscriptions.push(Notifier.subscribeMany(onChange,
            band.enabled, band.frequency, band.gain, band.q, band.filterType,
            band.solo, band.stereoMode, band.dynamicEnabled, band.range, band.slope, band.shape))
    }
    const resizeTerminable = Html.watchResize(canvas, scheduleRedraw)
    const onDynUpdate = () => drawNodes()
    canvas.addEventListener("dynupdate", onDynUpdate)
    const onMouseDown = (event: MouseEvent) => {
        if (event.button === 2) {return}
        const rect = canvas.getBoundingClientRect()
        const px = event.clientX - rect.left
        const py = event.clientY - rect.top
        const dynHandle = findDynHandleAt(px, py)
        if (isDefined(dynHandle)) {
            draggingIndex = dynHandle.index
            dragMode = "dynHandle"
            setSelectedIndex(dynHandle.index)
            canvas.style.cursor = "ns-resize"
            return
        }
        const node = findNodeAt(px, py)
        if (isDefined(node)) {
            draggingIndex = node.index
            dragMode = "node"
            setSelectedIndex(node.index)
            canvas.style.cursor = "grabbing"
        } else {
            const bandIndex = findFirstDisabledBand()
            if (isDefined(bandIndex)) {
                const params = bands[bandIndex]
                editing.modify(() => {
                    params.enabled.setValue(true)
                    params.frequency.setValue(xToFreq(px))
                    params.gain.setValue(yToGain(py))
                    params.filterType.setValue(SculptFilterType.Bell)
                })
                setSelectedIndex(bandIndex)
            }
        }
    }
    const onMouseMove = (event: MouseEvent) => {
        if (isDefined(draggingIndex)) {
            const rect = canvas.getBoundingClientRect()
            const px = event.clientX - rect.left
            const py = event.clientY - rect.top
            const params = bands[draggingIndex]
            if (dragMode === "dynHandle") {
                const targetGain = yToGain(py)
                const baseGain = params.gain.getValue()
                const newRange = Math.max(-30, Math.min(30, targetGain - baseGain))
                editing.modify(() => params.range.setValue(newRange), false)
            } else {
                editing.modify(() => {
                    params.frequency.setValue(xToFreq(px))
                    params.gain.setValue(yToGain(py))
                }, false)
            }
        } else {
            const rect = canvas.getBoundingClientRect()
            const px = event.clientX - rect.left
            const py = event.clientY - rect.top
            const dynHandle = findDynHandleAt(px, py)
            const newHoveredDyn = isDefined(dynHandle) ? dynHandle.index : null
            if (newHoveredDyn !== hoveredDynHandle) {
                hoveredDynHandle = newHoveredDyn
                scheduleRedraw()
            }
            if (isDefined(dynHandle)) {
                canvas.style.cursor = "ns-resize"
                if (hoveredIndex !== null) {
                    hoveredIndex = null
                    scheduleRedraw()
                }
                return
            }
            const node = findNodeAt(px, py)
            const newHovered = isDefined(node) ? node.index : null
            if (newHovered !== hoveredIndex) {
                hoveredIndex = newHovered
                scheduleRedraw()
            }
            canvas.style.cursor = isDefined(node) ? "grab" : "crosshair"
        }
    }
    const onMouseUp = () => {
        if (isDefined(draggingIndex)) {
            draggingIndex = null
            dragMode = "node"
            canvas.style.cursor = "crosshair"
        }
    }
    const onWheel = (event: WheelEvent) => {
        const rect = canvas.getBoundingClientRect()
        const px = event.clientX - rect.left
        const py = event.clientY - rect.top
        const node = findNodeAt(px, py)
        if (isDefined(node)) {
            event.preventDefault()
            const hasHorizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY)
            if (hasHorizontal) {
                const nodeFilterType = node.params.filterType.getValue()
                const isCut = nodeFilterType === SculptFilterType.HighCut || nodeFilterType === SculptFilterType.LowCut
                const isGainBased = nodeFilterType === SculptFilterType.Bell || nodeFilterType === SculptFilterType.LowShelf || nodeFilterType === SculptFilterType.HighShelf
                if (isCut) {
                    const current = node.params.slope.getValue()
                    const next = event.deltaX > 0 ? Math.min(current + 1, slopeNames.length - 1) : Math.max(current - 1, 0)
                    if (next !== current) {editing.modify(() => node.params.slope.setValue(next), false)}
                } else if (isGainBased) {
                    const current = node.params.shape.getValue()
                    const delta = event.deltaX > 0 ? 0.05 : -0.05
                    const next = Math.max(0, Math.min(1, current + delta))
                    if (next !== current) {editing.modify(() => node.params.shape.setValue(next), false)}
                }
            } else {
                const currentQ = node.params.q.getValue()
                const factor = event.deltaY > 0 ? 0.85 : 1.18
                editing.modify(() => node.params.q.setValue(currentQ * factor), false)
            }
        }
    }
    const onContextMenu = (event: MouseEvent) => {
        event.preventDefault()
        const rect = canvas.getBoundingClientRect()
        const px = event.clientX - rect.left
        const py = event.clientY - rect.top
        const node = findNodeAt(px, py)
        if (!isDefined(node)) {return}
        setSelectedIndex(node.index)
        const menu = document.createElement("div")
        menu.style.cssText = `position:fixed;left:${event.clientX}px;top:${event.clientY}px;background:#1a1a2e;border:1px solid #333;border-radius:6px;padding:4px 0;z-index:9999;font-size:11px;color:#ccc;min-width:140px;box-shadow:0 4px 16px rgba(0,0,0,0.5)`
        const addItem = (label: string, action: () => void, active = false) => {
            const item = document.createElement("div")
            item.textContent = label
            item.style.cssText = `padding:5px 14px;cursor:pointer;${active ? "color:#fff;font-weight:600" : ""}`
            item.addEventListener("mouseenter", () => item.style.background = "rgba(255,255,255,0.08)")
            item.addEventListener("mouseleave", () => item.style.background = "transparent")
            item.addEventListener("click", () => {
                action()
                menu.remove()
            })
            menu.appendChild(item)
        }
        const separator = () => {
            const sep = document.createElement("div")
            sep.style.cssText = "height:1px;background:rgba(255,255,255,0.08);margin:3px 0"
            menu.appendChild(sep)
        }
        const currentType = node.params.filterType.getValue()
        filterTypeNames.forEach((name, typeIndex) => {
            addItem(name, () => editing.modify(() => node.params.filterType.setValue(typeIndex)), currentType === typeIndex)
        })
        const ctxFilterType = node.params.filterType.getValue()
        if (ctxFilterType === SculptFilterType.HighCut || ctxFilterType === SculptFilterType.LowCut) {
            separator()
            const currentSlope = node.params.slope.getValue()
            slopeNames.forEach((name, slopeIdx) => {
                addItem(`${name} dB/oct`, () => editing.modify(() => node.params.slope.setValue(slopeIdx)), currentSlope === slopeIdx)
            })
        }
        separator()
        const dynOn = node.params.dynamicEnabled.getValue()
        addItem(dynOn ? "Disable Dynamic" : "Enable Dynamic", () => editing.modify(() => node.params.dynamicEnabled.setValue(!dynOn)))
        const isSoloed = node.params.solo.getValue()
        addItem(isSoloed ? "Unsolo" : "Solo", () => editing.modify(() => node.params.solo.setValue(!isSoloed)))
        separator()
        addItem("Remove Band", () => {
            editing.modify(() => node.params.enabled.setValue(false))
            if (selectedIndex === node.index) {setSelectedIndex(null)}
        })
        document.body.appendChild(menu)
        const closeMenu = (evt: MouseEvent) => {
            if (!menu.contains(evt.target as Node)) {
                menu.remove()
                document.removeEventListener("mousedown", closeMenu)
            }
        }
        setTimeout(() => document.addEventListener("mousedown", closeMenu), 0)
    }
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {setSelectedIndex(null)}
    }
    document.addEventListener("keydown", onKeyDown)
    canvas.addEventListener("mousedown", onMouseDown)
    canvas.addEventListener("mousemove", onMouseMove)
    canvas.addEventListener("mouseup", onMouseUp)
    window.addEventListener("mouseup", onMouseUp)
    canvas.addEventListener("wheel", onWheel, {passive: false})
    canvas.addEventListener("contextmenu", onContextMenu)
    scheduleRedraw()
    return {
        terminate: () => {
            canvas.removeEventListener("mousedown", onMouseDown)
            canvas.removeEventListener("mousemove", onMouseMove)
            canvas.removeEventListener("mouseup", onMouseUp)
            window.removeEventListener("mouseup", onMouseUp)
            canvas.removeEventListener("wheel", onWheel)
            canvas.removeEventListener("contextmenu", onContextMenu)
            canvas.removeEventListener("dynupdate", onDynUpdate)
            document.removeEventListener("keydown", onKeyDown)
            subscriptions.forEach(sub => sub.terminate())
            resizeTerminable.terminate()
            draggingIndex = null
            selectedIndex = null
        }
    }
}
