import type {
  DrawingExtraction, JobProgress, LayoutOptions, LayoutResult,
  Project, Quote, RoofModel,
} from './types'

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  return res.json() as Promise<T>
}

export const api = {
  createProject: (address: string, monthly_bill: number | null) =>
    fetch('/api/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address, monthly_bill }),
    }).then(r => json<Project>(r)),

  listProjects: () => fetch('/api/projects').then(r => json<Project[]>(r)),

  saveRoofModel: (pid: string, model: RoofModel) =>
    fetch(`/api/projects/${pid}/roof-model`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(model),
    }).then(r => json<RoofModel>(r)),

  extractSatellite: (pid: string) =>
    fetch(`/api/projects/${pid}/extract/satellite`, { method: 'POST' })
      .then(r => json<{ job_id: string }>(r)),

  getJob: (jobId: string) => fetch(`/api/jobs/${jobId}`).then(r => json<JobProgress>(r)),

  extractDrawing: (pid: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return fetch(`/api/projects/${pid}/extract/drawing`, { method: 'POST', body: form })
      .then(r => json<DrawingExtraction>(r))
  },

  finalizeDrawing: (pid: string, params: {
    storeys: number; height_m: number | null; pitch_preset: string; calibrated_length_m: number
    outline_fractions?: [number, number][]
    scale_a?: [number, number]; scale_b?: [number, number]
    exact_m_per_px?: number | null
  }) =>
    fetch(`/api/projects/${pid}/roof-model/from-drawing`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
    }).then(r => json<RoofModel>(r)),

  layout: (roof_model: RoofModel, options: LayoutOptions) =>
    fetch('/api/layout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ roof_model, options }),
    }).then(r => json<LayoutResult>(r)),

  quote: (roof_model: RoofModel, options: LayoutOptions, tier: string, projectId?: string) =>
    fetch(`/api/quote${projectId ? `?project_id=${projectId}` : ''}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ roof_model, options, tier }),
    }).then(r => json<Quote>(r)),

  regions: () => fetch('/api/regions').then(r => json<{
    version: string
    regions: Record<string, {
      label: string; currency: string; fire_rule: string
      edge_setback_m: number; pathway_m: number
    }>
  }>(r)),
}
