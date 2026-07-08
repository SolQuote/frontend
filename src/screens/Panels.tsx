import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useApp } from '../state'
import { useCountUp } from '../hooks'
import { Chip, PrimaryBtn, StatTile, Toggle } from '../components/ui'
import {
  AttributionLabel, CanvasBackdrop, DrawingBackdrop, HatchDefs, ImageryLayer, ZoomControls,
  PX_PER_M, modelBounds, pointsAttr, toPx, useMapCamera,
} from '../components/canvas'
import type { LayoutResult, Point } from '../types'

function centroid(poly: Point[]): Point {
  const n = poly.length
  return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n]
}

/** Inset an axis-aligned face polygon by the setback (visual guide only —
 * the engine computes the real usable area server-side). */
function insetBBox(poly: Point[], inset: number): Point[] {
  const xs = poly.map(p => p[0]); const ys = poly.map(p => p[1])
  const x0 = Math.min(...xs) + inset, x1 = Math.max(...xs) - inset
  const y0 = Math.min(...ys) + inset, y1 = Math.max(...ys) - inset
  if (x1 <= x0 || y1 <= y0) return []
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
}

type RegionsInfo = Awaited<ReturnType<typeof api.regions>>

export function Panels() {
  const app = useApp()
  const model = app.roofModel
  const [layout, setLayout] = useState<LayoutResult | null>(null)
  const [whyOpen, setWhyOpen] = useState(false)
  const [flash, setFlash] = useState(0)
  const [regions, setRegions] = useState<RegionsInfo | null>(null)
  const seq = useRef(0)
  const svgRef = useRef<SVGSVGElement>(null)
  const camera = useMapCamera(svgRef, model != null)

  useEffect(() => {
    api.regions().then(setRegions).catch(() => {})
  }, [])

  useEffect(() => {
    if (!model) return
    const mySeq = ++seq.current
    api.layout(model, app.options).then(result => {
      if (seq.current !== mySeq) return
      setLayout(result)
      setFlash(f => f + 1)
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, app.options])

  // Numbers count up — the engine's work should feel physical. (Hooks stay
  // above the early return.)
  const nActive = useCountUp(layout?.active_panels ?? 0, 420)
  const nKw = useCountUp(layout?.system_kw ?? 0, 420)
  const nKwh = useCountUp(layout?.yearly_kwh ?? 0, 550)
  const nMax = useCountUp(layout?.max_panels ?? 0, 420)

  if (!model) return <main style={{ padding: 40 }}>No roof model yet — start from the Building step.</main>

  const target = app.options.target_count ?? layout?.recommended_panels ?? 0
  const setTarget = (n: number) => app.updateOptions({ target_count: n, excluded_panel_ids: [] })

  const togglePanel = (id: string, active: boolean) => {
    if (active) {
      app.updateOptions({ excluded_panel_ids: [...app.options.excluded_panel_ids, id] })
    } else if (app.options.excluded_panel_ids.includes(id)) {
      app.updateOptions({ excluded_panel_ids: app.options.excluded_panel_ids.filter(x => x !== id) })
    }
  }

  const orientAuto = app.options.orientation === 'auto'
  const isRecommended = layout != null && layout.active_panels === layout.recommended_panels && app.options.excluded_panel_ids.length === 0
  const isMax = layout != null && layout.active_panels === layout.max_panels
  const regionCfg = regions?.regions[app.options.region]

  const changeRegion = (key: string) => {
    app.updateOptions({ region: key, target_count: null, excluded_panel_ids: [] })
    const cfg = regions?.regions[key]
    if (cfg) {
      // Market rules live in config, not code (research/04 §2): swap the
      // model's setbacks to the selected market and let the engine recompute.
      app.setRoofModel(prev => prev ? {
        ...prev,
        constraints: {
          ...prev.constraints,
          edge_setback_m: cfg.edge_setback_m,
          ridge_setback_m: cfg.edge_setback_m,
        },
      } : prev)
    }
  }

  return (
    <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 'calc(100vh - 56px)' }}>
      {/* results strip */}
      <div style={{
        background: 'var(--card)', borderBottom: '1px solid var(--line)', padding: '12px 20px',
        display: 'flex', gap: 12, alignItems: 'stretch', flexWrap: 'wrap',
      }}>
        <StatTile label="Max panels" loading={!layout} value={Math.round(nMax)} sub="your roof's ceiling" />
        <StatTile
          accent flash={flash} label="Selected" loading={!layout}
          value={`${Math.round(nActive)} panels · ${nKw.toFixed(1)} kW`}
          sub={layout && layout.bill_coverage_pct > 0 ? `covers ~${layout.bill_coverage_pct}% of your bill` : 'set your bill on step 1 for coverage'}
          extra={layout && layout.bill_coverage_pct > 0 ? (
            <div className="bar-track" style={{ marginTop: 7 }}>
              <div className="bar-fill" style={{ width: `${layout.bill_coverage_pct}%` }} />
            </div>
          ) : undefined}
        />
        <StatTile
          label="Est. yearly output" loading={!layout}
          value={`${Math.round(nKwh).toLocaleString()} kWh`}
          sub={<a onClick={() => setWhyOpen(v => !v)}>Why this layout?</a>}
        />
      </div>

      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {/* canvas */}
        <div style={{
          flex: 1, position: 'relative', minHeight: 0, overflow: 'hidden',
          background: 'radial-gradient(130% 95% at 50% 45%, #46505C 0%, var(--canvas) 55%, #222A33 100%)',
        }}>
          <svg
            ref={svgRef} viewBox="0 0 1000 620" preserveAspectRatio="xMidYMid meet"
            style={{
              width: '100%', height: '100%', display: 'block',
              cursor: camera.panning ? 'grabbing' : undefined, touchAction: 'none',
            }}
            onPointerDown={e => camera.startPan(e)}
            onPointerMove={e => camera.movePan(e)}
            onPointerUp={() => camera.endPan()}
          >
            <HatchDefs />
            {/* world group — everything inside pans/zooms with the camera */}
            <g transform={camera.transform}>
            <CanvasBackdrop dim />
            {app.location && <ImageryLayer loc={app.location} shift={app.imageryShift} projectId={app.project?.id} dim windowPx={camera.imgWin} />}
            {model.source.type === 'drawing' && model.drawing_ref && app.drawingUrl && (
              <DrawingBackdrop url={app.drawingUrl} rect={model.drawing_ref} dim />
            )}

            {/* faces, dimmed */}
            {model.faces.map(f => (
              <g key={f.id}>
                <polygon points={pointsAttr(f.polygon)} fill="rgba(43,52,66,.45)" />
                {/* setback guide */}
                <polygon points={pointsAttr(f.polygon)} fill="url(#sq-setback)" opacity=".5" />
                {insetBBox(f.polygon, model.constraints.edge_setback_m).length > 0 && (
                  <polygon
                    points={pointsAttr(insetBBox(f.polygon, model.constraints.edge_setback_m))}
                    fill="rgba(27,36,48,.35)" stroke="rgba(255,255,255,.4)" strokeWidth="1" strokeDasharray="3 3"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </g>
            ))}

            {/* panels — cascade in as the engine places them; a click that was
                actually a camera pan is ignored */}
            {layout?.placements.map((p, i) => (
              <polygon
                key={`${flash}-${p.id}`} points={pointsAttr(p.corners)}
                className="panel-in"
                fill={p.active ? 'rgba(232,147,12,.92)' : 'rgba(255,255,255,.07)'}
                stroke={p.active ? 'rgba(255,255,255,.6)' : 'rgba(255,255,255,.25)'}
                strokeWidth="1.2" vectorEffect="non-scaling-stroke"
                style={{ cursor: 'pointer', animationDelay: `${Math.min(i, 30) * 18}ms` }}
                onClick={() => { if (!camera.wasPan()) togglePanel(p.id, p.active) }}
              />
            ))}

            {/* obstructions + clearance rings */}
            {model.obstructions.map(o => {
              const c = toPx(centroid(o.polygon))
              const r = o.type === 'vent' ? 0.35 * PX_PER_M : 0
              return (
                <g key={o.id}>
                  {o.type === 'vent' ? (
                    <>
                      <circle cx={c[0]} cy={c[1]} r={r + o.clearance_m * PX_PER_M} fill="none" stroke="rgba(255,255,255,.5)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
                      <circle cx={c[0]} cy={c[1]} r={r} fill="url(#sq-hatch)" stroke="#FFF" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
                    </>
                  ) : (
                    <>
                      <polygon points={pointsAttr(insetBBox(o.polygon, -o.clearance_m))} fill="none" stroke="rgba(255,255,255,.5)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
                      <polygon points={pointsAttr(o.polygon)} fill="url(#sq-hatch)" stroke="#FFF" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
                    </>
                  )}
                </g>
              )
            })}
            </g>{/* end world group */}
          </svg>

          <ZoomControls camera={camera} fit={() => camera.fitTo(modelBounds(model))} />

          <div style={{
            position: 'absolute', left: 16, bottom: 16, background: 'rgba(255,255,255,.95)',
            border: '1px solid var(--line)', borderRadius: 8, boxShadow: '0 4px 14px rgba(27,36,48,.14)',
            padding: '8px 12px', fontSize: 12, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 8,
          }}>
            <span style={{ width: 14, height: 10, background: 'var(--amber)', borderRadius: 2, border: '1px solid rgba(255,255,255,.7)', display: 'inline-block' }} />
            Click any panel to remove it — counts update instantly.
          </div>
          {app.location && <AttributionLabel />}

          {whyOpen && (
            <div style={{
              position: 'absolute', right: 16, top: 16, width: 300, background: '#FFF',
              border: '1px solid var(--line)', borderRadius: 8, boxShadow: '0 12px 32px rgba(27,36,48,.18)',
              padding: 16, fontSize: 12.5, color: '#3A4454', lineHeight: 1.55, zIndex: 5,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: 13 }}>Why this layout?</strong>
                <button onClick={() => setWhyOpen(false)} style={{ border: 'none', background: 'none', color: 'var(--faint)', fontSize: 14 }}>✕</button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div><strong>Setbacks</strong> — fire code keeps panels {model.constraints.edge_setback_m} m from the ridge and edges so crews can walk the roof.</div>
                <div><strong>Obstruction gaps</strong> — each obstruction gets a small clearance so panels aren't shaded or blocked.</div>
                <div><strong>Sunniest face first</strong> — panels fill the best-oriented confirmed face before any other.</div>
              </div>
            </div>
          )}
        </div>

        {/* right controls */}
        <aside style={{ width: 340, background: 'var(--card)', borderLeft: '1px solid var(--line)', display: 'flex', flexDirection: 'column', flex: 'none' }}>
          <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>System size</div>
              <div style={{ display: 'flex', border: '1.5px solid var(--line-strong)', borderRadius: 8, overflow: 'hidden' }}>
                <button onClick={() => layout && setTarget(layout.recommended_panels)} className="i hv-dim focus-ring" style={{
                  flex: 1, height: 38, border: 'none', fontSize: 12.5, fontWeight: 700,
                  background: isRecommended ? 'var(--ink)' : '#FFF', color: isRecommended ? '#FFF' : 'var(--muted)',
                }}>Recommended · {layout?.recommended_panels ?? '…'}</button>
                <button onClick={() => layout && setTarget(layout.max_panels)} className="i hv-dim focus-ring" style={{
                  flex: 1, height: 38, border: 'none', borderLeft: '1px solid var(--line)', fontSize: 12.5, fontWeight: 700,
                  background: isMax && !isRecommended ? 'var(--ink)' : '#FFF', color: isMax && !isRecommended ? '#FFF' : 'var(--muted)',
                }}>Max · {layout?.max_panels ?? '…'}</button>
              </div>
              <input
                type="range" min={Math.min(4, layout?.max_panels ?? 4)} max={layout?.max_panels ?? 4}
                value={Math.min(target, layout?.max_panels ?? target)} className="range focus-ring"
                onChange={e => setTarget(+e.target.value)}
                style={{
                  width: '100%', margin: '16px 0 6px',
                  background: layout ? `linear-gradient(to right, var(--amber) ${Math.round(
                    ((Math.min(target, layout.max_panels) - Math.min(4, layout.max_panels)) /
                      Math.max(1, layout.max_panels - Math.min(4, layout.max_panels))) * 100)}%, var(--line) 0)` : undefined,
                }}
                aria-label="Panel count"
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--faint)' }}>
                <span>{Math.min(4, layout?.max_panels ?? 4)}</span>
                <span>{layout?.active_panels ?? '…'} panels</span>
                <span>{layout?.max_panels ?? '…'}</span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>Orientation</div>
                <div style={{ fontSize: 12, color: 'var(--faint)' }}>
                  {orientAuto ? 'Auto — portrait / landscape per face' : 'Locked to landscape'}
                </div>
              </div>
              <Toggle on={orientAuto} onClick={() => app.updateOptions({ orientation: orientAuto ? 'landscape' : 'auto', excluded_panel_ids: [] })} label="Orientation auto" />
            </div>

            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>Panel product</div>
              <select
                value={app.options.panel_watts} className="select i focus-ring"
                onChange={e => app.updateOptions({ panel_watts: +e.target.value, excluded_panel_ids: [] })}
                style={{ width: '100%', height: 42, border: '1.5px solid var(--line-strong)', borderRadius: 8, fontSize: 13.5, background: '#FFF', padding: '0 10px' }}
              >
                <option value={400}>400 W · 1.72 × 1.13 m — value</option>
                <option value={440}>440 W · 1.76 × 1.13 m — standard</option>
                <option value={470}>470 W · 1.81 × 1.13 m — premium</option>
              </select>
            </div>

            {app.pro && (
              <>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>Market rules</div>
                  <select
                    value={app.options.region} onChange={e => changeRegion(e.target.value)} className="select i focus-ring"
                    style={{ width: '100%', height: 38, border: '1.5px solid var(--line-strong)', borderRadius: 8, fontSize: 13, background: '#FFF', padding: '0 10px' }}
                  >
                    {Object.entries(regions?.regions ?? {}).map(([key, cfg]) => (
                      <option key={key} value={key}>{cfg.label}</option>
                    ))}
                  </select>
                </div>
                <div style={{
                  border: '1px dashed var(--line-strong)', borderRadius: 8, padding: '10px 12px',
                  fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--muted)', lineHeight: 1.6,
                }}>
                  {regionCfg?.fire_rule ?? 'US residential — IRC R324.6'}<br />
                  edge/ridge {model.constraints.edge_setback_m} m
                  {regionCfg && regionCfg.pathway_m > 0 ? ` · pathways ${regionCfg.pathway_m} m` : ' · no fire pathways'}<br />
                  obstruction clearance 0.30 m<br />
                  row gap {model.constraints.panel_gap_m} m · module {app.options.panel_watts} W
                </div>
              </>
            )}

            <Chip kind="green" style={{ alignSelf: 'flex-start' }}>Layout from your confirmed roof</Chip>
          </div>

          <div style={{ borderTop: '1px solid var(--line)', padding: '14px 16px' }}>
            <PrimaryBtn onClick={() => app.go('quote')} disabled={!layout || layout.active_panels === 0}>
              See my quote
            </PrimaryBtn>
          </div>
        </aside>
      </div>
    </main>
  )
}
