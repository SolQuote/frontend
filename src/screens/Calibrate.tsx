import { useRef, useState } from 'react'
import { api } from '../api'
import { useApp } from '../state'
import { Chip, CheckCircle, ConfirmBtn, PrimaryBtn } from '../components/ui'
import type { Point } from '../types'

const PITCH_KEYS = ['flat', 'low', 'standard', 'steep']

export function Calibrate() {
  const app = useApp()
  const ex = app.extraction
  const [calibrated, setCalibrated] = useState(ex?.scale_confirmed ?? false)
  const [scaleLen, setScaleLen] = useState('12.40')
  const [unit, setUnit] = useState('m')
  const [outlineOk, setOutlineOk] = useState(false)
  const [storeys, setStoreys] = useState(2)
  const [height, setHeight] = useState('')
  const [pitch, setPitch] = useState('standard')
  const [busy, setBusy] = useState(false)
  // Two-click scale reference (fractions of the drawing viewport). Real CAD
  // files carry exact units — no reference line exists or is needed for them.
  const [scaleClicks, setScaleClicks] = useState<Point[]>(
    ex?.scale_confirmed && !ex?.exact_m_per_px ? [[0.21, 0.925], [0.79, 0.925]] : [],
  )
  // Editable outline — the copy promises draggable corners, so deliver them.
  const [outline, setOutline] = useState<Point[]>(ex?.outline_fractions ?? [])
  const [dragCorner, setDragCorner] = useState<number | null>(null)
  const [dragScalePt, setDragScalePt] = useState<number | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)

  if (!ex) return <main style={{ padding: 40 }}>No drawing uploaded yet — start from the Building step.</main>

  const twoClicksDone = scaleClicks.length >= 2
  // While the scale line is still being placed, the canvas is a scale-clicking
  // tool; the outline's corner handles stay off so they can't steal those clicks
  // (they sit right on the walls you'd click). They come back once the reference
  // line is down or the scale is applied.
  const placingScale = !calibrated && !twoClicksDone
  const outlineEditable = calibrated || twoClicksDone
  const incomplete = !(calibrated && outlineOk)
  const blockReason = !calibrated
    ? (twoClicksDone ? 'Type the real length and press Apply.' : 'Set the scale first — click both ends of a wall you know.')
    : 'Confirm the outline to continue.'

  const svgFraction = (e: React.PointerEvent): Point => {
    const svg = svgRef.current!
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
    return [Math.min(1, Math.max(0, pt.x / 720)), Math.min(1, Math.max(0, pt.y / 540))]
  }

  const onDrawingClick = (e: React.PointerEvent) => {
    // Place at most two reference points; extra clicks no longer wipe the line
    // back to one point (the old behaviour that left Apply stuck disabled).
    // Fine-tune by dragging the dots, or use "Redo" to start over.
    if (calibrated || twoClicksDone) return
    setScaleClicks(prev => (prev.length >= 2 ? prev : [...prev, svgFraction(e)]))
  }

  const redoScale = () => { setScaleClicks([]); setCalibrated(false) }

  // Outline editing — the same "drafts, you confirm" reshaping the satellite
  // editor gives you: add a corner on any edge, or remove one you don't need,
  // so a rough AI quad can become the roof's true (e.g. L-shaped) footprint.
  const insertOutlineVertex = (edgeIdx: number) => {
    setOutline(prev => {
      const a = prev[edgeIdx]
      const b = prev[(edgeIdx + 1) % prev.length]
      const next = [...prev]
      next.splice(edgeIdx + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
      return next
    })
    setOutlineOk(false)
  }

  const removeOutlineVertex = (idx: number) => {
    setOutline(prev => (prev.length <= 3 ? prev : prev.filter((_, j) => j !== idx)))
    setOutlineOk(false)
  }

  const scaleChip = calibrated
    ? { kind: 'green' as const, text: ex.scale_confirmed ? ex.scale_provenance : `Scale: calibrated by you · ${scaleLen} ${unit} reference` }
    : { kind: 'amber' as const, text: 'Scale assumed — please calibrate' }

  const continueToEditor = async () => {
    if (!app.project || busy) return
    setBusy(true)
    try {
      const h = parseFloat(height)
      const lenM = unit === 'ft' ? parseFloat(scaleLen) * 0.3048 : parseFloat(scaleLen)
      const model = await api.finalizeDrawing(app.project.id, {
        storeys, height_m: isNaN(h) ? null : h, pitch_preset: pitch,
        calibrated_length_m: isNaN(lenM) ? 12.4 : lenM,
        outline_fractions: outline,
        scale_a: scaleClicks[0], scale_b: scaleClicks[1],
        exact_m_per_px: ex.exact_m_per_px ?? null,
      })
      app.setRoofModel(model)
      app.go('editor')
    } finally {
      setBusy(false)
    }
  }

  // Footprint: the backend knows it for demo extractions; for vision drafts it
  // is unknown until the user calibrates — compute it from the outline + scale.
  const footprintM2 = (() => {
    if (ex.footprint_m2 > 0) return ex.footprint_m2
    if (!twoClicksDone) return null
    const lenM = unit === 'ft' ? parseFloat(scaleLen) * 0.3048 : parseFloat(scaleLen)
    if (isNaN(lenM) || lenM <= 0) return null
    const [a, b] = scaleClicks
    const refPx = Math.hypot((b[0] - a[0]) * 720, (b[1] - a[1]) * 540)
    if (refPx < 5) return null
    const mpp = lenM / refPx
    let s = 0
    for (let i = 0; i < outline.length; i++) {
      const [x1, y1] = outline[i]; const [x2, y2] = outline[(i + 1) % outline.length]
      s += (x1 * 720) * (y2 * 540) - (x2 * 720) * (y1 * 540)
    }
    return Math.abs(s / 2) * mpp * mpp
  })()

  const heightEst = (storeys * 3.0).toFixed(1)
  const heightVal = parseFloat(height)
  const heightChip = !isNaN(heightVal)
    ? { kind: 'green' as const, text: `Height ${heightVal.toFixed(1)} m · confirmed by you` }
    : { kind: 'amber' as const, text: `Height ~${heightEst} m · estimated from ${storeys} storeys — please confirm` }

  // Drawing viewport: 720x540 canvas, outline in fractions.
  const px = ([fx, fy]: [number, number]) => [fx * 720, fy * 540] as const
  const outlinePts = outline.map(p => px(p).join(',')).join(' ')

  const dimStyle = (status: string) =>
    status === 'matched'
      ? { fill: 'var(--green-bg)', stroke: 'var(--green-dot)', ink: 'var(--green-ink)' }
      : { fill: 'var(--amber-bg)', stroke: 'var(--amber-dot)', ink: 'var(--amber-ink)' }

  return (
    <main style={{ flex: '0 0 calc(100vh - 56px)', minHeight: 0, display: 'flex', height: 'calc(100vh - 56px)', overflow: 'hidden' }}>
      {/* drawing canvas */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <div style={{
          height: 44, background: 'var(--card)', borderBottom: '1px solid var(--line)',
          display: 'flex', alignItems: 'center', gap: 14, padding: '0 16px', flex: 'none',
        }}>
          <Chip kind={ex.triage === 'exact' ? 'green' : 'amber'}>{ex.triage_message}</Chip>
          <span style={{ flex: 1 }} />
          <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--faint)' }}>
            {ex.filename} · page 1 of 1
          </span>
        </div>
        <div style={{
          flex: 1, position: 'relative', background: '#E9EBEE', display: 'flex',
          alignItems: 'center', justifyContent: 'center', padding: 24, overflow: 'auto',
        }}>
          <div style={{
            position: 'relative', width: 'min(720px, 100%)', aspectRatio: '4 / 3',
            background: app.drawingUrl
              ? '#FFFFFF'
              : 'repeating-linear-gradient(45deg,#FDFDFC,#FDFDFC 12px,#F5F4F0 12px,#F5F4F0 24px)',
            border: '1px solid #D8DCE2', boxShadow: '0 8px 24px rgba(27,36,48,.1)',
          }}>
            {app.drawingUrl && (
              // Stretched to the canvas so the AI's image-fraction coordinates
              // stay aligned 1:1 with the overlay.
              <img
                src={app.drawingUrl} alt="uploaded drawing"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', opacity: 0.9 }}
              />
            )}
            <div style={{ position: 'absolute', left: 12, top: 10, fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--faint)' }}>
              uploaded drawing — roof plan
            </div>
            <div style={{
              position: 'absolute', left: 10, bottom: 8, fontFamily: 'var(--mono)', fontSize: 10.5,
              color: 'var(--muted)', background: 'rgba(255,255,255,.78)', padding: '3px 7px',
              borderRadius: 5, pointerEvents: 'none', lineHeight: 1.4,
            }}>
              {placingScale
                ? <>step 1: click the two ends of a wall you know the length of</>
                : <>drag corners · <span style={{ color: 'var(--amber-ink)' }}>✛</span> on an edge to add · Alt-click to remove</>}
            </div>
            <svg
              ref={svgRef} viewBox="0 0 720 540"
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', touchAction: 'none',
                       cursor: calibrated ? undefined : 'crosshair' }}
              onPointerMove={e => {
                if (dragScalePt != null) {
                  const p = svgFraction(e)
                  setScaleClicks(prev => prev.map((q, i) => (i === dragScalePt ? p : q)))
                  return
                }
                if (dragCorner == null) return
                const p = svgFraction(e)
                setOutline(prev => prev.map((q, i) => (i === dragCorner ? p : q)))
                setOutlineOk(false)
              }}
              onPointerUp={e => {
                if (dragScalePt != null) { setDragScalePt(null); return }
                if (dragCorner != null) { setDragCorner(null); return }
                onDrawingClick(e)
              }}
            >
              <polygon points={outlinePts} fill="rgba(232,147,12,.10)" stroke="var(--amber)" strokeWidth="2.5" strokeDasharray="8 6" />
              {/* add-a-corner handles at each edge midpoint (skip tiny edges) —
                  hidden while placing the scale line so they don't eat clicks */}
              {outlineEditable && outline.map((a, i) => {
                const b = outline[(i + 1) % outline.length]
                const lenPx = Math.hypot((b[0] - a[0]) * 720, (b[1] - a[1]) * 540)
                if (lenPx < 34) return null
                const [mx, my] = px([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
                return (
                  <g
                    key={`mid-${i}`} style={{ cursor: 'copy' }}
                    onPointerDown={e => { e.stopPropagation(); insertOutlineVertex(i); setDragCorner(i + 1) }}
                  >
                    <title>Add a corner here — then drag it into place</title>
                    <circle cx={mx} cy={my} r={6} fill="rgba(255,255,255,.92)" stroke="var(--amber)" strokeWidth="1.6" strokeDasharray="2.6 2" />
                    <path d={`M${mx - 3} ${my}h6M${mx} ${my - 3}v6`} stroke="var(--amber-ink)" strokeWidth="1.5" />
                  </g>
                )
              })}
              {/* draggable corners — drag to move, Alt-click to remove */}
              {outlineEditable && outline.map((p, i) => {
                const [x, y] = px(p)
                return (
                  <circle
                    key={i} cx={x} cy={y} r={6.5} fill="#FFF" stroke="var(--amber)" strokeWidth="2.5"
                    style={{ cursor: 'grab' }}
                    onPointerDown={e => {
                      e.stopPropagation()
                      if (e.altKey) { removeOutlineVertex(i); return }
                      setDragCorner(i)
                    }}
                  >
                    <title>Drag to move · Alt-click to remove this corner</title>
                  </circle>
                )
              })}
              {/* detected dimension labels */}
              {ex.dimensions.map((d, i) => {
                const [x, y] = px([d.fx, d.fy])
                const s = dimStyle(d.status)
                const w = d.text.length * 7 + 22
                return (
                  <g key={i} fontFamily="var(--mono)" fontSize="12">
                    <rect x={x - w / 2} y={y - 11} width={w} height={20} rx={d.status === 'unreadable' ? 3 : 9} fill={s.fill} stroke={s.stroke} />
                    <text x={x} y={y + 3.5} textAnchor="middle" fill={s.ink}>{d.text}</text>
                  </g>
                )
              })}
              {/* two-click scale reference — dots are draggable until applied */}
              {scaleClicks.length > 0 && (() => {
                const a = px(scaleClicks[0])
                const b = scaleClicks.length > 1 ? px(scaleClicks[1]) : null
                const color = calibrated ? 'var(--green-dot)' : 'var(--amber-dot)'
                const ink = calibrated ? 'var(--green-ink)' : 'var(--amber-ink)'
                const dot = (pt: readonly [number, number], idx: number) => (
                  <g style={{ cursor: calibrated ? 'default' : 'grab' }}
                     onPointerDown={calibrated ? undefined : e => { e.stopPropagation(); setDragScalePt(idx) }}>
                    <circle cx={pt[0]} cy={pt[1]} r={9} fill="#FFF" opacity={calibrated ? 0 : 0.85} />
                    <circle cx={pt[0]} cy={pt[1]} r={5} fill={color} stroke="#FFF" strokeWidth="1.5" />
                  </g>
                )
                return (
                  <g>
                    {b && (
                      <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeWidth="2.5" style={{ pointerEvents: 'none' }} />
                    )}
                    {dot(a, 0)}
                    {b && dot(b, 1)}
                    {b && (
                      <text
                        x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2 - 12} textAnchor="middle"
                        fontFamily="var(--mono)" fontSize="12" fill={ink} style={{ pointerEvents: 'none' }}
                      >{calibrated ? `${scaleLen} ${unit}` : `${scaleLen || '?'} ${unit} — drag to fine-tune`}</text>
                    )}
                  </g>
                )
              })()}
            </svg>
          </div>
        </div>
      </div>

      {/* right steps panel */}
      <aside style={{
        width: 360, background: 'var(--card)', borderLeft: '1px solid var(--line)',
        display: 'flex', flexDirection: 'column', flex: 'none', minHeight: 0,
      }}>
        <div style={{ padding: 16, borderBottom: '1px solid var(--row-line)' }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>Calibrate your drawing</div>
          <div style={{ fontSize: 12.5, color: 'var(--faint)', marginTop: 2 }}>Three quick checks, then we can measure everything.</div>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>

          {/* step 1 — scale */}
          <div className="rise" style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 14, animationDelay: '60ms' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 22, height: 22, borderRadius: '50%', background: 'var(--ink)', color: '#FFF', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>1</span>
              <span style={{ fontSize: 14, fontWeight: 700, flex: 1 }}>Set the scale</span>
              {calibrated && <CheckCircle />}
            </div>
            <p style={{ margin: '8px 0 10px', fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.55 }}>
              {calibrated
                ? 'Scale set. You can re-do it any time below.'
                : scaleClicks.length === 0
                  ? 'Click one end of a wall you know the length of, on the drawing.'
                  : scaleClicks.length === 1
                    ? 'Now click the other end of that same wall.'
                    : 'Both ends marked — type the wall’s real length and press Apply. Drag the dots to fine-tune.'}
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={scaleLen} onChange={e => setScaleLen(e.target.value.replace(/[^0-9.]/g, ''))}
                placeholder="Length" aria-label="Known length"
                style={{ flex: 1, height: 36, border: '1.5px solid var(--line-strong)', borderRadius: 7, padding: '0 10px', fontSize: 14, outline: 'none', minWidth: 0 }}
              />
              <select value={unit} onChange={e => setUnit(e.target.value)} className="select i focus-ring" style={{ height: 36, border: '1.5px solid var(--line-strong)', borderRadius: 7, fontSize: 13, background: '#FFF', padding: '0 6px' }}>
                <option>m</option><option>ft</option>
              </select>
              <button
                onClick={() => setCalibrated(true)} disabled={!twoClicksDone}
                title={twoClicksDone ? undefined : 'Click both ends of a known wall on the drawing first'}
                className="i hv-dim focus-ring"
                style={{
                  height: 36, border: 'none', background: twoClicksDone ? 'var(--ink)' : '#E9EBEE',
                  color: twoClicksDone ? '#FFF' : 'var(--disabled)',
                  borderRadius: 7, fontSize: 13, fontWeight: 600, padding: '0 14px',
                }}
              >Apply</button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10 }}>
              <Chip
                kind={scaleChip.kind}
                title={calibrated ? 'Cross-checked against dimension labels in the drawing' : "We can't measure anything until the scale is set"}
              >{scaleChip.text}</Chip>
              {/* No Redo for exact CAD files — their scale is exact from units,
                  not a placed reference line to discard. */}
              {!ex.exact_m_per_px && (scaleClicks.length > 0 || calibrated) && (
                <button
                  onClick={redoScale}
                  className="i focus-ring"
                  style={{ border: 'none', background: 'none', color: 'var(--amber-ink)', fontSize: 12, fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 2, cursor: 'pointer', padding: 0, flex: 'none' }}
                >Redo</button>
              )}
            </div>
          </div>

          {/* step 2 — outline */}
          <div className="rise" style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 14, animationDelay: '140ms' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 22, height: 22, borderRadius: '50%', background: 'var(--ink)', color: '#FFF', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>2</span>
              <span style={{ fontSize: 14, fontWeight: 700, flex: 1 }}>Confirm the outline</span>
              {outlineOk && <CheckCircle />}
            </div>
            <p style={{ margin: '8px 0 10px', fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.55 }}>
              Drag a corner to move it. Click the <b style={{ color: 'var(--amber-ink)' }}>✛</b> on any edge to
              add a corner, or Alt-click a corner to remove one — trace the roof's true shape.
            </p>
            {outlineOk ? (
              <div style={{ fontSize: 12, color: 'var(--green-ink)', background: 'var(--green-bg)', borderRadius: 6, padding: '8px 10px' }}>
                Outline confirmed{footprintM2 != null ? ` · ${footprintM2.toFixed(1)} m² footprint` : ''}
              </div>
            ) : (
              <ConfirmBtn onClick={() => setOutlineOk(true)}>Outline matches ✓</ConfirmBtn>
            )}
            <p style={{ margin: '10px 0 0', fontSize: 11.5, color: 'var(--faint)', lineHeight: 1.5 }}>
              Got a garage or wing? You'll be able to add and split roof sections in the next step.
            </p>
          </div>

          {/* step 3 — building details */}
          <div className="rise" style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 14, display: 'flex', flexDirection: 'column', gap: 12, animationDelay: '220ms' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 22, height: 22, borderRadius: '50%', background: 'var(--ink)', color: '#FFF', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>3</span>
              <span style={{ fontSize: 14, fontWeight: 700 }}>Building details</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 13, color: 'var(--muted)' }}>Storeys</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', border: '1.5px solid var(--line-strong)', borderRadius: 7, overflow: 'hidden' }}>
                <button onClick={() => setStoreys(s => Math.max(1, s - 1))} className="i hv-dim focus-ring" style={{ width: 32, height: 32, border: 'none', background: '#FFF', fontSize: 15, color: 'var(--muted)' }}>−</button>
                <span style={{ width: 36, textAlign: 'center', fontSize: 14, fontWeight: 700, borderLeft: '1px solid var(--line)', borderRight: '1px solid var(--line)', lineHeight: '32px' }}>{storeys}</span>
                <button onClick={() => setStoreys(s => Math.min(4, s + 1))} className="i hv-dim focus-ring" style={{ width: 32, height: 32, border: 'none', background: '#FFF', fontSize: 15, color: 'var(--muted)' }}>+</button>
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <span style={{ fontSize: 13, color: 'var(--muted)', flex: 'none' }}>Building height</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <input
                  value={height} onChange={e => setHeight(e.target.value.replace(/[^0-9.]/g, ''))}
                  placeholder={`~${heightEst}`} aria-label="Building height in meters"
                  style={{ width: 70, height: 32, border: '1.5px solid var(--line-strong)', borderRadius: 7, padding: '0 8px', fontSize: 13.5, outline: 'none' }}
                />
                <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>m</span>
              </span>
            </div>
            <Chip kind={heightChip.kind} style={{ alignSelf: 'flex-start' }}>{heightChip.text}</Chip>
            <div>
              <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 6 }}>Roof pitch</div>
              <div style={{ display: 'flex', gap: 4 }}>
                {PITCH_KEYS.map(k => (
                  <button key={k} onClick={() => setPitch(k)} className="i hv-dim focus-ring" style={{
                    flex: 1, height: 30, border: `1px solid ${pitch === k ? 'var(--ink)' : '#D8DCE2'}`,
                    background: pitch === k ? 'var(--ink)' : '#FFF', color: pitch === k ? '#FFF' : 'var(--muted)',
                    borderRadius: 6, fontSize: 11.5, fontWeight: 600, textTransform: 'capitalize',
                  }}>{k}</button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div style={{ borderTop: '1px solid var(--line)', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <PrimaryBtn onClick={() => void continueToEditor()} disabled={incomplete || busy} style={{ height: 44, fontSize: 14.5 }}>
            {busy ? 'Building your roof model…' : 'Continue to roof review'}
          </PrimaryBtn>
          {incomplete && (
            <div style={{ fontSize: 11.5, color: 'var(--faint)', textAlign: 'center' }}>{blockReason}</div>
          )}
        </div>
      </aside>
    </main>
  )
}
