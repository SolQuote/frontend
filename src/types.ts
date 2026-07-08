/** TypeScript mirror of the backend contract (backend/app/schemas.py). */

export type Point = [number, number]

export type ObstructionType = 'chimney' | 'vent' | 'skylight' | 'ac_unit'
export type ValueSource = '3d_data' | 'preset' | 'user'

export interface SourceInfo {
  type: 'satellite' | 'drawing' | 'manual'
  provider: string
  imagery_date: string | null
  imagery_quality: 'high' | 'medium' | 'base' | null
  confidence: number | null
  scale_provenance: string | null
}

export interface Building {
  storeys: number
  height_m: number | null
  height_source: 'estimated' | 'user' | '3d_data'
}

export interface RoofFace {
  id: string
  name: string
  polygon: Point[]
  tilt_deg: number
  azimuth_deg: number
  tilt_source: ValueSource
  human_reviewed: boolean
  plan_area_m2: number | null
  surface_area_m2: number | null
}

export interface Obstruction {
  id: string
  type: ObstructionType
  face_id: string
  polygon: Point[]
  clearance_m: number
}

export interface Constraints {
  edge_setback_m: number
  ridge_setback_m: number
  panel_gap_m: number
}

export interface DrawingRef {
  cx: number
  cy: number
  width_m: number
  height_m: number
}

export interface RoofModel {
  schema_version: string
  source: SourceInfo
  building: Building
  faces: RoofFace[]
  obstructions: Obstruction[]
  constraints: Constraints
  drawing_ref?: DrawingRef | null
}

export interface PanelProduct {
  watts: number
  length_m: number
  width_m: number
  label: string
}

export interface LayoutOptions {
  panel_watts: number
  orientation: 'portrait' | 'landscape' | 'auto'
  excluded_panel_ids: string[]
  target_count: number | null
  region: string
  monthly_bill: number | null
}

export interface PanelPlacement {
  id: string
  face_id: string
  corners: Point[]
  orientation: 'portrait' | 'landscape'
  active: boolean
}

export interface FaceLayout {
  face_id: string
  max_panels: number
  orientation: 'portrait' | 'landscape'
  sun_factor: number
}

export interface LayoutResult {
  placements: PanelPlacement[]
  faces: FaceLayout[]
  max_panels: number
  active_panels: number
  recommended_panels: number
  system_kw: number
  yearly_kwh: number
  bill_coverage_pct: number
  panel: PanelProduct
}

export interface LineItem {
  id: string
  label: string
  value_display: string
  formula: string
  negative: boolean
}

export interface Quote {
  tier: string
  tier_blurb: string
  currency: string
  net_price: number
  net_price_display: string
  line_items: LineItem[]
  region_label: string
  region_config_version: string
  layout: LayoutResult
}

export interface ProjectSummary {
  panels: string
  value: string
  imagery: 'green' | 'amber' | 'red'
  imagery_text: string
  ai: 'green' | 'amber' | 'red'
  ai_text: string
  attention: boolean
  updated: string
  thumb: number
}

export interface GeoLocation {
  lat: number
  lng: number
  matched?: boolean
}

export interface Project {
  id: string
  address: string
  monthly_bill: number | null
  status: string
  roof_model: RoofModel | null
  summary: ProjectSummary
  location?: GeoLocation | null
}

export interface JobProgress {
  status: 'running' | 'complete' | 'no_imagery'
  step: number
  steps: string[]
  roof_model?: RoofModel
  message?: string
  location?: GeoLocation
}

export interface DimensionLabel {
  text: string
  status: 'matched' | 'interpolated' | 'unreadable'
  fx: number
  fy: number
}

export interface DrawingExtraction {
  filename: string
  triage: 'exact' | 'draft'
  triage_message: string
  scale_confirmed: boolean
  scale_provenance: string
  outline_fractions: Point[]
  dimensions: DimensionLabel[]
  footprint_m2: number
  exact_m_per_px?: number | null
  preview_url?: string | null   // PNG data URL for PDF uploads (page 1)
}
