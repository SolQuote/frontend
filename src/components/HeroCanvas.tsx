/** Home-page hero: a generative dusk neighborhood being quoted by the AI.
 *
 * Scan pulses sweep the map; when one crosses a roof, its outline traces on in
 * amber, panels cascade onto it, a green check pops — then the house settles
 * into a quiet completed glow. The product's story, playing behind the form.
 *
 * Plain Canvas 2D: zero dependencies, DPR-aware, pauses when hidden, renders a
 * single static frame under prefers-reduced-motion.
 */

import { useEffect, useRef } from 'react'

type Phase = 'idle' | 'tracing' | 'paneling' | 'confirmed' | 'settled'

interface House {
  x: number; y: number; w: number; h: number; rot: number
  annex: { x: number; y: number; w: number; h: number } | null
  panels: { x: number; y: number }[]
  phase: Phase
  t0: number          // phase start (ms)
  lastDone: number    // when it last settled, for re-trigger cooldown
}

interface Ring { x: number; y: number; r: number }

const AMBER = '232, 147, 12'
const GREEN = '31, 138, 91'
const PANEL_W = 9, PANEL_H = 6, PANEL_GAP = 2.5, PANEL_MARGIN = 8

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function buildHouses(tileW: number, tileH: number): House[] {
  const rand = mulberry32(20260707)
  const houses: House[] = []
  const cell = 165
  for (let gy = 0; gy < Math.ceil(tileH / cell); gy++) {
    for (let gx = 0; gx < Math.ceil(tileW / cell); gx++) {
      if (rand() < 0.22) continue
      const w = 44 + rand() * 34
      const h = 34 + rand() * 26
      const x = gx * cell + 24 + rand() * (cell - w - 48)
      const y = gy * cell + 24 + rand() * (cell - h - 48)
      const rot = (rand() - 0.5) * 0.14
      const annex = rand() < 0.4
        ? { x: w * (0.55 + rand() * 0.2), y: h * 0.55, w: w * 0.45, h: h * 0.62 }
        : null
      const panels: { x: number; y: number }[] = []
      const cols = Math.floor((w - 2 * PANEL_MARGIN) / (PANEL_W + PANEL_GAP))
      const rows = Math.floor((h - 2 * PANEL_MARGIN) / (PANEL_H + PANEL_GAP))
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rand() < 0.12) continue // the odd vent gap
          panels.push({
            x: PANEL_MARGIN + c * (PANEL_W + PANEL_GAP),
            y: PANEL_MARGIN + r * (PANEL_H + PANEL_GAP),
          })
        }
      }
      houses.push({ x, y, w, h, rot, annex, panels, phase: 'idle', t0: 0, lastDone: -60000 })
    }
  }
  return houses
}

export function HeroCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')!
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let raf = 0
    let tileW = 0, tileH = 0
    let houses: House[] = []
    let rings: Ring[] = []
    let lastRingAt = 0
    let mouse = { x: 0.5, y: 0.5 }, par = { x: 0, y: 0 }

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = canvas.clientWidth * dpr
      canvas.height = canvas.clientHeight * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      tileW = canvas.clientWidth + 360
      tileH = canvas.clientHeight + 360
      houses = buildHouses(tileW, tileH)
      rings = []
    }
    resize()
    if (!reduced) {
      // cold start: one roof begins tracing immediately (left of the card)
      // so the story is already playing before the first scan ring arrives
      const tx = canvas.clientWidth * 0.24, ty = canvas.clientHeight * 0.38
      let best: House | null = null, bestD = Infinity
      for (const cand of houses) {
        const d = Math.hypot(cand.x - tx, cand.y - ty)
        if (d < bestD) { bestD = d; best = cand }
      }
      if (best) { best.phase = 'tracing'; best.t0 = performance.now() + 500 }
    }
    const onResize = () => resize()
    const onMouse = (e: MouseEvent) => {
      mouse = { x: e.clientX / window.innerWidth, y: e.clientY / window.innerHeight }
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('mousemove', onMouse)

    const drawHouse = (house: House, now: number) => {
      ctx.save()
      ctx.translate(house.x + house.w / 2, house.y + house.h / 2)
      ctx.rotate(house.rot)
      ctx.translate(-house.w / 2, -house.h / 2)

      // base roof slab + ridge
      ctx.fillStyle = '#2A3440'
      ctx.strokeStyle = 'rgba(255,255,255,.055)'
      ctx.lineWidth = 1
      ctx.beginPath(); ctx.rect(0, 0, house.w, house.h); ctx.fill(); ctx.stroke()
      if (house.annex) {
        const a = house.annex
        ctx.beginPath(); ctx.rect(a.x, a.y, a.w, a.h); ctx.fill(); ctx.stroke()
      }
      ctx.beginPath()
      ctx.moveTo(4, house.h / 2); ctx.lineTo(house.w - 4, house.h / 2)
      ctx.strokeStyle = 'rgba(255,255,255,.05)'; ctx.stroke()

      const dt = now - house.t0
      const perimeter = 2 * (house.w + house.h)

      // settled houses recede into the dusk so fresh activity stays the star
      const settleFade = house.phase === 'settled'
        ? 0.35 + 0.65 * Math.max(0, 1 - (now - house.t0) / 8000) : 1

      if (house.phase === 'tracing' || house.phase === 'paneling'
          || house.phase === 'confirmed' || house.phase === 'settled') {
        // outline trace
        const settled = house.phase === 'settled'
        const traceP = house.phase === 'tracing' ? Math.max(0, Math.min(1, dt / 700)) : 1
        ctx.strokeStyle = `rgba(${AMBER}, ${settled ? 0.32 * settleFade : 0.95})`
        ctx.lineWidth = settled ? 1.2 : 1.7
        if (!settled) { ctx.shadowColor = `rgba(${AMBER}, .8)`; ctx.shadowBlur = 7 }
        ctx.setLineDash([perimeter])
        ctx.lineDashOffset = perimeter * (1 - traceP)
        ctx.beginPath(); ctx.rect(0, 0, house.w, house.h); ctx.stroke()
        ctx.setLineDash([]); ctx.shadowBlur = 0
        if (house.phase === 'tracing' && traceP >= 1) { house.phase = 'paneling'; house.t0 = now }
      }

      if (house.phase === 'paneling' || house.phase === 'confirmed' || house.phase === 'settled') {
        const settled = house.phase === 'settled'
        const visible = house.phase === 'paneling'
          ? Math.min(house.panels.length, Math.floor(dt / 65))
          : house.panels.length
        ctx.fillStyle = `rgba(${AMBER}, ${settled ? 0.28 * settleFade : 0.88})`
        ctx.strokeStyle = `rgba(255,255,255, ${settled ? 0.10 * settleFade : 0.35})`
        ctx.lineWidth = 0.6
        for (let i = 0; i < visible; i++) {
          const p = house.panels[i]
          // newest panel scales in
          let s = 1
          if (house.phase === 'paneling' && i === visible - 1) {
            s = Math.min(1, (dt - i * 65) / 130)
            s = 0.6 + 0.4 * s
          }
          const pw = PANEL_W * s, ph = PANEL_H * s
          ctx.beginPath()
          ctx.rect(p.x + (PANEL_W - pw) / 2, p.y + (PANEL_H - ph) / 2, pw, ph)
          ctx.fill(); ctx.stroke()
        }
        if (house.phase === 'paneling' && visible >= house.panels.length) {
          house.phase = 'confirmed'; house.t0 = now
        }
      }

      if (house.phase === 'confirmed') {
        // green check pops top-right, holds, then the house settles
        const pop = Math.min(1, dt / 220)
        const scale = pop < 1 ? 0.5 + 0.5 * pop : 1
        const cx = house.w - 2, cy = 2
        ctx.save()
        ctx.translate(cx, cy); ctx.scale(scale, scale)
        ctx.fillStyle = `rgba(${GREEN}, .95)`
        ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, Math.PI * 2); ctx.fill()
        ctx.strokeStyle = '#FFF'; ctx.lineWidth = 1.6; ctx.lineCap = 'round'
        ctx.beginPath(); ctx.moveTo(-2.8, 0); ctx.lineTo(-0.8, 2.2); ctx.lineTo(3, -2.4); ctx.stroke()
        ctx.restore()
        if (dt > 2600) { house.phase = 'settled'; house.t0 = now; house.lastDone = now }
      }

      ctx.restore()
    }

    const drawScene = (now: number) => {
      const w = canvas.clientWidth, h = canvas.clientHeight

      // dusk ground + vignette
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 80, w * 0.5, h * 0.5, Math.max(w, h) * 0.75)
      bg.addColorStop(0, '#242E3A'); bg.addColorStop(0.55, '#1D2631'); bg.addColorStop(1, '#141B24')
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)

      // world drift + mouse parallax
      const drift = reduced ? 0 : now * 0.004
      par.x += ((mouse.x - 0.5) * 26 - par.x) * 0.04
      par.y += ((mouse.y - 0.5) * 18 - par.y) * 0.04
      const offX = ((drift + par.x) % tileW + tileW) % tileW
      const offY = ((drift * 0.62 + par.y) % tileH + tileH) % tileH

      ctx.save()
      ctx.translate(-offX, -offY)
      for (const tx of [0, tileW]) {
        for (const ty of [0, tileH]) {
          ctx.save()
          ctx.translate(tx, ty)
          // streets
          ctx.strokeStyle = 'rgba(255,255,255,.035)'
          ctx.lineWidth = 10
          for (let sx = 0; sx <= tileW; sx += 165) {
            ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, tileH); ctx.stroke()
          }
          for (let sy = 0; sy <= tileH; sy += 165) {
            ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(tileW, sy); ctx.stroke()
          }
          for (const house of houses) drawHouse(house, now)
          ctx.restore()
        }
      }

      // scan rings + house triggering (world space)
      if (!reduced) {
        rings = rings.filter(ring => ring.r < Math.max(tileW, tileH) * 0.55)
        for (const ring of rings) {
          ring.r += 2.6
          const alpha = Math.max(0, 0.3 - ring.r / 2400)
          ctx.strokeStyle = `rgba(${AMBER}, ${alpha})`
          ctx.lineWidth = 1.5
          ctx.beginPath(); ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2); ctx.stroke()
          ctx.strokeStyle = `rgba(${AMBER}, ${alpha * 0.4})`
          ctx.beginPath(); ctx.arc(ring.x, ring.y, Math.max(0, ring.r - 14), 0, Math.PI * 2); ctx.stroke()

          // scarcity keeps the story legible: a ring quotes only a couple of
          // roofs it passes, and never more than 3 houses animate at once
          let active = 0
          for (const h2 of houses) {
            if (h2.phase === 'tracing' || h2.phase === 'paneling' || h2.phase === 'confirmed') active++
          }
          for (const house of houses) {
            if (active >= 3) break
            if (house.phase !== 'idle' && house.phase !== 'settled') continue
            if (now - house.lastDone < 30000) continue
            const hx = house.x + house.w / 2, hy = house.y + house.h / 2
            const d = Math.hypot(hx - ring.x, hy - ring.y)
            if (Math.abs(d - ring.r) < 16 && Math.random() < 0.3) {
              house.phase = 'tracing'; house.t0 = now; active++
            }
          }
        }
        if (now - lastRingAt > 3600 && houses.length > 0) {
          lastRingAt = now
          const seed = houses[Math.floor(Math.random() * houses.length)]
          rings.push({ x: seed.x + seed.w / 2, y: seed.y + seed.h / 2, r: 8 })
        }
      }
      ctx.restore()

      // edge vignette for card focus
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.46, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.72)
      vig.addColorStop(0, 'rgba(12,17,24,0)')
      vig.addColorStop(1, 'rgba(12,17,24,.5)')
      ctx.fillStyle = vig
      ctx.fillRect(0, 0, w, h)
    }

    if (reduced) {
      // one calm static frame: a few houses pre-settled, one freshly confirmed
      houses.forEach((house, i) => {
        if (i % 4 === 0) { house.phase = 'settled'; house.t0 = 0 }
      })
      if (houses[3]) { houses[3].phase = 'confirmed'; houses[3].t0 = performance.now() - 300 }
      drawScene(performance.now())
    } else {
      const loop = (now: number) => {
        if (!document.hidden) drawScene(now)
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
    }

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('mousemove', onMouse)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
    />
  )
}
