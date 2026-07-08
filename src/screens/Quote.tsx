import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useApp } from '../state'
import { useCountUp } from '../hooks'
import { Chip, PrimaryBtn } from '../components/ui'
import { HatchDefs, ImageryLayer, modelBounds, pointsAttr, toPx } from '../components/canvas'
import type { Point, Quote as QuoteT } from '../types'

const TIERS = ['good', 'better', 'best'] as const

function centroid(poly: Point[]): Point {
  const n = poly.length
  return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n]
}

export function Quote() {
  const app = useApp()
  const model = app.roofModel
  const [tier, setTier] = useState<(typeof TIERS)[number]>('better')
  const [quote, setQuote] = useState<QuoteT | null>(null)
  const [openItem, setOpenItem] = useState<string | null>(null)
  const [emailed, setEmailed] = useState(false)
  const [booked, setBooked] = useState(false)
  const seq = useRef(0)
  const animatedPrice = useCountUp(quote?.net_price ?? 0, 650)

  useEffect(() => {
    if (!model) return
    const mySeq = ++seq.current
    api.quote(model, app.options, tier, app.project?.id)
      .then(q => { if (seq.current === mySeq) setQuote(q) })
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, app.options, tier])

  if (!model) return <main style={{ padding: 40 }}>No roof model yet — start from the Building step.</main>

  const layout = quote?.layout
  const activeFaceIds = new Set(layout?.placements.filter(p => p.active).map(p => p.face_id))
  const facesUsed = model.faces.filter(f => activeFaceIds.has(f.id)).map(f => f.name.replace(' face', '')).join(', ') || '—'
  const today = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  const currencySymbol = quote ? quote.net_price_display.replace(/[\d,.\s].*$/, '') || '$' : '$'
  const priceDisplay = quote ? `${currencySymbol}${Math.round(animatedPrice).toLocaleString('en-US')}` : null

  // Frame the snapshot around the actual building (HD outlines vary in size).
  const bounds = modelBounds(model)
  const [vx0, vy0] = toPx([bounds.minX - 2.5, bounds.maxY + 2.5])
  const [vx1, vy1] = toPx([bounds.maxX + 2.5, bounds.minY - 2.5])
  const snapshotViewBox = `${vx0.toFixed(0)} ${vy0.toFixed(0)} ${(vx1 - vx0).toFixed(0)} ${(vy1 - vy0).toFixed(0)}`

  return (
    <main style={{ flex: 1, display: 'flex', justifyContent: 'center', padding: '32px 20px 48px' }}>
      <div style={{ width: 1020, maxWidth: '100%', display: 'flex', gap: 24, alignItems: 'flex-start', flexWrap: 'wrap' }}>

        {/* left: snapshot + summary */}
        <div style={{ flex: 1.1, minWidth: 340, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ background: '#FFF', border: '1px solid var(--line)', borderRadius: 8, overflow: 'hidden' }}>
            <svg viewBox={snapshotViewBox} preserveAspectRatio="xMidYMid slice"
                 style={{ width: '100%', maxHeight: 300, display: 'block', background: 'var(--canvas)' }}>
              <HatchDefs />
              <rect x="-2000" y="-2000" width="5000" height="5000" fill="var(--ground)" />
              {app.location && <ImageryLayer loc={app.location} shift={app.imageryShift} projectId={app.project?.id} dim />}
              {model.faces.map(f => (
                <polygon key={f.id} points={pointsAttr(f.polygon)} fill={activeFaceIds.has(f.id) ? 'rgba(43,52,66,.55)' : 'rgba(90,100,116,.45)'} />
              ))}
              {layout?.placements.filter(p => p.active).map(p => (
                <polygon key={p.id} points={pointsAttr(p.corners)} fill="rgba(232,147,12,.92)" stroke="rgba(255,255,255,.55)" strokeWidth="1" />
              ))}
              {model.obstructions.map(o => {
                const c = toPx(centroid(o.polygon))
                return o.type === 'vent'
                  ? <circle key={o.id} cx={c[0]} cy={c[1]} r={10} fill="rgba(27,36,48,.5)" stroke="#FFF" strokeWidth="1.2" />
                  : <polygon key={o.id} points={pointsAttr(o.polygon)} fill="rgba(27,36,48,.5)" stroke="#FFF" strokeWidth="1.2" />
              })}
            </svg>
            <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 14, fontWeight: 700 }}>{app.project?.address ?? 'Your building'}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px', fontSize: 13, color: '#3A4454' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--faint)' }}>System</span>
                  <strong>{layout ? `${layout.active_panels} × ${layout.panel.watts} W · ${layout.system_kw.toFixed(1)} kW` : '…'}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--faint)' }}>Yearly output</span>
                  <strong>{layout ? `${Math.round(layout.yearly_kwh).toLocaleString()} kWh` : '…'}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--faint)' }}>Roof faces used</span>
                  <strong>{facesUsed}</strong>
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--faint)' }}>Bill coverage</span>
                    <strong>{layout && layout.bill_coverage_pct > 0 ? `~${layout.bill_coverage_pct}%` : '—'}</strong>
                  </div>
                  {layout && layout.bill_coverage_pct > 0 && (
                    <div className="bar-track" style={{ marginTop: 5 }}>
                      <div className="bar-fill" style={{ width: `${layout.bill_coverage_pct}%` }} />
                    </div>
                  )}
                </div>
              </div>
              <Chip kind="green" style={{ alignSelf: 'flex-start', marginTop: 2 }}>
                Roof confirmed by you · {today}
              </Chip>
            </div>
          </div>

          <div style={{
            border: '1.5px solid var(--line-strong)', borderRadius: 8, background: '#FFF',
            padding: '14px 16px', fontSize: 13, color: '#3A4454', lineHeight: 1.6,
          }}>
            <strong>This is a remote estimate</strong> based on imagery and your inputs. Final price
            confirmed after a site survey — typically within ±10%.
          </div>
        </div>

        {/* right: quote card */}
        <div style={{
          flex: 1, minWidth: 360, background: '#FFF', border: '1px solid var(--line)',
          borderRadius: 8, boxShadow: '0 8px 28px rgba(27,36,48,.08)', overflow: 'hidden',
        }}>
          <div style={{ padding: '20px 20px 0', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', border: '1.5px solid var(--line-strong)', borderRadius: 8, overflow: 'hidden' }}>
              {TIERS.map((t, i) => (
                <button key={t} onClick={() => setTier(t)} className="i hv-dim focus-ring" style={{
                  flex: 1, height: 38, border: 'none', fontSize: 13, fontWeight: 700,
                  background: tier === t ? 'var(--ink)' : '#FFF', color: tier === t ? '#FFF' : 'var(--muted)',
                  borderLeft: i > 0 ? '1px solid var(--line)' : 'none', textTransform: 'capitalize',
                }}>{t}</button>
              ))}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                {priceDisplay ? (
                  <span style={{ fontSize: 40, fontWeight: 700, letterSpacing: -0.5, fontVariantNumeric: 'tabular-nums' }}>{priceDisplay}</span>
                ) : (
                  <span className="shimmer" style={{ display: 'inline-block', height: 42, width: 170 }} />
                )}
                <span style={{
                  fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--faint)',
                  border: '1px solid var(--line)', borderRadius: 4, padding: '2px 6px',
                }}>ESTIMATE</span>
              </div>
              <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>
                after incentives · {quote?.tier_blurb ?? ''}
              </div>
            </div>
          </div>

          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column' }}>
            {!quote && [0, 1, 2, 3, 4, 5].map(i => (
              <div key={i} style={{ borderBottom: '1px solid var(--row-line)', padding: '13px 0' }}>
                <div className="shimmer" style={{ height: 14, width: `${58 - i * 4}%` }} />
              </div>
            ))}
            {quote?.line_items.map((li, i) => (
              <div key={`${tier}-${li.id}`} className="rise" style={{ borderBottom: '1px solid var(--row-line)', animationDelay: `${i * 55}ms` }}>
                <div
                  onClick={() => setOpenItem(openItem === li.id ? null : li.id)}
                  style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
                    padding: '11px 0', fontSize: 13.5, cursor: 'pointer',
                  }}
                >
                  <span style={{ color: '#3A4454', display: 'flex', alignItems: 'center', gap: 6 }}>
                    {li.label}
                    <span style={{
                      fontFamily: 'var(--mono)', fontSize: 9.5,
                      color: openItem === li.id ? 'var(--amber-ink)' : 'var(--disabled)',
                      border: `1px solid ${openItem === li.id ? 'var(--amber-line)' : 'var(--line)'}`,
                      borderRadius: 3, padding: '1px 4px', whiteSpace: 'nowrap',
                    }}>how we got this</span>
                  </span>
                  <strong style={{ fontSize: 13.5, color: li.negative ? 'var(--green-ink)' : 'var(--ink)' }}>{li.value_display}</strong>
                </div>
                {openItem === li.id && (
                  <div style={{
                    fontFamily: 'var(--mono)', fontSize: 11.5, color: 'var(--muted)', background: 'var(--bg)',
                    borderRadius: 6, padding: '8px 10px', margin: '0 0 10px', lineHeight: 1.5,
                  }}>{li.formula}</div>
                )}
              </div>
            ))}
            {app.pro && quote && (
              <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--faint)', padding: '8px 0 0' }}>
                Incentive rules: region config {quote.region_config_version} · {quote.region_label}
              </div>
            )}
          </div>

          <div style={{ padding: '0 20px 20px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 10 }}>
              <PrimaryBtn onClick={() => setEmailed(true)} style={{ flex: 1, fontSize: 14 }}>
                {emailed ? 'Sent ✓' : 'Email me this quote'}
              </PrimaryBtn>
              <button onClick={() => setBooked(true)} className="i hv-dim focus-ring" style={{
                flex: 1, height: 46, border: '1.5px solid var(--ink)', borderRadius: 8,
                background: '#FFF', color: 'var(--ink)', fontSize: 14, fontWeight: 700,
              }}>{booked ? 'Requested ✓' : 'Book a site survey'}</button>
            </div>
            <button onClick={() => window.print()} className="i hv-dim focus-ring" style={{
              height: 38, border: 'none', background: 'transparent', color: 'var(--muted)', fontSize: 13,
              fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3,
            }}>Download PDF</button>
          </div>
        </div>
      </div>
    </main>
  )
}
