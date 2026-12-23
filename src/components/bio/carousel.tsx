"use client"

import { type ReactNode, useEffect, useRef } from "react"

/** Degrees the ring turns for each pixel dragged. */
const PER_PIXEL = 0.32
/** Degrees a second it goes round by itself. */
const DRIFT = 9
/** Under this many pixels a press is still a press, not a drag. */
const SLOP = 6

/**
 * Pictures on a ring in 3D. It goes round by itself while it is in sight, and
 * can be thrown, or turned with the arrow keys. Without scripts it stays still.
 */
export function Carousel({
  count,
  label,
  className,
  children,
}: {
  count: number
  label: string
  className: string
  /** The ring: one element, turned by its `rotate`. */
  children: ReactNode
}) {
  const root = useRef<HTMLElement>(null)

  useEffect(() => {
    const box = root.current
    const ring = box?.firstElementChild
    if (!box || !(ring instanceof HTMLElement)) return
    const calm = matchMedia("(prefers-reduced-motion: reduce)")
    const page = box.closest<HTMLElement>("[data-motion]")
    const step = 360 / count
    let angle = 0
    let speed = 0
    /** Where an arrow key sends it. */
    let goal: number | null = null
    let grip: { id: number; x: number; at: number; far: boolean } | null = null
    let hovered = false
    let seen = false
    let frame = 0
    let last = 0

    const moves = () =>
      !calm.matches &&
      page?.dataset.motion !== "false" &&
      page?.dataset.still !== "true"
    const draw = () => {
      ring.style.rotate = `y ${angle.toFixed(2)}deg`
    }
    const tick = (now: number) => {
      const seconds = Math.min(0.05, (now - last) / 1000)
      last = now
      if (goal !== null) {
        const left = goal - angle
        angle += left * (1 - Math.exp(-9 * seconds))
        if (Math.abs(left) < 0.1) {
          angle = goal
          goal = null
        }
      } else if (!grip) {
        const wanted = moves() && !hovered ? DRIFT : 0
        speed = wanted + (speed - wanted) * Math.exp(-2.4 * seconds)
        angle += speed * seconds
      }
      draw()
      const busy = goal !== null || Math.abs(speed) > 0.5
      frame =
        seen && !grip && (busy || (moves() && !hovered))
          ? requestAnimationFrame(tick)
          : 0
    }
    const wake = () => {
      if (frame || !seen) return
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }

    const down = (event: PointerEvent) => {
      if (event.button) return
      goal = null
      speed = 0
      grip = {
        id: event.pointerId,
        x: event.clientX,
        at: event.timeStamp,
        far: false,
      }
    }
    const drag = (event: PointerEvent) => {
      if (grip?.id !== event.pointerId) return
      const by = event.clientX - grip.x
      if (!grip.far) {
        if (Math.abs(by) < SLOP) return
        grip.far = true
        // From here on it is ours, even outside of the card.
        box.setPointerCapture(event.pointerId)
      }
      const seconds = Math.max(0.004, (event.timeStamp - grip.at) / 1000)
      const turn = by * PER_PIXEL
      speed = speed * 0.6 + (turn / seconds) * 0.4
      grip.x = event.clientX
      grip.at = event.timeStamp
      angle += turn
      draw()
    }
    const up = (event: PointerEvent) => {
      if (grip?.id !== event.pointerId) return
      // Held still before letting go: it was put there, not thrown.
      if (event.timeStamp - grip.at > 90) speed = 0
      speed = moves() ? Math.max(-540, Math.min(540, speed)) : 0
      // The click that follows a drag must not open the picture under it.
      if (grip.far)
        box.addEventListener("click", (click) => click.preventDefault(), {
          capture: true,
          once: true,
          signal: AbortSignal.timeout(50),
        })
      grip = null
      wake()
    }
    const key = (event: KeyboardEvent) => {
      // With Alt or Command they are Back and Forward of the browser.
      if (event.altKey || event.ctrlKey || event.metaKey) return
      const by = { ArrowLeft: 1, ArrowRight: -1 }[event.key]
      if (!by) return
      event.preventDefault()
      speed = 0
      goal = (Math.round((goal ?? angle) / step) + by) * step
      if (moves()) wake()
      else {
        angle = goal
        goal = null
        draw()
      }
    }
    const enter = (event: PointerEvent) => {
      hovered = event.pointerType === "mouse"
    }
    const leave = () => {
      hovered = false
      // Not captured yet, so letting go out there would never be heard.
      if (!grip?.far) grip = null
      wake()
    }

    const sight = new IntersectionObserver((entries) => {
      seen = entries.at(-1)?.isIntersecting ?? false
      if (seen) wake()
      else {
        cancelAnimationFrame(frame)
        frame = 0
      }
    })
    sight.observe(box)
    const stop = new AbortController()
    const { signal } = stop
    box.addEventListener("pointerdown", down, { signal })
    box.addEventListener("pointermove", drag, { signal })
    box.addEventListener("pointerup", up, { signal })
    box.addEventListener("pointercancel", up, { signal })
    box.addEventListener("pointerenter", enter, { signal })
    box.addEventListener("pointerleave", leave, { signal })
    box.addEventListener("keydown", key, { signal })
    // A picture or a link would start a drag of its own.
    box.addEventListener("dragstart", (event) => event.preventDefault(), {
      signal,
    })
    return () => {
      stop.abort()
      sight.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [count])

  return (
    <section
      ref={root}
      className={className}
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: turns with the arrow keys
      tabIndex={0}
    >
      {children}
    </section>
  )
}
