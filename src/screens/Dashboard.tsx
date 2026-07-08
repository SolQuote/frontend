import { useEffect, useState } from 'react'
import { api } from '../api'
import { useApp } from '../state'
import type { Project } from '../types'

const STATUS_STYLE: Record<string, { label: string; bg: string; ink: string }> = {
  draft_roof: { label: 'Draft roof', bg: '#F0F2F5', ink: 'var(--muted)' },
  awaiting_review: { label: 'Awaiting review', bg: 'var(--amber-bg)', ink: 'var(--amber-ink)' },
  quoted: { label: 'Quoted', bg: 'var(--green-bg)', ink: 'var(--green-ink)' },
  survey_booked: { label: 'Survey booked', bg: 'var(--blue-bg)', ink: 'var(--blue-ink)' },
  blocked: { label: 'Blocked', bg: 'var(--red-bg)', ink: 'var(--red-ink)' },
}

const CHIP_MINI: Record<string, { bg: string; line: string; ink: string; dot: string }> = {
  green: { bg: 'var(--green-bg)', line: 'var(--green-line)', ink: 'var(--green-ink)', dot: 'var(--green-dot)' },
  amber: { bg: 'var(--amber-bg)', line: 'var(--amber-line)', ink: 'var(--amber-ink)', dot: 'var(--amber-dot)' },
  red: { bg: 'var(--red-bg)', line: 'var(--red-line)', ink: 'var(--red-ink)', dot: 'var(--red-dot)' },
}

function MiniChip({ kind, text }: { kind: string; text: string }) {
  const c = CHIP_MINI[kind] ?? CHIP_MINI.amber
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, background: c.bg,
      border: `1px solid ${c.line}`, borderRadius: 999, padding: '2px 8px',
      fontFamily: 'var(--mono)', fontSize: 10.5, color: c.ink, whiteSpace: 'nowrap',
    }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: c.dot, flex: 'none' }} />
      {text}
    </span>
  )
}

const GRID = '64px 1.6fr 130px 76px 100px 130px 140px'

export function Dashboard() {
  const app = useApp()
  const [projects, setProjects] = useState<Project[]>([])
  const [attention, setAttention] = useState(false)

  useEffect(() => {
    api.listProjects().then(setProjects).catch(() => {})
  }, [])

  const rows = projects.filter(p => !attention || p.summary.attention)
  const attentionCount = projects.filter(p => p.summary.attention).length

  const openProject = async (p: Project) => {
    app.setProject(p)
    if (p.location) app.setLocation(p.location)
    app.updateOptions({ monthly_bill: p.monthly_bill ?? 165, target_count: null, excluded_panel_ids: [] })
    if (p.status === 'blocked') {
      app.go('noimagery')
      return
    }
    if (p.roof_model) {
      app.setRoofModel(p.roof_model)
      app.go('editor')
      return
    }
    // Seeded demo rows have no roof model yet — run the extraction flow for them.
    const { job_id } = await api.extractSatellite(p.id)
    app.setJobId(job_id)
    app.go('processing')
  }

  return (
    <main style={{
      flex: 1, padding: '28px 32px 48px', display: 'flex', flexDirection: 'column',
      gap: 16, maxWidth: 1280, width: '100%', margin: '0 auto',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, letterSpacing: -0.3 }}>Quote projects</h1>
          <div style={{ fontSize: 13, color: 'var(--faint)', marginTop: 2 }}>
            {rows.length} projects · sorted by last activity
          </div>
        </div>
        <span style={{ flex: 1 }} />
        <button onClick={() => setAttention(v => !v)} className="i hv-dim focus-ring" style={{
          display: 'flex', alignItems: 'center', gap: 8, height: 38,
          border: `1.5px solid ${attention ? 'var(--amber-dot)' : 'var(--line-strong)'}`,
          background: attention ? 'var(--amber-bg)' : '#FFF',
          color: attention ? 'var(--amber-ink)' : 'var(--muted)',
          borderRadius: 8, fontSize: 13, fontWeight: 600, padding: '0 14px',
        }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--amber-dot)' }} />
          Needs attention · {attentionCount}
        </button>
        <button onClick={() => app.resetFlow()} className="i hv-dim focus-ring" style={{
          height: 38, border: 'none', borderRadius: 8, background: 'var(--amber)', color: '#FFF',
          fontSize: 13.5, fontWeight: 700, padding: '0 16px',
        }}>+ New quote</button>
      </div>

      <div style={{ background: '#FFF', border: '1px solid var(--line)', borderRadius: 8, overflow: 'hidden' }}>
        <div style={{
          display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center',
          padding: '10px 16px', borderBottom: '1px solid var(--line)', fontSize: 11,
          fontWeight: 600, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: 0.5,
        }}>
          <span /><span>Address</span><span>Status</span>
          <span style={{ textAlign: 'right' }}>Panels</span><span style={{ textAlign: 'right' }}>Quote</span>
          <span>Imagery</span><span>AI values</span>
        </div>
        {rows.map(p => {
          const st = STATUS_STYLE[p.status] ?? STATUS_STYLE.draft_roof
          return (
            <div
              key={p.id} onClick={() => void openProject(p)}
              title="Open project"
              className="i hv-row"
              style={{
                display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center',
                padding: '10px 16px', borderBottom: '1px solid var(--row-line)',
                cursor: 'pointer', fontSize: 13,
              }}
            >
              <svg viewBox="0 0 48 34" style={{ width: 48, height: 34, borderRadius: 4, background: 'var(--ground)' }}>
                <rect x="10" y="7" width="28" height="20" fill="#525A50" rx="1" />
                <rect x="11" y="8" width="26" height="9" fill="rgba(90,100,116,.5)" />
                <rect x="11" y="17" width="26" height="9" fill="rgba(43,52,66,.55)" />
                {p.summary.thumb > 0 && (
                  <rect x="13" y="18.5" width={Math.min(24, p.summary.thumb)} height="6" fill="rgba(232,147,12,.95)" rx=".5" />
                )}
              </svg>
              <div>
                <div style={{ fontWeight: 600 }}>{p.address}</div>
                <div style={{ fontSize: 11.5, color: 'var(--faint)', fontFamily: 'var(--mono)', marginTop: 1 }}>
                  updated {p.summary.updated}
                </div>
              </div>
              <div>
                <span style={{
                  display: 'inline-block', background: st.bg, color: st.ink, borderRadius: 999,
                  padding: '3px 10px', fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap',
                }}>{st.label}</span>
              </div>
              <div style={{ textAlign: 'right', fontWeight: 600 }}>{p.summary.panels}</div>
              <div style={{ textAlign: 'right', fontWeight: 600 }}>{p.summary.value}</div>
              <div><MiniChip kind={p.summary.imagery} text={p.summary.imagery_text} /></div>
              <div><MiniChip kind={p.summary.ai} text={p.summary.ai_text} /></div>
            </div>
          )
        })}
      </div>
    </main>
  )
}
