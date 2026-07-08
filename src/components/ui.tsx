import type { CSSProperties, ReactNode } from 'react'
import { useApp, type Screen } from '../state'

/* ---------- Source / confidence chip — the signature component ---------- */

export type ChipKind = 'green' | 'amber' | 'red'

const CHIP_COLORS: Record<ChipKind, { bg: string; line: string; ink: string; dot: string }> = {
  green: { bg: 'var(--green-bg)', line: 'var(--green-line)', ink: 'var(--green-ink)', dot: 'var(--green-dot)' },
  amber: { bg: 'var(--amber-bg)', line: 'var(--amber-line)', ink: 'var(--amber-ink)', dot: 'var(--amber-dot)' },
  red: { bg: 'var(--red-bg)', line: 'var(--red-line)', ink: 'var(--red-ink)', dot: 'var(--red-dot)' },
}

export function Chip({ kind, children, title, style }: {
  kind: ChipKind; children: ReactNode; title?: string; style?: CSSProperties
}) {
  const c = CHIP_COLORS[kind]
  return (
    <span title={title} style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, background: c.bg,
      border: `1px solid ${c.line}`, borderRadius: 999, padding: '4px 10px',
      fontFamily: 'var(--mono)', fontSize: 11, color: c.ink, lineHeight: 1.35, ...style,
    }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: c.dot, flex: 'none' }} />
      {children}
    </span>
  )
}

/* ---------- Toggle ---------- */

export function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label?: string }) {
  return (
    <span
      role="switch" aria-checked={on} aria-label={label} tabIndex={0} onClick={onClick}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } }}
      className="i focus-ring"
      style={{
        width: 36, height: 20, borderRadius: 999, background: on ? 'var(--amber)' : 'var(--line-strong)',
        position: 'relative', cursor: 'pointer', transition: 'background .15s', flex: 'none', display: 'inline-block',
      }}
    >
      <span style={{
        width: 16, height: 16, borderRadius: '50%', background: '#FFF', position: 'absolute',
        top: 2, left: on ? 18 : 2, transition: 'left .15s', boxShadow: '0 1px 3px rgba(0,0,0,.25)',
      }} />
    </span>
  )
}

/* ---------- Stat tile ---------- */

export function StatTile({ label, value, sub, accent, flash, loading, extra }: {
  label: string; value: ReactNode; sub: ReactNode; accent?: boolean; flash?: number
  loading?: boolean; extra?: ReactNode
}) {
  return (
    <div key={flash} style={{
      flex: accent ? 1.2 : 1, minWidth: accent ? 220 : 180,
      border: accent ? '1.5px solid var(--amber)' : '1px solid var(--line)',
      background: accent ? 'var(--amber-bg-soft)' : 'var(--card)',
      borderRadius: 8, padding: '12px 16px',
      animation: flash && !loading ? 'sq-recount .5s ease-out' : undefined,
    }}>
      <div style={{
        fontSize: 11, fontWeight: 600, color: accent ? 'var(--amber-ink)' : 'var(--faint)',
        textTransform: 'uppercase', letterSpacing: 0.5,
      }}>{label}</div>
      {loading ? (
        <>
          <div className="shimmer" style={{ height: 24, width: 110, margin: '5px 0 4px' }} />
          <div className="shimmer" style={{ height: 12, width: 150 }} />
        </>
      ) : (
        <>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 2 }}>{value}</div>
          <div style={{ fontSize: 12, color: accent ? 'var(--amber-ink)' : 'var(--faint)' }}>{sub}</div>
          {extra}
        </>
      )}
    </div>
  )
}

/* ---------- Buttons ---------- */

export function PrimaryBtn({ children, onClick, disabled, style, className }: {
  children: ReactNode; onClick?: () => void; disabled?: boolean; style?: CSSProperties; className?: string
}) {
  return (
    <button onClick={onClick} disabled={disabled} className={`i hv-dim focus-ring ${className ?? ''}`} style={{
      height: 46, border: 'none', borderRadius: 8, fontSize: 15, fontWeight: 700,
      background: disabled ? '#E9EBEE' : 'var(--amber)', color: disabled ? 'var(--disabled)' : '#FFF',
      width: '100%', ...style,
    }}>{children}</button>
  )
}

export function ConfirmBtn({ children, onClick, style }: {
  children: ReactNode; onClick?: (e: React.MouseEvent) => void; style?: CSSProperties
}) {
  return (
    <button onClick={onClick} className="i hv-dim focus-ring" style={{
      width: '100%', height: 38, border: '1.5px solid var(--green-dot)', background: '#FFF',
      color: 'var(--green-ink)', borderRadius: 7, fontSize: 13.5, fontWeight: 700, ...style,
    }}>{children}</button>
  )
}

/* ---------- Check circle ---------- */

export function CheckCircle({ size = 20 }: { size?: number }) {
  return (
    <span style={{
      width: size, height: size, borderRadius: '50%', background: 'var(--green-dot)',
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      animation: 'sq-pop .18s ease-out', flex: 'none',
    }}>
      <svg width={size / 2} height={size / 2} viewBox="0 0 10 10" fill="none">
        <path d="M1.5 5.2 4 7.7 8.5 2.6" stroke="#FFF" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    </span>
  )
}

/* ---------- Top bar with gated 4-step nav ---------- */

const STEPS: { n: number; label: string; screen: Screen }[] = [
  { n: 1, label: 'Building', screen: 'start' },
  { n: 2, label: 'Roof', screen: 'editor' },
  { n: 3, label: 'Panels', screen: 'panels' },
  { n: 4, label: 'Quote', screen: 'quote' },
]

export function TopBar() {
  const app = useApp()
  return (
    <header style={{
      height: 56, background: 'var(--card)', borderBottom: '1px solid var(--line)',
      display: 'flex', alignItems: 'center', gap: 24, padding: '0 20px',
      position: 'sticky', top: 0, zIndex: 40,
    }}>
      <div onClick={() => app.go('start')} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', flex: 'none' }}>
        <span style={{ width: 22, height: 22, borderRadius: 6, background: 'var(--ink)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ width: 9, height: 9, borderRadius: '50%', background: 'var(--amber)' }} />
        </span>
        <span style={{ fontWeight: 700, fontSize: 16, letterSpacing: -0.2 }}>SolQuote</span>
      </div>

      <nav style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 1, justifyContent: 'center' }}>
        {STEPS.map((s, i) => {
          const active = s.n === app.activeStep
          const reached = s.n <= app.maxReached
          return (
            <span key={s.n} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                onClick={() => reached && app.go(s.screen)} disabled={!reached}
                title={reached ? `Go to ${s.label}` : 'Complete earlier steps first'}
                className={reached ? 'i hv-dim focus-ring' : undefined}
                style={{
                  display: 'flex', alignItems: 'center', gap: 7, border: 'none',
                  background: active ? '#F0F2F5' : 'transparent', borderRadius: 999, padding: '6px 12px',
                  fontSize: 13, fontWeight: active ? 700 : 500,
                  color: reached ? 'var(--ink)' : 'var(--disabled)',
                  cursor: reached ? 'pointer' : 'default',
                }}
              >
                <span style={{
                  width: 18, height: 18, borderRadius: '50%', display: 'inline-flex',
                  alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700,
                  background: active ? 'var(--amber)' : reached ? 'var(--ink)' : '#D8DCE2', color: '#FFF',
                }}>{s.n}</span>
                <span>{s.label}</span>
              </button>
              {i < STEPS.length - 1 && <span style={{ color: 'var(--line-strong)', fontSize: 11, margin: '0 2px' }}>›</span>}
            </span>
          )
        })}
      </nav>

      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flex: 'none' }}>
        {app.pro && (
          <button onClick={() => app.go('dashboard')} className="i hv-dim focus-ring" style={{
            border: 'none', background: 'transparent', fontSize: 13, fontWeight: 600,
            color: 'var(--ink)', padding: '6px 8px', borderRadius: 6,
          }}>Projects</button>
        )}
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--faint)', fontFamily: 'var(--mono)' }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--green-dot)' }} />
          Saved just now
        </span>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none' }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>Pro mode</span>
          <Toggle on={app.pro} onClick={() => app.setPro(!app.pro)} label="Pro mode" />
        </label>
      </div>
    </header>
  )
}

/* ---------- Obstruction metadata shared by editor + palette ---------- */

export const OBSTRUCTION_META: Record<string, { glyph: string; label: string }> = {
  chimney: { glyph: '▤', label: 'Chimney' },
  vent: { glyph: '◍', label: 'Vent' },
  skylight: { glyph: '◱', label: 'Skylight' },
  ac_unit: { glyph: '▣', label: 'AC unit' },
}
