import { createContext, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { DrawingExtraction, GeoLocation, LayoutOptions, Project, RoofModel } from './types'

export type Screen =
  | 'start' | 'processing' | 'noimagery' | 'editor'
  | 'calibrate' | 'panels' | 'quote' | 'dashboard'

const STEP_OF_SCREEN: Record<Screen, number> = {
  start: 1, processing: 1, noimagery: 1, calibrate: 1,
  editor: 2, panels: 3, quote: 4, dashboard: 1,
}

export interface AppState {
  screen: Screen
  activeStep: number
  maxReached: number
  pro: boolean
  project: Project | null
  roofModel: RoofModel | null
  options: LayoutOptions
  extraction: DrawingExtraction | null
  drawingUrl: string | null
  jobId: string | null
  location: GeoLocation | null
  imageryShift: { x: number; y: number }

  go: (s: Screen) => void
  setPro: (v: boolean) => void
  setProject: (p: Project | null) => void
  setRoofModel: Dispatch<SetStateAction<RoofModel | null>>
  updateOptions: (patch: Partial<LayoutOptions>) => void
  setExtraction: (e: DrawingExtraction | null) => void
  setDrawingUrl: (u: string | null) => void
  setJobId: (id: string | null) => void
  setLocation: (l: GeoLocation | null) => void
  setImageryShift: Dispatch<SetStateAction<{ x: number; y: number }>>
  resetFlow: () => void
}

const DEFAULT_OPTIONS: LayoutOptions = {
  panel_watts: 440,
  orientation: 'auto',
  excluded_panel_ids: [],
  target_count: null,
  region: 'us-or',
  monthly_bill: 165,
}

const Ctx = createContext<AppState | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [screen, setScreen] = useState<Screen>('start')
  const [maxReached, setMaxReached] = useState(1)
  const [pro, setPro] = useState(false)
  const [project, setProject] = useState<Project | null>(null)
  const [roofModel, setRoofModel] = useState<RoofModel | null>(null)
  const [options, setOptions] = useState<LayoutOptions>(DEFAULT_OPTIONS)
  const [extraction, setExtraction] = useState<DrawingExtraction | null>(null)
  const [drawingUrl, setDrawingUrl] = useState<string | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const [location, setLocation] = useState<GeoLocation | null>(null)
  const [imageryShift, setImageryShift] = useState({ x: 0, y: 0 })

  const go = (s: Screen) => {
    setScreen(s)
    setMaxReached(prev => Math.max(prev, STEP_OF_SCREEN[s]))
  }

  const resetFlow = () => {
    setProject(null)
    setRoofModel(null)
    setOptions(DEFAULT_OPTIONS)
    setExtraction(null)
    setDrawingUrl(null)
    setJobId(null)
    setLocation(null)
    setImageryShift({ x: 0, y: 0 })
    setMaxReached(1)
    setScreen('start')
  }

  const value: AppState = {
    screen, activeStep: STEP_OF_SCREEN[screen], maxReached, pro, project,
    roofModel, options, extraction, drawingUrl, jobId, location, imageryShift,
    go,
    setPro,
    setProject,
    setRoofModel,
    updateOptions: patch => setOptions(prev => ({ ...prev, ...patch })),
    setExtraction,
    setDrawingUrl,
    setJobId,
    setLocation,
    setImageryShift,
    resetFlow,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp(): AppState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside AppProvider')
  return v
}
