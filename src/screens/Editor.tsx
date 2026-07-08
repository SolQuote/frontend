import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useApp } from '../state'
import { Chip, CheckCircle, ConfirmBtn, OBSTRUCTION_META, PrimaryBtn, Toggle } from '../components/ui'
import {
  AttributionLabel, CanvasBackdrop, DimPill, DrawingBackdrop, HatchDefs, ImageryLayer, ZoomControls,
  PX_PER_M, edgeMidpoints, faceSwatch, faceTint, modelBounds, pointsAttr, toPx, useMapCamera,
} from '../components/canvas'
import type { Obstruction, ObstructionType, Point, RoofFace, RoofModel } from '../types'

const PITCH_PRESETS: Record<string, number> = { flat: 2, low: 10, standard: 22, steep: 35 }

const OBSTRUCTION_SIZES: Record<ObstructionType, [number, number]> = {
  chimney: [1.17, 0.82], vent: [0.7, 0.7], skylight: [1.03, 0.75], ac_unit: [0.9, 0.9],
}

const TOOLS = [
  { id: 'select', glyph: '➤', tip: 'Select & move — drag the roof; Alt-drag moves one section' },
  { id: 'pan', glyph: '✥', tip: 'Align photo — slide the imagery until your roof sits under the outline' },
  { id: 'draw', glyph: '⬠', tip: 'Draw a roof section — click corners, close the shape' },
  { id: 'obstr', glyph: '▦', tip: 'Add obstruction — chimney, vent, skylight, AC' },
  { id: 'wand', glyph: '✦', tip: 'Straighten — click a roof face to square up its corners' },
  { id: 'ruler', glyph: '⟷', tip: 'Measure' },
] as const

const TOOL_HINTS: Record<string, string> = {
  select: 'Drag roof = move building · drag ground = pan map · scroll = zoom · Alt-drag = one section · Del deletes',
  pan: 'Drag the photo until your roof sits under the orange outline',
  draw: 'Click to place corners · click the first corner or press Enter to close · Esc cancels',
  obstr: 'Pick a type, then click the roof to place it',
  wand: 'Click a roof face to square up its corners',
  ruler: 'Click two points to measure the distance between them',
}

/** How close (m) a draw-tool click must land to the first corner to close the shape. */
const DRAW_CLOSE_M = 0.45

function pointInPolygon([x, y]: Point, poly: Point[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function centroid(poly: Point[]): Point {
  const n = poly.length
  return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n]
}

function azimuthLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  return `${Math.round(deg)}° ${dirs[Math.round(((deg % 360) / 45)) % 8]}`
}

export function Editor() {
  const app = useApp()
  const model = app.roofModel
  const [selFace, setSelFace] = useState<string>(model?.faces[0]?.id ?? 'south')
  const [selObs, setSelObs] = useState<string | null>(null)
  const [tool, setToolRaw] = useState<string>('select')
  const [obsType, setObsType] = useState<ObstructionType>('vent')
  const [precise, setPrecise] = useState(false)
  const [dimsOn, setDimsOn] = useState(true)
  const [dragVtx, setDragVtx] = useState<{ faceId: string; idx: number } | null>(null)
  const [editingHeight, setEditingHeight] = useState(false)
  const [heightDraft, setHeightDraft] = useState('')
  const [panDrag, setPanDrag] = useState<{ start: Point; dm: Point } | null>(null)
  const [rulerPts, setRulerPts] = useState<Point[]>([])
  const [dragObj, setDragObj] = useState<{ type: 'model' | 'obs' | 'face'; id?: string; lastM: Point; moved: boolean } | null>(null)
  const [roofChangedOpen, setRoofChangedOpen] = useState(false)
  const [undoStack, setUndoStack] = useState<RoofModel[]>([])
  const [redoStack, setRedoStack] = useState<RoofModel[]>([])
  const [drawPts, setDrawPts] = useState<Point[]>([])
  const [drawHover, setDrawHover] = useState<Point | null>(null)
  const [renamingFace, setRenamingFace] = useState<string | null>(null)
  const [nameDraft, setNameDraft] = useState('')
  const [editingAz, setEditingAz] = useState<string | null>(null)
  const [azDraft, setAzDraft] = useState('')
  const svgRef = useRef<SVGSVGElement>(null)
  const lastNudge = useRef(0)
  const nudgeTimer = useRef<number | null>(null)
  // Keyboard shortcuts dispatch through a ref so the window listener is attached
  // once but always sees the current render's handlers and state.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})

  // Map camera: the whole scene (photo + model) pans and zooms together; the
  // ✥ tool still moves only the photo for alignment.
  const camera = useMapCamera(svgRef, model != null)

  const setTool = (t: string) => { setToolRaw(t); setRulerPts([]); setDrawPts([]); setDrawHover(null) }

  const modelRef = useRef<RoofModel | null>(model)
  modelRef.current = model

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      keyRef.current(e)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Gate-unlock moment: fires only on the transition into all-confirmed.
  const confirmedCount = model?.faces.filter(f => f.human_reviewed).length ?? 0
  const totalFaces = model?.faces.length ?? 0
  const prevConfirmed = useRef(confirmedCount)
  const [unlocked, setUnlocked] = useState(false)
  useEffect(() => {
    if (totalFaces > 0 && confirmedCount === totalFaces && prevConfirmed.current < totalFaces) {
      setUnlocked(true)
      const timer = setTimeout(() => setUnlocked(false), 1500)
      prevConfirmed.current = confirmedCount
      return () => clearTimeout(timer)
    }
    prevConfirmed.current = confirmedCount
  }, [confirmedCount, totalFaces])

  if (!model) return <main style={{ padding: 40 }}>No roof model yet — start from the Building step.</main>

  /** All edits go through functional updates so rapid interactions never build
   * on a stale snapshot; the save response only merges server-computed areas,
   * so an in-flight save can't clobber newer edits (confirm flags, vertices). */
  const mutateModel = (fn: (prev: RoofModel) => RoofModel, save = false) => {
    app.setRoofModel(prev => {
      if (!prev) return prev
      const next = fn(prev)
      modelRef.current = next
      return next
    })
    if (save) void persistLatest()
  }

  const persistLatest = async () => {
    const m = modelRef.current
    if (!m || !app.project) return
    try {
      const saved = await api.saveRoofModel(app.project.id, m)
      app.setRoofModel(prev => prev ? {
        ...prev,
        faces: prev.faces.map(f => {
          const s = saved.faces.find(x => x.id === f.id)
          return s ? { ...f, plan_area_m2: s.plan_area_m2, surface_area_m2: s.surface_area_m2 } : f
        }),
      } : prev)
    } catch { /* keep local edits */ }
  }

  const patchFace = (id: string, patch: Partial<RoofFace>, save = false) => {
    mutateModel(prev => ({
      ...prev,
      faces: prev.faces.map(f => (f.id === id ? { ...f, ...patch } : f)),
    }), save)
  }

  /* ---------- undo / redo (snapshot at the start of each gesture) ---------- */

  const pushUndo = () => {
    const snapshot = modelRef.current
    if (!snapshot) return
    setUndoStack(prev => [...prev.slice(-49), structuredClone(snapshot)])
    setRedoStack([])
  }

  const undo = () => {
    if (undoStack.length === 0) return
    const snapshot = undoStack[undoStack.length - 1]
    const current = modelRef.current
    setUndoStack(prev => prev.slice(0, -1))
    if (current) setRedoStack(r => [...r, structuredClone(current)])
    modelRef.current = snapshot
    app.setRoofModel(snapshot)
    void persistLatest()
  }

  const redo = () => {
    if (redoStack.length === 0) return
    const snapshot = redoStack[redoStack.length - 1]
    const current = modelRef.current
    setRedoStack(prev => prev.slice(0, -1))
    if (current) setUndoStack(u => [...u, structuredClone(current)])
    modelRef.current = snapshot
    app.setRoofModel(snapshot)
    void persistLatest()
  }

  const translateModel = (prev: RoofModel, dx: number, dy: number, only?: { obs?: string; face?: string }): RoofModel => {
    const shiftPoly = (poly: Point[]): Point[] =>
      poly.map(([x, y]) => [Math.round((x + dx) * 100) / 100, Math.round((y + dy) * 100) / 100])
    if (only?.obs) {
      return { ...prev, obstructions: prev.obstructions.map(o => o.id === only.obs ? { ...o, polygon: shiftPoly(o.polygon) } : o) }
    }
    if (only?.face) {
      // A section moves with its own obstructions — they're physically on it.
      return {
        ...prev,
        faces: prev.faces.map(f => f.id === only.face ? { ...f, polygon: shiftPoly(f.polygon) } : f),
        obstructions: prev.obstructions.map(o => o.face_id === only.face ? { ...o, polygon: shiftPoly(o.polygon) } : o),
      }
    }
    return {
      ...prev,
      faces: prev.faces.map(f => ({ ...f, polygon: shiftPoly(f.polygon) })),
      obstructions: prev.obstructions.map(o => ({ ...o, polygon: shiftPoly(o.polygon) })),
    }
  }

  /* ---------- face-level operations ---------- */

  const removeFace = (id: string) => {
    const m = modelRef.current
    if (!m || m.faces.length <= 1) return
    const remaining = m.faces.filter(f => f.id !== id)
    pushUndo()
    mutateModel(prev => ({
      ...prev,
      faces: prev.faces.filter(f => f.id !== id),
      obstructions: prev.obstructions.filter(o => o.face_id !== id),
    }), true)
    if (selFace === id) setSelFace(remaining[0].id)
    setRenamingFace(null)
    setEditingAz(null)
  }

  const duplicateFace = (id: string) => {
    const m = modelRef.current
    const src = m?.faces.find(f => f.id === id)
    if (!m || !src) return
    pushUndo()
    const newId = `face-${Date.now() % 100000}`
    const shift = ([x, y]: Point): Point => [Math.round((x + 1.5) * 100) / 100, Math.round((y - 1.5) * 100) / 100]
    const copy: RoofFace = {
      ...src, id: newId, name: `${src.name} copy`,
      polygon: src.polygon.map(shift), human_reviewed: false,
    }
    const obsCopies = m.obstructions
      .filter(o => o.face_id === id)
      .map((o, i) => ({ ...o, id: `obs-${o.type}-${(Date.now() + i + 1) % 100000}`, face_id: newId, polygon: o.polygon.map(shift) }))
    mutateModel(prev => ({ ...prev, faces: [...prev.faces, copy], obstructions: [...prev.obstructions, ...obsCopies] }), true)
    setSelFace(newId)
  }

  const closeDraw = () => {
    if (drawPts.length < 3) return
    const faces = modelRef.current?.faces ?? []
    const nums = faces.map(f => /^Face (\d+)$/.exec(f.name)?.[1]).filter(Boolean).map(Number)
    const n = Math.max(faces.length, ...nums, 0) + 1
    const id = `face-${Date.now() % 100000}`
    const face: RoofFace = {
      id, name: `Face ${n}`, polygon: drawPts, tilt_deg: 22, azimuth_deg: 180,
      tilt_source: 'preset', human_reviewed: false, plan_area_m2: null, surface_area_m2: null,
    }
    pushUndo()
    mutateModel(prev => ({ ...prev, faces: [...prev.faces, face] }), true)
    setDrawPts([])
    setDrawHover(null)
    setToolRaw('select')
    setSelFace(id)
  }

  const insertVertex = (faceId: string, edgeIdx: number) => {
    const face = modelRef.current?.faces.find(f => f.id === faceId)
    if (!face) return
    const a = face.polygon[edgeIdx]
    const b = face.polygon[(edgeIdx + 1) % face.polygon.length]
    const mid: Point = [Math.round(((a[0] + b[0]) / 2) * 20) / 20, Math.round(((a[1] + b[1]) / 2) * 20) / 20]
    const poly = [...face.polygon]
    poly.splice(edgeIdx + 1, 0, mid)
    patchFace(faceId, { polygon: poly, human_reviewed: false })
  }

  const removeVertex = (faceId: string, idx: number) => {
    const face = modelRef.current?.faces.find(f => f.id === faceId)
    if (!face || face.polygon.length <= 3) return
    pushUndo()
    patchFace(faceId, { polygon: face.polygon.filter((_, j) => j !== idx), human_reviewed: false }, true)
  }

  const commitRename = (id: string) => {
    setRenamingFace(null)
    const name = nameDraft.trim()
    if (!name) return
    mutateModel(prev => ({ ...prev, faces: prev.faces.map(f => f.id === id ? { ...f, name } : f) }), true)
  }

  const commitAzimuth = (id: string) => {
    setEditingAz(null)
    const v = parseFloat(azDraft)
    if (isNaN(v)) return
    const az = ((Math.round(v) % 360) + 360) % 360
    pushUndo()
    patchFace(id, { azimuth_deg: az, human_reviewed: false }, true)
  }

  const nudgeSelection = (dx: number, dy: number) => {
    const now = Date.now()
    if (now - lastNudge.current > 900) pushUndo()
    lastNudge.current = now
    mutateModel(prev => translateModel(prev, dx, dy, selObs ? { obs: selObs } : { face: selFace }))
    if (nudgeTimer.current) clearTimeout(nudgeTimer.current)
    nudgeTimer.current = window.setTimeout(() => void persistLatest(), 500)
  }

  keyRef.current = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()
    if (mod && key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return }
    if ((mod && key === 'y') || (mod && e.shiftKey && key === 'z')) { e.preventDefault(); redo(); return }
    if (e.key === 'Escape') {
      if (drawPts.length) { setDrawPts([]); return }
      if (tool !== 'select') { setTool('select'); return }
      setSelObs(null)
      return
    }
    if (e.key === 'Enter' && tool === 'draw') { closeDraw(); return }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      if (selObs) { removeObstruction(selObs); return }
      if (selFace) removeFace(selFace)
      return
    }
    const nudge: Record<string, Point> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }
    if (nudge[e.key]) {
      e.preventDefault()
      const step = e.shiftKey ? 0.5 : 0.1
      nudgeSelection(nudge[e.key][0] * step, nudge[e.key][1] * step)
    }
  }

  /** Screen event → meters in the world frame (camera applied). */
  const svgPoint = camera.toWorldM

  const fitView = () => {
    const m = modelRef.current
    if (m) camera.fitTo(modelBounds(m))
  }

  const onCanvasClick = (e: React.PointerEvent) => {
    if (tool === 'draw') {
      const p = svgPoint(e)
      if (drawPts.length >= 3 && Math.hypot(p[0] - drawPts[0][0], p[1] - drawPts[0][1]) < DRAW_CLOSE_M) {
        closeDraw()
        return
      }
      setDrawPts(prev => [...prev, [Math.round(p[0] * 20) / 20, Math.round(p[1] * 20) / 20]])
      return
    }
    if (tool === 'ruler') {
      const p = svgPoint(e)
      setRulerPts(prev => (prev.length >= 2 ? [p] : [...prev, p]))
      return
    }
    if (tool === 'wand') {
      const p = svgPoint(e)
      const face = model.faces.find(f => pointInPolygon(p, f.polygon))
      if (!face) return
      const xs = face.polygon.map(q => q[0]); const ys = face.polygon.map(q => q[1])
      const rect: Point[] = [
        [Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.min(...ys)],
        [Math.max(...xs), Math.max(...ys)], [Math.min(...xs), Math.max(...ys)],
      ].map(([x, y]) => [Math.round(x * 20) / 20, Math.round(y * 20) / 20] as Point)
      pushUndo()
      patchFace(face.id, { polygon: rect, human_reviewed: false }, true)
      setSelFace(face.id)
      return
    }
    if (tool !== 'obstr') { setSelObs(null); return }
    const p = svgPoint(e)
    const face = model.faces.find(f => pointInPolygon(p, f.polygon))
    if (!face) return
    const [w, h] = OBSTRUCTION_SIZES[obsType]
    const poly: Point[] = [
      [p[0] - w / 2, p[1] - h / 2], [p[0] + w / 2, p[1] - h / 2],
      [p[0] + w / 2, p[1] + h / 2], [p[0] - w / 2, p[1] + h / 2],
    ].map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100] as Point)
    const obs: Obstruction = {
      id: `obs-${obsType}-${Date.now() % 100000}`, type: obsType, face_id: face.id,
      polygon: poly, clearance_m: 0.3,
    }
    pushUndo()
    mutateModel(prev => ({ ...prev, obstructions: [...prev.obstructions, obs] }), true)
    setTool('select')
  }

  const removeObstruction = (id: string) => {
    setSelObs(null)
    pushUndo()
    mutateModel(prev => ({ ...prev, obstructions: prev.obstructions.filter(o => o.id !== id) }), true)
  }

  const onPointerDownCanvas = (e: React.PointerEvent) => {
    if (tool === 'pan') { setPanDrag({ start: svgPoint(e), dm: [0, 0] }); return }
    // Dragging empty ground in select mode pans the camera (shapes stop
    // propagation, so this never steals a building/obstruction drag).
    if (tool === 'select') camera.startPan(e)
  }

  const startShapeDrag = (e: React.PointerEvent, type: 'model' | 'obs' | 'face', id?: string) => {
    if (tool !== 'select') return
    e.stopPropagation()
    setDragObj({ type, id, lastM: svgPoint(e), moved: false })
  }

  const onPointerMoveCanvas = (e: React.PointerEvent) => {
    if (tool === 'draw') setDrawHover(svgPoint(e))
    if (dragVtx) {
      const p = svgPoint(e)
      const face = model.faces.find(f => f.id === dragVtx.faceId)
      if (!face) return
      const poly = face.polygon.map((pt, i) =>
        i === dragVtx.idx ? ([Math.round(p[0] * 20) / 20, Math.round(p[1] * 20) / 20] as Point) : pt)
      patchFace(face.id, { polygon: poly, human_reviewed: false })
      return
    }
    if (panDrag) {
      const p = svgPoint(e)
      setPanDrag({ ...panDrag, dm: [p[0] - panDrag.start[0], p[1] - panDrag.start[1]] })
      return
    }
    if (dragObj) {
      const p = svgPoint(e)
      const dx = p[0] - dragObj.lastM[0]
      const dy = p[1] - dragObj.lastM[1]
      if (!dragObj.moved && Math.hypot(dx, dy) < 0.12) return
      if (!dragObj.moved) pushUndo()
      mutateModel(prev => translateModel(
        prev, dx, dy,
        dragObj.type === 'obs' ? { obs: dragObj.id } : dragObj.type === 'face' ? { face: dragObj.id } : undefined,
      ))
      setDragObj({ ...dragObj, lastM: p, moved: true })
      return
    }
    camera.movePan(e)
  }

  const onPointerUpCanvas = (e: React.PointerEvent) => {
    if (dragVtx) { setDragVtx(null); void persistLatest(); return }
    if (panDrag) {
      const [dx, dy] = panDrag.dm
      if (Math.hypot(dx, dy) > 0.05) {
        app.setImageryShift(prev => ({ x: prev.x - dx, y: prev.y - dy }))
      }
      setPanDrag(null)
      return
    }
    if (dragObj) {
      if (dragObj.moved) void persistLatest()
      setDragObj(null)
      if (dragObj.moved) return
    }
    if (camera.endPan()) return
    onCanvasClick(e)
  }

  const allConfirmed = confirmedCount === totalFaces
  const bounds = modelBounds(model)
  // Counter-scale factor: UI chrome (pills, handles, labels) multiplied by k
  // stays constant screen size while the world zooms under it.
  const k = camera.k
  const heightVal = model.building.height_m
  const effHeight = heightVal ?? model.building.storeys * 3.0
  const heightChip = heightVal != null
    ? {
        kind: 'green' as const,
        text: model.building.height_source === '3d_data'
          ? `Height ${heightVal.toFixed(1)} m · from 3D data`
          : `Height ${heightVal.toFixed(1)} m · confirmed by you`,
      }
    : { kind: 'amber' as const, text: `Height ~${effHeight.toFixed(1)} m · estimated from ${model.building.storeys} storeys — please confirm` }

  const commitHeight = () => {
    setEditingHeight(false)
    const v = parseFloat(heightDraft)
    if (!isNaN(v) && v > 1 && v < 40) {
      mutateModel(prev => ({ ...prev, building: { ...prev.building, height_m: v, height_source: 'user' } }), true)
    }
  }

  const faceChip = (f: RoofFace): { kind: 'green' | 'amber'; text: string; tip: string } => {
    if (f.human_reviewed) return { kind: 'green', text: `Pitch ${Math.round(f.tilt_deg)}° · confirmed by you`, tip: 'You confirmed this face' }
    if (f.tilt_source === '3d_data') return { kind: 'green', text: `Pitch ${Math.round(f.tilt_deg)}° · from 3D data`, tip: 'Measured from 3D elevation data' }
    if (f.tilt_source === 'user') return { kind: 'amber', text: `Pitch ${Math.round(f.tilt_deg)}° · set by you — please confirm`, tip: 'Confirm the face below' }
    return { kind: 'amber', text: `Pitch ~${Math.round(f.tilt_deg)}° · assumed from roof type — please confirm`, tip: 'No 3D coverage here — assumed from a roof-type preset' }
  }

  const provenance = model.source.type === 'satellite'
    ? {
        chip: model.source.provider.startsWith('google')
          ? `Google Solar roof data · ${model.source.imagery_date ?? 'recent'} · ${model.source.imagery_quality ?? 'high'} quality`
          : 'Demo roof draft · Esri World Imagery',
        kind: 'green' as const, link: 'Roof changed since then?',
      }
    : model.source.type === 'drawing'
      ? { chip: model.source.scale_provenance ?? 'From your drawing', kind: 'green' as const, link: 'Re-calibrate scale?' }
      : { chip: 'Manual trace — align the photo, then adjust', kind: 'amber' as const, link: null }

  const continueToPanels = async () => {
    await persistLatest()
    app.go('panels')
  }

  return (
    <main style={{ flex: '0 0 calc(100vh - 56px)', minHeight: 0, display: 'flex', height: 'calc(100vh - 56px)', overflow: 'hidden' }}>
      {/* left toolbar */}
      <div style={{
        width: 56, background: 'var(--card)', borderRight: '1px solid var(--line)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '12px 0', gap: 6, flex: 'none',
      }}>
        {TOOLS.map(t => (
          <button key={t.id} title={t.tip} onClick={() => setTool(t.id)} className="i hv-dim focus-ring" style={{
            width: 40, height: 40, border: 'none', borderRadius: 8, display: 'flex',
            alignItems: 'center', justifyContent: 'center',
            background: tool === t.id ? 'var(--amber-bg-flash)' : 'transparent',
            color: tool === t.id ? 'var(--amber-ink)' : 'var(--muted)',
            boxShadow: tool === t.id ? 'inset 0 0 0 1.5px var(--amber)' : 'none', fontSize: 15,
          }}>{t.glyph}</button>
        ))}
        <div style={{ height: 1, width: 28, background: 'var(--line)', margin: '6px 0' }} />
        <button
          title="Undo" onClick={undo} disabled={undoStack.length === 0} className="i hv-dim focus-ring"
          style={{ width: 40, height: 36, border: 'none', background: 'transparent', borderRadius: 8,
                   color: undoStack.length ? 'var(--muted)' : 'var(--line-strong)', fontSize: 14 }}
        >↺</button>
        <button
          title="Redo" onClick={redo} disabled={redoStack.length === 0} className="i hv-dim focus-ring"
          style={{ width: 40, height: 36, border: 'none', background: 'transparent', borderRadius: 8,
                   color: redoStack.length ? 'var(--muted)' : 'var(--line-strong)', fontSize: 14 }}
        >↻</button>
      </div>

      {/* canvas zone */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, position: 'relative' }}>
        {/* provenance bar */}
        <div style={{
          height: 44, background: 'var(--card)', borderBottom: '1px solid var(--line)',
          display: 'flex', alignItems: 'center', gap: 14, padding: '0 16px', fontSize: 12.5, flex: 'none',
        }}>
          <Chip kind={provenance.kind}>{provenance.chip}</Chip>
          {provenance.link && <a onClick={() => setRoofChangedOpen(v => !v)}>{provenance.link}</a>}
          <span style={{ flex: 1 }} />
          <span style={{ color: 'var(--muted)' }}>
            <strong>{model.obstructions.length} obstruction{model.obstructions.length === 1 ? '' : 's'}</strong> on your roof — anything missing?{' '}
            <a onClick={() => setTool('obstr')}>Add vents or skylights we can't see.</a>
          </span>
        </div>

        <div style={{
          flex: 1, position: 'relative', minHeight: 0, overflow: 'hidden',
          background: 'radial-gradient(130% 95% at 50% 45%, #46505C 0%, var(--canvas) 55%, #222A33 100%)',
        }}>
          <svg
            ref={svgRef} viewBox="0 0 1000 620" preserveAspectRatio="xMidYMid meet"
            style={{
              width: '100%', height: '100%', display: 'block',
              cursor: tool === 'pan' ? (panDrag ? 'grabbing' : 'grab') : camera.panning ? 'grabbing' : undefined,
              touchAction: 'none',
            }}
            onPointerDown={onPointerDownCanvas}
            onPointerMove={onPointerMoveCanvas}
            onPointerUp={onPointerUpCanvas}
            onDoubleClick={() => { if (tool === 'draw') closeDraw() }}
          >
            <HatchDefs />
            {/* world group — everything inside pans/zooms with the camera */}
            <g transform={camera.transform}>
            <CanvasBackdrop />
            {app.location && (
              <ImageryLayer
                loc={app.location} shift={app.imageryShift} projectId={app.project?.id}
                windowPx={camera.imgWin}
                dragPx={panDrag ? [panDrag.dm[0] * PX_PER_M, -panDrag.dm[1] * PX_PER_M] : undefined}
              />
            )}
            {model.source.type === 'drawing' && model.drawing_ref && app.drawingUrl && (
              <DrawingBackdrop url={app.drawingUrl} rect={model.drawing_ref} />
            )}

            {/* roof faces — reveal staggered, selected outline marches */}
            {model.faces.map((f, fi) => (
              <g
                key={f.id}
                className="face-in"
                onClick={() => { setSelFace(f.id); setSelObs(null) }}
                onPointerDown={e => startShapeDrag(e, e.altKey ? 'face' : 'model', f.id)}
                style={{ cursor: tool === 'select' ? 'move' : 'pointer', animationDelay: `${120 + fi * 110}ms` }}
              >
                <polygon points={pointsAttr(f.polygon)} fill={faceTint(f, selFace === f.id)} />
                <polygon
                  points={pointsAttr(f.polygon)} fill="none"
                  className={selFace === f.id ? 'dash-march' : undefined}
                  stroke={f.human_reviewed ? '#7BC79B' : selFace === f.id ? '#FFD37E' : 'rgba(255,255,255,.85)'}
                  strokeWidth="2" strokeDasharray="7 5" vectorEffect="non-scaling-stroke"
                />
                <text
                  x={toPx(centroid(f.polygon))[0]} y={toPx(centroid(f.polygon))[1] + 4 * k}
                  fontFamily="var(--mono)" fontSize={13 * k} fill="#FFF" opacity=".95" textAnchor="middle"
                  style={{ pointerEvents: 'none' }}
                >{f.name}</text>
              </g>
            ))}

            {/* obstructions */}
            {model.obstructions.map(o => {
              const c = toPx(centroid(o.polygon))
              const sel = selObs === o.id
              return (
                <g
                  key={o.id}
                  onClick={e => { e.stopPropagation(); setSelObs(o.id) }}
                  onPointerDown={e => startShapeDrag(e, 'obs', o.id)}
                  style={{ cursor: tool === 'select' ? 'move' : 'pointer' }}
                >
                  {o.type === 'vent'
                    ? <circle cx={c[0]} cy={c[1]} r={0.35 * PX_PER_M} fill="url(#sq-hatch)" stroke={sel ? 'var(--amber)' : '#FFFFFF'} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
                    : <polygon points={pointsAttr(o.polygon)} fill="url(#sq-hatch)" stroke={sel ? 'var(--amber)' : '#FFFFFF'} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
                  {o.type === 'skylight' && (
                    <polygon points={pointsAttr(o.polygon.map(([x, y]) => {
                      const [cx, cy] = centroid(o.polygon)
                      return [cx + (x - cx) * 0.7, cy + (y - cy) * 0.7] as Point
                    }))} fill="none" stroke="#FFF" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                  )}
                  {o.type === 'ac_unit' && <circle cx={c[0]} cy={c[1]} r={6} fill="none" stroke="#FFF" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />}
                  <text x={c[0]} y={c[1] - (o.type === 'vent' ? 16 : 20) * k} fontFamily="var(--mono)" fontSize={11 * k} fill="#FFF" textAnchor="middle" style={{ pointerEvents: 'none' }}>
                    {OBSTRUCTION_META[o.type].label.toLowerCase()}
                  </text>
                  {sel && (
                    <g onClick={e => { e.stopPropagation(); removeObstruction(o.id) }} style={{ cursor: 'pointer' }}>
                      <circle cx={c[0] + 24 * k} cy={c[1] - 24 * k} r={10 * k} fill="rgba(16,22,30,.85)" stroke="#FFF" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                      <text x={c[0] + 24 * k} y={c[1] - 20 * k} fontSize={11 * k} fill="#FFF" textAnchor="middle">✕</text>
                    </g>
                  )}
                </g>
              )
            })}

            {/* edge dimension pills — fade in after the faces have drawn */}
            {model.faces.filter(f => dimsOn || f.id === selFace).map((f, fi) => {
              const cen = centroid(f.polygon)
              return edgeMidpoints(f.polygon).map((e, i) => {
                // skip short edges — and, zoomed out, any edge under ~40 screen px,
                // so pills don't pile up over a building shrunk to thumbnail size
                if (e.len < 1.2 || e.len * PX_PER_M * camera.cam.z < 40) return null
                const dir = [e.mid[0] - cen[0], e.mid[1] - cen[1]]
                const norm = Math.hypot(dir[0], dir[1]) || 1
                const out: Point = [e.mid[0] + (dir[0] / norm) * 0.55, e.mid[1] + (dir[1] / norm) * 0.55]
                const dragging = dragVtx?.faceId === f.id && (dragVtx.idx === i || dragVtx.idx === (i + 1) % f.polygon.length)
                return (
                  <DimPill
                    key={`${f.id}-${i}`} atPx={toPx(out)} k={k}
                    text={`${e.len.toFixed(dragging ? 2 : 1)} m`} highlight={dragging}
                    delay={340 + fi * 90 + i * 28}
                  />
                )
              })
            })}

            {/* footprint extension lines */}
            {dimsOn && (() => {
              const a = toPx([bounds.minX, bounds.minY - 0.9])
              const b = toPx([bounds.maxX, bounds.minY - 0.9])
              const c = toPx([bounds.maxX + 0.9, bounds.minY])
              const d = toPx([bounds.maxX + 0.9, bounds.maxY])
              return (
                <g stroke="rgba(255,255,255,.65)" strokeWidth="1">
                  <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} markerStart="url(#arrow)" vectorEffect="non-scaling-stroke" />
                  <line x1={a[0]} y1={a[1] - 5 * k} x2={a[0]} y2={a[1] + 5 * k} vectorEffect="non-scaling-stroke" />
                  <line x1={b[0]} y1={b[1] - 5 * k} x2={b[0]} y2={b[1] + 5 * k} vectorEffect="non-scaling-stroke" />
                  <DimPill atPx={[(a[0] + b[0]) / 2, a[1] + 14 * k]} k={k} text={`${(bounds.maxX - bounds.minX).toFixed(1)} m`} />
                  <line x1={c[0]} y1={c[1]} x2={d[0]} y2={d[1]} vectorEffect="non-scaling-stroke" />
                  <line x1={c[0] - 5 * k} y1={c[1]} x2={c[0] + 5 * k} y2={c[1]} vectorEffect="non-scaling-stroke" />
                  <line x1={d[0] - 5 * k} y1={d[1]} x2={d[0] + 5 * k} y2={d[1]} vectorEffect="non-scaling-stroke" />
                  <DimPill atPx={[c[0] + 16 * k, (c[1] + d[1]) / 2]} k={k} text={`${(bounds.maxY - bounds.minY).toFixed(1)} m`} />
                </g>
              )
            })()}

            {/* ruler */}
            {tool === 'ruler' && rulerPts.length > 0 && (() => {
              const a = toPx(rulerPts[0])
              const b = rulerPts.length > 1 ? toPx(rulerPts[1]) : null
              const dist = rulerPts.length > 1
                ? Math.hypot(rulerPts[1][0] - rulerPts[0][0], rulerPts[1][1] - rulerPts[0][1])
                : null
              return (
                <g style={{ pointerEvents: 'none' }}>
                  <circle cx={a[0]} cy={a[1]} r={5 * k} fill="#FFF" stroke="var(--green-dot)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                  {b && dist != null && (
                    <>
                      <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="var(--green-dot)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                      <circle cx={b[0]} cy={b[1]} r={5 * k} fill="#FFF" stroke="var(--green-dot)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                      <DimPill atPx={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 16 * k]} k={k} text={`${dist.toFixed(2)} m`} highlight />
                    </>
                  )}
                </g>
              )
            })()}

            {/* draw-tool preview: placed corners, live segment, close hint */}
            {tool === 'draw' && drawPts.length > 0 && (() => {
              const px = drawPts.map(toPx)
              const hoverPx = drawHover ? toPx(drawHover) : null
              const nearStart = drawHover && drawPts.length >= 3 &&
                Math.hypot(drawHover[0] - drawPts[0][0], drawHover[1] - drawPts[0][1]) < DRAW_CLOSE_M
              const last = drawPts[drawPts.length - 1]
              const segLen = drawHover ? Math.hypot(drawHover[0] - last[0], drawHover[1] - last[1]) : 0
              const pts = [...px, ...(hoverPx && !nearStart ? [hoverPx] : []), ...(nearStart ? [px[0]] : [])]
              return (
                <g style={{ pointerEvents: 'none' }}>
                  <polyline
                    points={pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}
                    fill={drawPts.length >= 3 ? 'rgba(232,147,12,.14)' : 'none'}
                    stroke="var(--amber)" strokeWidth="2" strokeDasharray="7 5" vectorEffect="non-scaling-stroke"
                  />
                  {px.map((p, i) => (
                    <circle
                      key={i} cx={p[0]} cy={p[1]} r={(i === 0 && drawPts.length >= 3 ? (nearStart ? 9 : 7) : 5) * k}
                      fill={i === 0 && nearStart ? 'var(--amber)' : '#FFF'}
                      stroke="var(--amber)" strokeWidth="2.5" vectorEffect="non-scaling-stroke"
                    />
                  ))}
                  {hoverPx && !nearStart && segLen > 0.3 && (
                    <DimPill
                      atPx={[(toPx(last)[0] + hoverPx[0]) / 2, (toPx(last)[1] + hoverPx[1]) / 2 - 16 * k]} k={k}
                      text={`${segLen.toFixed(1)} m`} highlight
                    />
                  )}
                  {nearStart && <DimPill atPx={[px[0][0], px[0][1] - 22 * k]} k={k} text="close shape" highlight />}
                </g>
              )
            })()}

            {/* draggable vertices (precise edit) — drag moves, Alt-click deletes,
                dashed midpoint handles add a corner and start dragging it */}
            {precise && model.faces.map(f => (
              <g key={`pe-${f.id}`}>
                {edgeMidpoints(f.polygon).map((em, i) => {
                  if (em.len < 1.0) return null
                  const p = toPx(em.mid)
                  return (
                    <g
                      key={`m${i}`} style={{ cursor: 'copy' }}
                      onPointerDown={e => {
                        e.stopPropagation()
                        setSelFace(f.id)
                        pushUndo()
                        insertVertex(f.id, i)
                        setDragVtx({ faceId: f.id, idx: i + 1 })
                      }}
                    >
                      <title>Add a corner here</title>
                      <g transform={`translate(${p[0]} ${p[1]}) scale(${k}) translate(${-p[0]} ${-p[1]})`}>
                        <circle cx={p[0]} cy={p[1]} r={5.5} fill="rgba(255,255,255,.9)" stroke="var(--amber)" strokeWidth="1.5" strokeDasharray="2.5 2" />
                        <path d={`M${p[0] - 2.6} ${p[1]}h5.2M${p[0]} ${p[1] - 2.6}v5.2`} stroke="var(--amber-ink)" strokeWidth="1.4" />
                      </g>
                    </g>
                  )
                })}
                {f.polygon.map((pt, i) => {
                  const p = toPx(pt)
                  return (
                    <circle
                      key={`v${i}`} cx={p[0]} cy={p[1]} r={6 * k} fill="#FFFFFF"
                      stroke="var(--amber)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" style={{ cursor: 'grab' }}
                      onPointerDown={e => {
                        e.stopPropagation()
                        setSelFace(f.id)
                        if (e.altKey) { removeVertex(f.id, i); return }
                        pushUndo()
                        setDragVtx({ faceId: f.id, idx: i })
                      }}
                    >
                      <title>Drag to move · Alt-click to delete this corner</title>
                    </circle>
                  )
                })}
              </g>
            ))}

            </g>{/* end world group */}

            {/* north star — screen-fixed, outside the camera */}
            <g transform="translate(952,44)" style={{ pointerEvents: 'none' }}>
              <circle r="16" fill="rgba(27,36,48,.55)" />
              <path d="M0 -10 L3.5 4 L0 1.5 L-3.5 4 Z" fill="#FFFFFF" />
              <text y="28" fontFamily="var(--mono)" fontSize="10" fill="#FFF" textAnchor="middle">N</text>
            </g>
          </svg>

          <ZoomControls camera={camera} fit={fitView} />

          {/* obstruction palette */}
          {tool === 'obstr' && (
            <div style={{
              position: 'absolute', left: 12, top: 12, width: 210, background: '#FFF',
              border: '1px solid var(--line)', borderRadius: 8, boxShadow: '0 8px 24px rgba(27,36,48,.18)', padding: 6,
            }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: 0.4, padding: '4px 8px 6px' }}>
                Add obstruction
              </div>
              {(Object.keys(OBSTRUCTION_META) as ObstructionType[]).map(t => (
                <button key={t} onClick={() => setObsType(t)} className="i hv-dim focus-ring" style={{
                  display: 'flex', alignItems: 'center', gap: 10, borderRadius: 6, padding: '7px 8px',
                  width: '100%', border: 'none', background: obsType === t ? 'var(--amber-bg-flash)' : 'none', textAlign: 'left',
                }}>
                  <span style={{
                    width: 22, height: 22, borderRadius: 4, background: '#F0F2F5', display: 'inline-flex',
                    alignItems: 'center', justifyContent: 'center', fontSize: 12, color: 'var(--muted)',
                  }}>{OBSTRUCTION_META[t].glyph}</span>
                  <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{OBSTRUCTION_META[t].label}</span>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--faint)' }}>0.3 m clearance</span>
                </button>
              ))}
            </div>
          )}

          {/* floating canvas controls */}
          <div style={{ position: 'absolute', left: 16, bottom: 16, display: 'flex', gap: 8 }}>
            <div style={{
              background: 'rgba(255,255,255,.95)', border: '1px solid var(--line)', borderRadius: 8,
              boxShadow: '0 4px 14px rgba(27,36,48,.14)', padding: '6px 12px',
              display: 'flex', alignItems: 'center', gap: 10,
            }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>Dimensions</span>
              <Toggle on={dimsOn} onClick={() => setDimsOn(!dimsOn)} label="Dimensions" />
            </div>
            <div style={{
              background: 'rgba(255,255,255,.95)', border: '1px solid var(--line)', borderRadius: 8,
              boxShadow: '0 4px 14px rgba(27,36,48,.14)', padding: '6px 12px',
              display: 'flex', alignItems: 'center', gap: 10,
            }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>Precise edit</span>
              <Toggle on={precise} onClick={() => setPrecise(!precise)} label="Precise edit" />
            </div>
            <div style={{
              background: 'rgba(255,255,255,.95)', border: '1px solid var(--line)', borderRadius: 8,
              boxShadow: '0 4px 14px rgba(27,36,48,.14)', padding: '6px 12px',
              fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'center',
            }}>{TOOL_HINTS[tool]}</div>
          </div>

          {app.location && <AttributionLabel />}

          {/* roof-changed popover */}
          {roofChangedOpen && (
            <div style={{
              position: 'absolute', left: 12, top: 12, width: 290, background: '#FFF',
              border: '1px solid var(--line)', borderRadius: 8, boxShadow: '0 12px 32px rgba(27,36,48,.18)',
              padding: 16, fontSize: 12.5, color: '#3A4454', lineHeight: 1.55, zIndex: 6,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: 13 }}>Roof looks different?</strong>
                <button onClick={() => setRoofChangedOpen(false)} style={{ border: 'none', background: 'none', color: 'var(--faint)', fontSize: 14 }}>✕</button>
              </div>
              <p style={{ margin: '0 0 10px' }}>
                Aerial photos can lag reality by a year or more. If the photo doesn't match your roof today,
                fix the model — not the photo: it's the model we quote from.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <button className="i hv-dim focus-ring" onClick={() => { setTool('pan'); setRoofChangedOpen(false) }} style={{
                  height: 32, border: '1.5px solid var(--amber)', background: 'var(--amber-bg-soft)',
                  borderRadius: 7, fontSize: 12.5, fontWeight: 700, color: 'var(--ink)',
                }}>Slide the photo into place</button>
                <button className="i hv-dim focus-ring" onClick={() => { setPrecise(true); setTool('select'); setRoofChangedOpen(false) }} style={{
                  height: 32, border: '1.5px solid var(--line-strong)', background: '#FFF',
                  borderRadius: 7, fontSize: 12.5, fontWeight: 600, color: 'var(--ink)',
                }}>Adjust the outline by hand</button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* right inspector */}
      <aside style={{
        width: 340, background: 'var(--card)', borderLeft: '1px solid var(--line)',
        display: 'flex', flexDirection: 'column', flex: 'none', minHeight: 0,
      }}>
        <div style={{ padding: '16px 16px 10px', borderBottom: '1px solid var(--row-line)' }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>Roof faces</div>
          <div style={{ fontSize: 12.5, color: 'var(--faint)', marginTop: 2 }}>Confirm each face — you have the final word.</div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* building height row */}
          <div className="rise" style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8, animationDelay: '80ms' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13, color: 'var(--muted)', flex: 1 }}>Building height</span>
              {editingHeight ? (
                <input
                  autoFocus value={heightDraft} onChange={e => setHeightDraft(e.target.value)}
                  onBlur={commitHeight} onKeyDown={e => e.key === 'Enter' && commitHeight()}
                  style={{ width: 64, height: 26, border: '1.5px solid var(--amber)', borderRadius: 6, padding: '0 8px', fontSize: 13, outline: 'none' }}
                />
              ) : (
                <>
                  <strong style={{ fontSize: 13.5 }}>{heightVal != null ? `${heightVal.toFixed(1)} m` : `~${effHeight.toFixed(1)} m`}</strong>
                  <span
                    onClick={() => { setHeightDraft(String(effHeight.toFixed(1))); setEditingHeight(true) }}
                    style={{ color: 'var(--faint)', fontSize: 12, cursor: 'pointer' }} title="Edit height"
                  >✎</span>
                </>
              )}
            </div>
            <Chip kind={heightChip.kind} style={{ alignSelf: 'flex-start' }}>{heightChip.text}</Chip>
          </div>

          {/* face cards */}
          {model.faces.map((f, fi) => {
            const chip = faceChip(f)
            const sel = selFace === f.id
            return (
              <div key={f.id} onClick={() => setSelFace(f.id)} className="rise i hv-raise" style={{
                border: `1.5px solid ${sel ? 'var(--amber)' : f.human_reviewed ? 'var(--green-line)' : 'var(--line)'}`,
                borderRadius: 8, padding: 14, cursor: 'pointer',
                background: f.human_reviewed ? '#FBFDFB' : '#FFF',
                animationDelay: `${160 + fi * 80}ms`,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{
                    width: 12, height: 12, borderRadius: 3, flex: 'none',
                    background: faceSwatch(f.id), border: '1px solid rgba(27,36,48,.2)',
                  }} />
                  {renamingFace === f.id ? (
                    <input
                      autoFocus value={nameDraft} onChange={e => setNameDraft(e.target.value)}
                      onClick={e => e.stopPropagation()}
                      onBlur={() => commitRename(f.id)}
                      onKeyDown={e => { if (e.key === 'Enter') commitRename(f.id); if (e.key === 'Escape') setRenamingFace(null) }}
                      style={{
                        flex: 1, minWidth: 0, height: 26, border: '1.5px solid var(--amber)', borderRadius: 6,
                        padding: '0 8px', fontSize: 13.5, fontWeight: 700, outline: 'none', fontFamily: 'inherit',
                      }}
                    />
                  ) : (
                    <span style={{ fontSize: 14, fontWeight: 700, flex: 1 }}>{f.name}</span>
                  )}
                  {f.human_reviewed && <CheckCircle />}
                </div>

                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <div style={{ flex: 1, background: 'var(--bg)', borderRadius: 6, padding: '7px 10px' }}>
                    <div style={{ fontSize: 10.5, color: 'var(--faint)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4 }}>Plan area</div>
                    <div style={{ fontSize: 14, fontWeight: 600, marginTop: 1 }}>{f.plan_area_m2?.toFixed(1) ?? '—'} m²</div>
                  </div>
                  <div style={{ flex: 1, background: 'var(--bg)', borderRadius: 6, padding: '7px 10px', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <svg width="22" height="22" viewBox="0 0 22 22">
                      <circle cx="11" cy="11" r="9.5" fill="#FFF" stroke="var(--line-strong)" />
                      <g transform={`rotate(${f.azimuth_deg} 11 11)`}>
                        <path d="M11 4.5 L13 11.5 L11 10 L9 11.5 Z" fill="var(--amber)" />
                      </g>
                      <text x="11" y="20.5" fontSize="5.5" textAnchor="middle" fill="var(--faint)" fontFamily="var(--mono)">N</text>
                    </svg>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 10.5, color: 'var(--faint)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4 }}>Azimuth</div>
                      {editingAz === f.id ? (
                        <input
                          autoFocus value={azDraft} onChange={e => setAzDraft(e.target.value.replace(/[^0-9]/g, ''))}
                          onClick={e => e.stopPropagation()}
                          onBlur={() => commitAzimuth(f.id)}
                          onKeyDown={e => { if (e.key === 'Enter') commitAzimuth(f.id); if (e.key === 'Escape') setEditingAz(null) }}
                          inputMode="numeric"
                          style={{
                            width: 56, height: 24, border: '1.5px solid var(--amber)', borderRadius: 5,
                            padding: '0 6px', fontSize: 13, fontWeight: 600, outline: 'none', marginTop: 1,
                          }}
                        />
                      ) : (
                        <div
                          onClick={e => { e.stopPropagation(); setAzDraft(String(Math.round(f.azimuth_deg))); setEditingAz(f.id) }}
                          title="Edit azimuth (0–359°, 180 = south-facing)"
                          style={{ fontSize: 14, fontWeight: 600, marginTop: 1, cursor: 'pointer', whiteSpace: 'nowrap' }}
                        >
                          {azimuthLabel(f.azimuth_deg)} <span style={{ color: 'var(--faint)', fontSize: 11 }}>✎</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 10.5, color: 'var(--faint)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4 }}>Pitch</span>
                    <span style={{ fontSize: 14, fontWeight: 700 }}>{Math.round(f.tilt_deg)}°</span>
                  </div>
                  <input
                    type="range" min={0} max={45} value={Math.round(f.tilt_deg)} className="range focus-ring"
                    onPointerDown={pushUndo}
                    onChange={e => patchFace(f.id, { tilt_deg: +e.target.value, tilt_source: 'user', human_reviewed: false })}
                    onPointerUp={() => void persistLatest()}
                    style={{
                      width: '100%', margin: '8px 0 6px',
                      background: `linear-gradient(to right, var(--amber) ${Math.round((f.tilt_deg / 45) * 100)}%, var(--line) 0)`,
                    }}
                    aria-label={`${f.name} pitch`}
                  />
                  <div style={{ display: 'flex', gap: 4 }}>
                    {Object.entries(PITCH_PRESETS).map(([k, v]) => (
                      <button key={k} className="i hv-dim focus-ring" onClick={e => { e.stopPropagation(); pushUndo(); patchFace(f.id, { tilt_deg: v, tilt_source: 'preset', human_reviewed: false }, true) }} style={{
                        flex: 1, height: 26,
                        border: `1px solid ${Math.round(f.tilt_deg) === v ? 'var(--ink)' : '#D8DCE2'}`,
                        background: Math.round(f.tilt_deg) === v ? 'var(--ink)' : '#FFF',
                        color: Math.round(f.tilt_deg) === v ? '#FFF' : 'var(--muted)',
                        borderRadius: 6, fontSize: 11, fontWeight: 600, textTransform: 'capitalize',
                      }}>{k}</button>
                    ))}
                  </div>
                </div>

                <div style={{ marginTop: 10 }}>
                  <Chip kind={chip.kind} title={chip.tip}>{chip.text}</Chip>
                </div>

                {f.human_reviewed ? (
                  <button className="i hv-dim focus-ring" onClick={e => { e.stopPropagation(); patchFace(f.id, { human_reviewed: false }, true) }} style={{
                    marginTop: 10, width: '100%', height: 34, border: 'none', background: 'var(--green-bg)',
                    color: 'var(--green-ink)', borderRadius: 7, fontSize: 12.5, fontWeight: 600,
                  }}>Confirmed — undo</button>
                ) : (
                  <ConfirmBtn onClick={e => { e.stopPropagation(); patchFace(f.id, { human_reviewed: true }, true) }} style={{ marginTop: 10 }}>
                    Looks right ✓
                  </ConfirmBtn>
                )}

                <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                  <button
                    className="i hv-dim focus-ring"
                    onClick={e => { e.stopPropagation(); setNameDraft(f.name); setRenamingFace(f.id) }}
                    style={{
                      flex: 1, height: 26, border: '1px solid var(--line)', borderRadius: 6, background: '#FFF',
                      fontSize: 11.5, fontWeight: 600, color: 'var(--muted)',
                    }}
                  >Rename</button>
                  <button
                    className="i hv-dim focus-ring"
                    onClick={e => { e.stopPropagation(); duplicateFace(f.id) }}
                    title="Copy this section — handy for symmetric roofs"
                    style={{
                      flex: 1, height: 26, border: '1px solid var(--line)', borderRadius: 6, background: '#FFF',
                      fontSize: 11.5, fontWeight: 600, color: 'var(--muted)',
                    }}
                  >Duplicate</button>
                  <button
                    className="i hv-dim focus-ring"
                    disabled={model.faces.length <= 1}
                    onClick={e => { e.stopPropagation(); removeFace(f.id) }}
                    title={model.faces.length <= 1 ? 'At least one roof section is required' : 'Delete this section (Del)'}
                    style={{
                      flex: 1, height: 26, border: `1px solid ${model.faces.length <= 1 ? 'var(--line)' : 'var(--red-line)'}`,
                      borderRadius: 6, background: '#FFF', fontSize: 11.5, fontWeight: 600,
                      color: model.faces.length <= 1 ? 'var(--disabled)' : 'var(--red-ink)',
                    }}
                  >Delete</button>
                </div>
              </div>
            )
          })}

          {/* add a new section — activates the draw tool */}
          <button
            className="i hv-raise focus-ring"
            onClick={() => setTool('draw')}
            style={{
              border: `1.5px dashed ${tool === 'draw' ? 'var(--amber)' : 'var(--line-strong)'}`,
              borderRadius: 8, padding: '12px 14px', cursor: 'pointer', textAlign: 'left',
              background: tool === 'draw' ? 'var(--amber-bg-soft)' : 'transparent',
              display: 'flex', alignItems: 'center', gap: 10,
            }}
          >
            <span style={{
              width: 26, height: 26, borderRadius: 6, flex: 'none', background: 'var(--amber-bg-flash)',
              color: 'var(--amber-ink)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 16, fontWeight: 700,
            }}>+</span>
            <span>
              <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>
                {tool === 'draw' ? 'Drawing — click corners on the photo' : 'Add a roof section'}
              </span>
              <span style={{ display: 'block', fontSize: 11.5, color: 'var(--faint)', marginTop: 1 }}>
                {tool === 'draw' ? 'Click the first corner again or press Enter to close' : 'Draw any missed dormer, extension or wing'}
              </span>
            </span>
          </button>

          {app.pro && (
            <div style={{
              border: '1px dashed var(--line-strong)', borderRadius: 8, padding: '10px 12px',
              fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--muted)', lineHeight: 1.6,
            }}>
              3D source: state LiDAR 2023 · vert RMS 0.11 m<br />Footprint: county parcel GIS · matched 98%
            </div>
          )}
        </div>

        {/* sticky footer */}
        <div style={{ borderTop: '1px solid var(--line)', padding: '14px 16px', background: '#FFF', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1, height: 5, borderRadius: 3, background: 'var(--row-line)', overflow: 'hidden' }}>
              <div style={{
                height: '100%', width: `${Math.round((confirmedCount / model.faces.length) * 100)}%`,
                background: 'var(--green-dot)', borderRadius: 3, transition: 'width .25s',
              }} />
            </div>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)', flex: 'none' }}>
              {confirmedCount} of {model.faces.length} roof faces confirmed
            </span>
          </div>
          <PrimaryBtn onClick={() => void continueToPanels()} disabled={!allConfirmed} className={unlocked ? 'gate-unlock' : undefined}>
            Continue to panels
          </PrimaryBtn>
          {!allConfirmed && (
            <div style={{ fontSize: 11.5, color: 'var(--faint)', textAlign: 'center', marginTop: -4 }}>
              Confirm every face to continue — AI drafts, you confirm.
            </div>
          )}
        </div>
      </aside>
    </main>
  )
}
