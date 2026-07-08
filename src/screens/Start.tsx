import { useRef, useState } from 'react'
import { api } from '../api'
import { useApp } from '../state'
import { HeroCanvas } from '../components/HeroCanvas'

export function Start() {
  const app = useApp()
  // Default to a real address so the aerial imagery shows an actual roof;
  // fictional addresses still work (geocoder falls back to the default area).
  const [address, setAddress] = useState('4936 NE 25th Ave, Portland, OR')
  const [bill, setBill] = useState('165')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const startSatellite = async () => {
    if (!address.trim() || busy) return
    setBusy(true)
    try {
      const project = await api.createProject(address.trim(), Number(bill) || null)
      app.setProject(project)
      app.updateOptions({ monthly_bill: Number(bill) || null })
      const { job_id } = await api.extractSatellite(project.id)
      app.setJobId(job_id)
      app.go('processing')
    } finally {
      setBusy(false)
    }
  }

  const startUpload = async (file: File) => {
    setBusy(true)
    try {
      const project = await api.createProject(address.trim() || 'Uploaded drawing', Number(bill) || null)
      app.setProject(project)
      app.updateOptions({ monthly_bill: Number(bill) || null })
      const extraction = await api.extractDrawing(project.id, file)
      app.setExtraction(extraction)
      // Only real raster images can preview in an <img>. Guard by extension, not
      // MIME: browsers report .dxf as image/vnd.dxf, which would render a broken
      // image over the canvas. PDFs use the backend-rendered page-1 preview; DXF
      // has no preview and falls back to the plain drawing backdrop.
      const raster = /\.(png|jpe?g|webp|gif)$/i.test(file.name)
      app.setDrawingUrl(raster ? URL.createObjectURL(file) : (extraction.preview_url ?? null))
      app.go('calibrate')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main style={{
      flex: 1, position: 'relative', display: 'flex', alignItems: 'center',
      justifyContent: 'center', overflow: 'hidden', minHeight: 'calc(100vh - 56px)',
    }}>
      {/* generative dusk neighborhood — the AI quoting roofs behind the form */}
      <HeroCanvas />

      <div style={{ position: 'relative', width: 460, maxWidth: 'calc(100% - 32px)', display: 'flex', flexDirection: 'column', gap: 14, margin: '48px 0' }}>
        <div style={{
          background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 8,
          boxShadow: '0 24px 64px rgba(8,12,18,.55), 0 4px 16px rgba(8,12,18,.35)', padding: '28px 28px 24px',
          display: 'flex', flexDirection: 'column', gap: 18,
        }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: -0.3 }}>Find your building</h1>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--muted)', lineHeight: 1.5 }}>
              We'll draft your roof from satellite imagery. You confirm it before anything is priced.
            </p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="sq-address" style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>Address</label>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 10, border: '1.5px solid var(--line-strong)',
              borderRadius: 8, padding: '0 14px', height: 52, background: '#FFF',
            }}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ flex: 'none' }}>
                <circle cx="8" cy="6.5" r="2" stroke="var(--faint)" strokeWidth="1.5" />
                <path d="M8 14c2.8-2.8 4.5-5 4.5-7.4A4.5 4.5 0 0 0 3.5 6.6C3.5 9 5.2 11.2 8 14z" stroke="var(--faint)" strokeWidth="1.5" />
              </svg>
              <input
                id="sq-address" value={address} onChange={e => setAddress(e.target.value)}
                placeholder="Start typing your address…" className="focus-ring"
                style={{ flex: 1, border: 'none', outline: 'none', fontSize: 16, color: 'var(--ink)', background: 'transparent' }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="sq-bill" style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>Average monthly electricity bill</label>
            <div style={{
              display: 'flex', alignItems: 'center', border: '1.5px solid var(--line-strong)',
              borderRadius: 8, height: 48, background: '#FFF', overflow: 'hidden',
            }}>
              <span style={{
                width: 44, alignSelf: 'stretch', display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: 'var(--bg)', borderRight: '1px solid var(--line)', fontSize: 15, fontWeight: 600, color: 'var(--muted)',
              }}>$</span>
              <input
                id="sq-bill" value={bill} onChange={e => setBill(e.target.value.replace(/[^0-9.]/g, ''))}
                inputMode="numeric"
                style={{ flex: 1, border: 'none', outline: 'none', fontSize: 16, padding: '0 14px', color: 'var(--ink)', background: 'transparent' }}
              />
            </div>
            <div style={{ fontSize: 12, color: 'var(--faint)' }}>Used to recommend your system size — not shared.</div>
          </div>

          <button onClick={startSatellite} disabled={busy} className="i hv-dim focus-ring" style={{
            height: 50, border: 'none', borderRadius: 8, background: 'var(--amber)',
            color: '#FFF', fontSize: 16, fontWeight: 700, letterSpacing: 0.1, opacity: busy ? 0.7 : 1,
          }}>{busy ? 'Starting…' : 'Check my roof'}</button>
          <div style={{ fontSize: 12, color: 'var(--faint)', textAlign: 'center', marginTop: -6 }}>
            Takes about 2 minutes. No site visit needed for an estimate.
          </div>
        </div>

        <div
          onClick={() => fileRef.current?.click()}
          className="i hv-raise"
          style={{
            background: 'rgba(255,255,255,.85)', border: '1px dashed var(--line-strong)', borderRadius: 8,
            padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer',
          }}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
            <path d="M9 12V3.5M9 3.5 5.8 6.7M9 3.5l3.2 3.2" stroke="var(--muted)" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M3 12.5V14a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 15 14v-1.5" stroke="var(--muted)" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink)' }}>Have a roof or floor plan instead? Upload a drawing</div>
            <div style={{ fontSize: 12, color: 'var(--faint)', fontFamily: 'var(--mono)', marginTop: 2 }}>PDF · DXF · PNG · JPG</div>
          </div>
          <span style={{ color: 'var(--faint)', fontSize: 15 }}>›</span>
          <input
            ref={fileRef} type="file" accept=".pdf,.dxf,.dwg,.png,.jpg,.jpeg" hidden
            onChange={e => { const f = e.target.files?.[0]; if (f) void startUpload(f) }}
          />
        </div>
      </div>
    </main>
  )
}
