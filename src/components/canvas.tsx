/** Shared canvas helpers: the meters→pixels transform, the map camera hook
 * (scroll-zoom + drag-pan), the real aerial-imagery layer (Esri World Imagery,
 * stitched by the backend), and the stylized backdrop used as a graceful
 * fallback when imagery is unavailable. */

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { DrawingRef, GeoLocation, Point, RoofFace, RoofModel } from '../types'

// Site frame: x east (m), y north (m). The demo building spans ~16.5 x 6.9 m.
// Transform matches the approved design's canvas: 29.03 px/m, building at px 320..800.
export const PX_PER_M = 29.03
export const ORIGIN_X = 320
export const ORIGIN_Y = 400 // y_m = 0 (south eave) renders at py 400; north is up.

export const toPx = ([x, y]: Point): Point => [ORIGIN_X + x * PX_PER_M, ORIGIN_Y - y * PX_PER_M]
export const toM = ([px, py]: Point): Point => [(px - ORIGIN_X) / PX_PER_M, (ORIGIN_Y - py) / PX_PER_M]

export const pointsAttr = (poly: Point[]): string =>
  poly.map(p => toPx(p).map(v => v.toFixed(1)).join(',')).join(' ')

export function edgeMidpoints(poly: Point[]): { mid: Point; len: number; horizontal: boolean }[] {
  return poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length]
    const len = Math.hypot(q[0] - p[0], q[1] - p[1])
    return {
      mid: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as Point,
      len,
      horizontal: Math.abs(q[1] - p[1]) < Math.abs(q[0] - p[0]),
    }
  })
}

export function modelBounds(model: RoofModel): { minX: number; minY: number; maxX: number; maxY: number } {
  const xs = model.faces.flatMap(f => f.polygon.map(p => p[0]))
  const ys = model.faces.flatMap(f => f.polygon.map(p => p[1]))
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
}

// The three demo faces keep their signature hues; any other face id (user-drawn
// sections, duplicates) gets a stable hue from the extra palette so every
// section stays visually distinct no matter how many are added.
const NAMED_FACE_RGB: Record<string, string> = {
  south: '232,147,12',
  north: '90,140,190',
  garage: '140,120,190',
}
const EXTRA_FACE_RGB = ['0,150,136', '203,89,111', '106,153,78', '188,132,32', '96,125,199', '170,105,180']

function faceRgb(id: string): string {
  if (NAMED_FACE_RGB[id]) return NAMED_FACE_RGB[id]
  let h = 7
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return EXTRA_FACE_RGB[Math.abs(h) % EXTRA_FACE_RGB.length]
}

export const faceTint = (face: RoofFace, selected: boolean): string =>
  `rgba(${faceRgb(face.id)},${selected ? 0.5 : 0.35})`

export const faceSwatch = (id: string): string => `rgba(${faceRgb(id)},.7)`

/* ---------- Real aerial imagery (Esri World Imagery — tracing permitted) ---------- */

export interface ImageryShift { x: number; y: number }

/** A rectangle in world (viewBox) pixels — the ground window a camera looks at. */
export interface WorldWindow { x: number; y: number; w: number; h: number }

const DEFAULT_WINDOW: WorldWindow = { x: 0, y: 0, w: 1000, h: 620 }

/* ---------- Map camera: scroll-zoom + drag-pan over the meter canvas ---------- */

/** Camera zoom limits: 0.35 ≈ 100 m-wide view; 2.5 ≈ 14 m. The ceiling is set
 * by imagery physics — the sharpest source is ~0.1 m/px, and beyond ~2.5× the
 * photo degrades into mush while the vectors stay crisp. The padded imagery
 * request stays inside the backend's 2–200 m ground-window clamp at both ends. */
export const ZOOM_MIN = 0.35
export const ZOOM_MAX = 2.5
export const clampZ = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z))

const HOME_CAM = { cx: 500, cy: 310, z: 1 }

export interface MapCamera {
  cam: { cx: number; cy: number; z: number }
  /** Counter-scale factor (1/zoom) for screen-sized UI chrome. */
  k: number
  /** SVG transform for the world group. */
  transform: string
  /** Ground window to request imagery for (debounced behind camera moves). */
  imgWin: WorldWindow
  /** Screen event → raw viewBox coordinates (camera NOT applied). */
  vbPoint: (e: { clientX: number; clientY: number }) => Point
  /** Screen event → meters in the world frame (camera applied). */
  toWorldM: (e: { clientX: number; clientY: number }) => Point
  startPan: (e: { clientX: number; clientY: number }) => void
  movePan: (e: { clientX: number; clientY: number }) => void
  /** Ends the gesture; true if it panned (callers suppress their click). */
  endPan: () => boolean
  /** True while the pointer is down and has actually panned. */
  panning: boolean
  /** True if the most recent completed gesture was a pan — lets shape onClick
   * handlers (which fire after pointerup) ignore the accidental click. */
  wasPan: () => boolean
  zoomStep: (f: number) => void
  fitTo: (b: { minX: number; minY: number; maxX: number; maxY: number }) => void
}

/** Camera over the fixed "0 0 1000 620" viewBox: mouse-wheel zooms toward the
 * cursor, `startPan`/`movePan`/`endPan` implement drag-to-pan, and `imgWin`
 * lags the camera by 350 ms so imagery refetches once per gesture, not per
 * frame. `ready` should be true once the svg is mounted. */
export function useMapCamera(svgRef: RefObject<SVGSVGElement | null>, ready = true): MapCamera {
  const [cam, setCam] = useState(HOME_CAM)
  const camRef = useRef(cam)
  camRef.current = cam
  const [drag, setDrag] = useState<{ lastVb: Point; moved: boolean } | null>(null)
  const movedRef = useRef(false)
  const [imgWin, setImgWin] = useState<WorldWindow>(DEFAULT_WINDOW)

  // Native wheel listener because React's synthetic handler can't reliably
  // preventDefault page scroll.
  useEffect(() => {
    const svg = svgRef.current
    if (!svg || !ready) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const c = camRef.current
      const z = clampZ(c.z * Math.exp(-e.deltaY * 0.0016))
      if (z === c.z) return
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
      // keep the world point under the cursor fixed while the scale changes
      const wx = (pt.x - 500) / c.z + c.cx
      const wy = (pt.y - 310) / c.z + c.cy
      setCam({ cx: wx - (pt.x - 500) / z, cy: wy - (pt.y - 310) / z, z })
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  // Debounced imagery window. At home position reuse the exact default-window
  // URL other screens already warmed. 25% padding hides edges on small pans.
  useEffect(() => {
    if (cam.cx === HOME_CAM.cx && cam.cy === HOME_CAM.cy && cam.z === HOME_CAM.z) {
      setImgWin(DEFAULT_WINDOW)
      return
    }
    const t = setTimeout(() => {
      const w = (1000 / cam.z) * 1.25
      const h = (620 / cam.z) * 1.25
      setImgWin({ x: cam.cx - w / 2, y: cam.cy - h / 2, w, h })
    }, 350)
    return () => clearTimeout(t)
  }, [cam])

  const vbPoint = (e: { clientX: number; clientY: number }): Point => {
    const svg = svgRef.current!
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
    return [pt.x, pt.y]
  }

  const toWorldM = (e: { clientX: number; clientY: number }): Point => {
    const [vx, vy] = vbPoint(e)
    const c = camRef.current
    return toM([(vx - 500) / c.z + c.cx, (vy - 310) / c.z + c.cy])
  }

  return {
    cam,
    k: 1 / cam.z,
    transform: `translate(${500 - cam.cx * cam.z} ${310 - cam.cy * cam.z}) scale(${cam.z})`,
    imgWin,
    vbPoint,
    toWorldM,
    startPan: e => { movedRef.current = false; setDrag({ lastVb: vbPoint(e), moved: false }) },
    movePan: e => {
      if (!drag) return
      const p = vbPoint(e)
      const dx = p[0] - drag.lastVb[0]
      const dy = p[1] - drag.lastVb[1]
      if (!drag.moved && Math.hypot(dx, dy) < 4) return
      movedRef.current = true
      setCam(c => ({ ...c, cx: c.cx - dx / c.z, cy: c.cy - dy / c.z }))
      setDrag({ lastVb: p, moved: true })
    },
    endPan: () => {
      const was = drag?.moved ?? false
      setDrag(null)
      return was
    },
    panning: drag?.moved ?? false,
    wasPan: () => movedRef.current,
    zoomStep: f => setCam(c => ({ ...c, z: clampZ(c.z * f) })),
    fitTo: b => {
      const [x0, y0] = toPx([b.minX, b.maxY])
      const [x1, y1] = toPx([b.maxX, b.minY])
      setCam({
        cx: (x0 + x1) / 2, cy: (y0 + y1) / 2,
        z: clampZ(Math.min(1000 / (x1 - x0 + 180), 620 / (y1 - y0 + 180))),
      })
    },
  }
}

/** Floating + / − / fit buttons, bottom-right of a camera canvas. */
export function ZoomControls({ camera, fit }: { camera: MapCamera; fit: () => void }) {
  return (
    <div style={{ position: 'absolute', right: 12, bottom: 30, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {[
        { glyph: '+', title: 'Zoom in (scroll)', fn: () => camera.zoomStep(1.4) },
        { glyph: '−', title: 'Zoom out (scroll)', fn: () => camera.zoomStep(1 / 1.4) },
        { glyph: '⌂', title: 'Fit the building in view', fn: fit },
      ].map(b => (
        <button
          key={b.glyph} title={b.title} onClick={b.fn} className="i hv-dim focus-ring"
          style={{
            width: 34, height: 34, border: '1px solid var(--line)', borderRadius: 8,
            background: 'rgba(255,255,255,.95)', boxShadow: '0 4px 14px rgba(27,36,48,.14)',
            fontSize: 16, fontWeight: 600, color: 'var(--muted)', display: 'flex',
            alignItems: 'center', justifyContent: 'center',
          }}
        >{b.glyph}</button>
      ))}
    </div>
  )
}

/** URL of a stitched aerial image whose pixels map 1:1 onto the meter canvas.
 * `loc` anchors the model origin (0,0 m); `shift` lets the user slide the
 * photo under the draft outline (the SunSPOT "locate your roof" gesture).
 * `projectId` lets the backend serve the project's cached Google RGB raster
 * (sharper and perfectly aligned) before falling back to Esri tiles.
 * `win` is the camera's ground window (defaults to the whole viewBox); the
 * backend clamps ground extents to 2–200 m, so mirror that here.
 * Requested at 1.8x the viewBox so the browser never upscales a second time. */
export function imageryUrl(loc: GeoLocation, shift: ImageryShift, projectId?: string | null, win?: WorldWindow): string {
  const r = win ?? DEFAULT_WINDOW
  const [cxM, cyM] = toM([r.x + r.w / 2, r.y + r.h / 2])
  const xM = cxM + shift.x
  const yM = cyM + shift.y
  const wM = Math.min(199, Math.max(2.1, r.w / PX_PER_M))
  const hM = Math.min(199, Math.max(2.1, r.h / PX_PER_M))
  const lat = loc.lat + yM / 111320
  const lng = loc.lng + xM / (111320 * Math.cos((loc.lat * Math.PI) / 180))
  return `/api/imagery?lat=${lat.toFixed(7)}&lng=${lng.toFixed(7)}` +
    `&width_m=${wM.toFixed(2)}&height_m=${hM.toFixed(2)}&px_w=1800&px_h=1116` +
    (projectId ? `&pid=${projectId}` : '')
}

/** Renders real imagery under the model. Each frame stays pinned to the world
 * rect it was fetched for, so during camera pans/zooms the previous photo
 * holds its ground position while the next window loads; disappears entirely
 * on failure so the stylized backdrop below stays visible. */
export function ImageryLayer({ loc, shift, dragPx, dim, projectId, windowPx }: {
  loc: GeoLocation; shift: ImageryShift; dragPx?: Point; dim?: boolean
  projectId?: string | null; windowPx?: WorldWindow
}) {
  const url = useMemo(() => imageryUrl(loc, shift, projectId, windowPx), [loc, shift, projectId, windowPx])
  const [shown, setShown] = useState<{ url: string; rect: WorldWindow } | null>(null)

  useEffect(() => {
    let cancelled = false
    const rect = windowPx ?? DEFAULT_WINDOW
    const img = new Image()
    img.onload = () => { if (!cancelled) setShown({ url, rect }) }
    img.src = url
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])

  if (!shown) return null
  const [dx, dy] = dragPx ?? [0, 0]
  return (
    <g>
      <image
        href={shown.url} x={shown.rect.x + dx} y={shown.rect.y + dy}
        width={shown.rect.w} height={shown.rect.h} preserveAspectRatio="none"
      />
      {dim && <rect x={shown.rect.x} y={shown.rect.y} width={shown.rect.w} height={shown.rect.h} fill="rgba(27,36,48,.42)" />}
    </g>
  )
}

export function AttributionLabel() {
  return (
    <div style={{
      position: 'absolute', right: 8, bottom: 6, fontSize: 10, color: 'rgba(255,255,255,.75)',
      background: 'rgba(16,22,30,.45)', borderRadius: 4, padding: '2px 7px', pointerEvents: 'none',
      fontFamily: 'var(--font)',
    }}>
      Imagery © Google · © Esri, Maxar, Earthstar Geographics · Geocoding: Google / © OpenStreetMap contributors
    </div>
  )
}

/** Stylized aerial-imagery backdrop lifted from the design prototype. */
export function CanvasBackdrop({ dim = false }: { dim?: boolean }) {
  const op = dim ? 0.55 : 1
  return (
    <g opacity={op}>
      <rect width="1000" height="620" fill="var(--ground)" />
      <rect x="0" y="470" width="1000" height="40" fill="#8E9089" opacity=".75" />
      <rect x="700" y="300" width="60" height="180" fill="#96968E" opacity=".7" />
      <circle cx="180" cy="180" r="52" fill="#5E6857" opacity=".9" />
      <circle cx="230" cy="440" r="40" fill="#606A58" opacity=".9" />
      <circle cx="860" cy="150" r="46" fill="#616B59" opacity=".9" />
      <rect x="120" y="290" width="110" height="80" fill="#6E7565" rx="3" />
      <rect x="820" y="330" width="120" height="86" fill="#6F766A" rx="3" />
      {/* building base shadows */}
      <rect x="316" y="196" width="368" height="208" fill="#525A50" rx="3" />
      <rect x="676" y="256" width="128" height="148" fill="#565E54" rx="3" />
    </g>
  )
}

/** The uploaded drawing, placed in world space at its calibrated rectangle so
 *  the roof faces overlay the plan — the same view the user calibrated against.
 *  preserveAspectRatio="none" mirrors the calibration canvas's stretch-to-fill,
 *  keeping the AI outline aligned with the drawing content 1:1. */
export function DrawingBackdrop({ url, rect, dim = false }: { url: string; rect: DrawingRef; dim?: boolean }) {
  const w = rect.width_m * PX_PER_M
  const h = rect.height_m * PX_PER_M
  const x = ORIGIN_X + (rect.cx - rect.width_m / 2) * PX_PER_M
  const y = ORIGIN_Y - (rect.cy + rect.height_m / 2) * PX_PER_M   // north (max y) is the top edge
  return (
    <g opacity={dim ? 0.5 : 1}>
      <rect x={x - 5} y={y - 5} width={w + 10} height={h + 10} fill="rgba(20,26,34,.85)" rx={3} />
      <image href={url} x={x} y={y} width={w} height={h} preserveAspectRatio="none" />
    </g>
  )
}

export function HatchDefs() {
  return (
    <defs>
      <pattern id="sq-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="7" height="7" fill="rgba(27,36,48,.28)" />
        <line x1="0" y1="0" x2="0" y2="7" stroke="rgba(255,255,255,.75)" strokeWidth="2.2" />
      </pattern>
      <pattern id="sq-setback" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
        <rect width="6" height="6" fill="rgba(255,255,255,.06)" />
        <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(255,255,255,.35)" strokeWidth="1.4" />
      </pattern>
    </defs>
  )
}

/** Edge dimension pill (mono text on dark translucent ground).
 * `k` counter-scales the pill (pass 1/zoom) so it stays screen-sized under a camera. */
export function DimPill({ atPx, text, highlight, delay, k = 1 }: {
  atPx: Point; text: string; highlight?: boolean; delay?: number; k?: number
}) {
  const w = text.length * 6.4 + 18
  return (
    <g
      className={delay != null ? 'svg-in' : undefined}
      style={delay != null ? { animationDelay: `${delay}ms` } : undefined}
      transform={k !== 1 ? `translate(${atPx[0]} ${atPx[1]}) scale(${k}) translate(${-atPx[0]} ${-atPx[1]})` : undefined}
    >
      <rect
        x={atPx[0] - w / 2} y={atPx[1] - 10} width={w} height={20} rx={10}
        fill="rgba(16,22,30,.78)"
        stroke={highlight ? 'var(--amber)' : 'rgba(255,255,255,.3)'} strokeWidth="1"
      />
      <text x={atPx[0]} y={atPx[1] + 3.5} textAnchor="middle" fontFamily="var(--mono)" fontSize="10.5" fill="#FFF">
        {text}
      </text>
    </g>
  )
}
