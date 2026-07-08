import { useRef } from 'react'
import { api } from '../api'
import { useApp } from '../state'
import { Chip } from '../components/ui'

/** Fallback when imagery is unusable — never a dead end (research/01 §5). */
export function NoImagery() {
  const app = useApp()
  const fileRef = useRef<HTMLInputElement>(null)

  const traceManually = async () => {
    if (!app.project) return
    // Manual mode: start from a neutral rectangular draft the user reshapes.
    const model = await api.finalizeDrawing(app.project.id, {
      storeys: 2, height_m: null, pitch_preset: 'standard', calibrated_length_m: 12.4,
    })
    model.source.type = 'manual'
    model.source.scale_provenance = null
    app.setRoofModel(await api.saveRoofModel(app.project.id, model))
    app.go('editor')
  }

  const upload = async (file: File) => {
    if (!app.project) return
    const extraction = await api.extractDrawing(app.project.id, file)
    app.setExtraction(extraction)
    // Extension-guarded so a .dxf (reported as image/vnd.dxf) doesn't render a
    // broken <img> over the calibration canvas. PDFs use the backend preview. See Start.tsx.
    const raster = /\.(png|jpe?g|webp|gif)$/i.test(file.name)
    app.setDrawingUrl(raster ? URL.createObjectURL(file) : (extraction.preview_url ?? null))
    app.go('calibrate')
  }

  return (
    <main style={{
      flex: 1, position: 'relative', display: 'flex', alignItems: 'center',
      justifyContent: 'center', minHeight: 'calc(100vh - 56px)',
    }}>
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(115deg,#858A82,#8E938B)', opacity: 0.5 }} />
      <div style={{
        position: 'relative', width: 460, maxWidth: 'calc(100% - 32px)', background: '#FFF',
        border: '1px solid var(--line)', borderRadius: 8, boxShadow: '0 12px 32px rgba(27,36,48,.14)',
        padding: 28, display: 'flex', flexDirection: 'column', gap: 16,
      }}>
        <Chip kind="amber" style={{ alignSelf: 'flex-start' }}>No usable imagery at this address</Chip>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>We don't have good imagery here yet</h2>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--muted)', lineHeight: 1.55 }}>
            The most recent satellite pass is too cloudy to trace reliably. You can still get an
            accurate estimate two other ways.
          </p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button onClick={() => void traceManually()} className="i hv-raise focus-ring" style={{
            display: 'flex', alignItems: 'center', gap: 12, border: '1.5px solid var(--amber)',
            background: 'var(--amber-bg-soft)', borderRadius: 8, padding: '14px 16px', textAlign: 'left',
          }}>
            <span style={{ fontSize: 16 }}>✏</span>
            <span style={{ flex: 1 }}>
              <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: 'var(--ink)' }}>Trace it yourself — we'll help</span>
              <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                Click the corners of your roof; we handle measurements and pitch.
              </span>
            </span>
          </button>
          <button onClick={() => fileRef.current?.click()} className="i hv-raise focus-ring" style={{
            display: 'flex', alignItems: 'center', gap: 12, border: '1.5px solid var(--line-strong)',
            background: '#FFF', borderRadius: 8, padding: '14px 16px', textAlign: 'left',
          }}>
            <span style={{ fontSize: 16 }}>⇪</span>
            <span style={{ flex: 1 }}>
              <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: 'var(--ink)' }}>Upload a drawing</span>
              <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                Roof plan, floor plan or CAD file — PDF, DXF, PNG, JPG.
              </span>
            </span>
          </button>
          <input
            ref={fileRef} type="file" accept=".pdf,.dxf,.dwg,.png,.jpg,.jpeg" hidden
            onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f) }}
          />
        </div>
      </div>
    </main>
  )
}
