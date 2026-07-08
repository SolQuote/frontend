import { useEffect, useRef, useState } from 'react'

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Animate a number toward `target` with an ease-out count-up.
 * Starts from 0 on first arrival (the satisfying reveal), then animates
 * between subsequent values. Snaps instantly under prefers-reduced-motion. */
export function useCountUp(target: number, duration = 550): number {
  const [value, setValue] = useState(0)
  const from = useRef(0)

  useEffect(() => {
    if (reducedMotion() || duration <= 0) {
      from.current = target
      setValue(target)
      return
    }
    const start = from.current
    from.current = target
    if (Math.abs(target - start) < 1e-9) {
      setValue(target)
      return
    }
    const t0 = performance.now()
    let raf = 0
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / duration)
      const eased = 1 - Math.pow(1 - p, 3)
      setValue(start + (target - start) * eased)
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, duration])

  return value
}
