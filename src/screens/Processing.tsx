import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useApp } from '../state'
import { Chip } from '../components/ui'
import { imageryUrl } from '../components/canvas'

export function Processing() {
  const app = useApp()
  const [step, setStep] = useState(0)
  const [steps, setSteps] = useState<string[]>([
    'Finding your building', 'Checking imagery quality', 'Tracing roof faces',
    'Spotting obstructions', 'Drafting your roof model',
  ])
  const stopped = useRef(false)

  useEffect(() => {
    stopped.current = false
    const poll = async () => {
      if (!app.jobId || stopped.current) return
      try {
        const progress = await api.getJob(app.jobId)
        if (stopped.current) return
        setSteps(progress.steps)
        setStep(progress.step)
        if (progress.location) app.setLocation(progress.location)
        if (progress.status === 'complete' && progress.roof_model) {
          app.setRoofModel(progress.roof_model)
          app.go('editor')
          return
        }
        if (progress.status === 'no_imagery') {
          app.go('noimagery')
          return
        }
      } catch { /* transient poll error — keep trying */ }
      setTimeout(poll, 450)
    }
    void poll()
    return () => { stopped.current = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.jobId])

  return (
    <main style={{
      flex: 1, position: 'relative', display: 'flex', alignItems: 'center',
      justifyContent: 'center', overflow: 'hidden', minHeight: 'calc(100vh - 56px)',
    }}>
      <div style={{ position: 'absolute', inset: 0, background: '#747B6C' }}>
        <div style={{ position: 'absolute', inset: '-10%', background: 'linear-gradient(115deg,#79826F,#828A79 40%,#767E6E)', transform: 'scale(1.25)' }} />
        {app.location && (
          <img
            src={imageryUrl(app.location, { x: 0, y: 0 }, app.project?.id)} alt=""
            style={{
              position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover',
              opacity: 0, transition: 'opacity .7s ease, transform 6s ease-out', transform: 'scale(1.06)',
            }}
            onLoad={e => { const el = e.target as HTMLImageElement; el.style.opacity = '1'; el.style.transform = 'scale(1)' }}
            onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
          />
        )}
        <div style={{ position: 'absolute', left: '38%', top: '32%', width: '24%', height: '32%', borderRadius: 4, boxShadow: '0 0 0 3000px rgba(27,36,48,.34)' }} />
        <div style={{ position: 'absolute', left: '38%', top: '32%', width: '24%', height: '32%', border: '2px solid rgba(232,147,12,.9)', borderRadius: 4, animation: 'sq-pulse 1.1s ease-in-out infinite alternate', overflow: 'hidden' }}>
          {/* scan sweep — the AI is "reading" the roof */}
          <div style={{
            position: 'absolute', left: 0, right: 0, height: 3,
            background: 'linear-gradient(90deg, transparent, rgba(232,147,12,.95), transparent)',
            boxShadow: '0 0 12px rgba(232,147,12,.8)',
            animation: 'scanSweep 1.8s ease-in-out infinite',
          }} />
        </div>
      </div>

      <div style={{
        position: 'relative', width: 420, maxWidth: 'calc(100% - 32px)', background: 'var(--card)',
        border: '1px solid var(--line)', borderRadius: 8, boxShadow: '0 12px 32px rgba(27,36,48,.18)',
        padding: 24, display: 'flex', flexDirection: 'column', gap: 18,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>Drafting your roof model</div>
          {app.location?.matched === false
            ? <Chip kind="amber">Address not matched — showing default area</Chip>
            : <Chip kind="green">Imagery: Esri World Imagery · high res</Chip>}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {steps.map((label, i) => {
            const done = step > i
            const active = step === i
            return (
              <div key={label} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', fontSize: 14,
                color: done || active ? 'var(--ink)' : 'var(--disabled)', fontWeight: active ? 600 : 400,
              }}>
                <span style={{
                  width: 20, height: 20, borderRadius: '50%', flex: 'none', display: 'flex',
                  alignItems: 'center', justifyContent: 'center',
                  background: done ? 'var(--green-dot)' : 'transparent',
                  border: done || active ? 'none' : '1.5px solid #D8DCE2',
                }}>
                  {done && (
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" style={{ animation: 'sq-pop .18s ease-out' }}>
                      <path d="M1.5 5.2 4 7.7 8.5 2.6" stroke="#FFF" strokeWidth="1.8" strokeLinecap="round" />
                    </svg>
                  )}
                  {active && (
                    <span style={{
                      width: 9, height: 9, border: '2px solid var(--amber)', borderTopColor: 'transparent',
                      borderRadius: '50%', animation: 'sq-spin .7s linear infinite', display: 'inline-block',
                    }} />
                  )}
                </span>
                <span>{label}</span>
              </div>
            )
          })}
        </div>

        <div style={{
          fontSize: 12, color: 'var(--faint)', borderTop: '1px solid var(--row-line)', paddingTop: 12,
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        }}>
          <span>{app.project?.address}</span>
          <a onClick={() => app.go('noimagery')} style={{ fontSize: 11, color: 'var(--faint)' }}>imagery unavailable?</a>
        </div>
      </div>
    </main>
  )
}
