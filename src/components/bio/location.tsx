"use client"

import { useEffect, useRef, useState } from "react"
import { cityCoordinates, validZone } from "@/lib/city"
import land from "./land.json"

const rad = Math.PI / 180
/** The globe is drawn on a square of this side, whatever its real size. */
const SIDE = 240
const R = SIDE / 2
/** Dots are drawn together by how near they are, instead of one by one. */
const SHADES = 8
/** How quickly the globe goes back to its city, per millisecond. */
const PULL = 0.0024
/** How long it stays where it was left before going back. */
const REST_MS = 1600
/** The poles never come all the way to the middle. */
const MAX_LEAN = 80

/** The land as points of a ball, with the city's meridian in front. */
function landAround(lon: number) {
  const points = new Float32Array((land.length / 2) * 3)
  for (let i = 0, at = 0; i < land.length; i += 2) {
    const a = (land[i] - lon) * rad,
      b = land[i + 1] * rad
    points[at++] = Math.sin(a) * Math.cos(b)
    points[at++] = Math.sin(b)
    points[at++] = Math.cos(a) * Math.cos(b)
  }
  return points
}

/** A city on a globe that can be spun, with the time it has there. */
export function Location({
  city,
  coords,
  zone,
  italian,
  classes,
}: {
  city: string
  coords: string
  zone: string
  italian: boolean
  classes: Record<"globe" | "hint" | "copy" | "title" | "subtitle", string>
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [time, setTime] = useState("")
  /** Whoever has turned the globe once does not need to be told. */
  const [turned, setTurned] = useState(false)
  useEffect(() => {
    if (!validZone(zone)) return
    const clock = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
    })
    const tick = () => setTime(clock.format(new Date()))
    tick()
    const id = setInterval(tick, 10000)
    return () => clearInterval(id)
  }, [zone])
  useEffect(() => {
    const node = ref.current,
      ctx = node?.getContext("2d"),
      point = cityCoordinates(coords)
    if (!node || !ctx || !point) return
    const [lat, lon] = point
    const points = landAround(lon)
    const motion = matchMedia("(prefers-reduced-motion: reduce)")
    /** Degrees away from the city, sideways and up, and their speeds. */
    let turn = 85,
      lean = 0,
      turnSpeed = 0,
      leanSpeed = 0
    let drag: { x: number; y: number; at: number } | null = null,
      frame = 0,
      last = 0,
      visible = false,
      elapsed = 0,
      /** Time since the globe was let go and stopped; endless at first. */
      rested = REST_MS
    // Asked again every time: the editor can turn motion off, and so can
    // `pace.ts` on slow devices.
    const still = () =>
      motion.matches ||
      node.closest<HTMLElement>("[data-motion]")?.dataset.motion === "false"
    function draw() {
      if (!ctx || !node?.width) return
      const style = getComputedStyle(node)
      ctx.setTransform(node.width / SIDE, 0, 0, node.width / SIDE, 0, 0)
      ctx.clearRect(0, 0, SIDE, SIDE)
      const sinTurn = Math.sin(turn * rad),
        cosTurn = Math.cos(turn * rad),
        sinTilt = Math.sin((lat + lean) * rad),
        cosTilt = Math.cos((lat + lean) * rad)
      const shades = Array.from({ length: SHADES }, () => new Path2D())
      for (let i = 0; i < points.length; i += 3) {
        const x = points[i],
          y = points[i + 1],
          z = points[i + 2] * cosTurn - x * sinTurn
        const depth = z * cosTilt + y * sinTilt
        if (depth <= 0) continue
        const u = R + R * (x * cosTurn + points[i + 2] * sinTurn),
          v = R - R * (y * cosTilt - z * sinTilt),
          r = 1 + 0.8 * depth
        const path = shades[Math.min(SHADES - 1, Math.floor(depth * SHADES))]
        path.moveTo(u + r, v)
        path.arc(u, v, r, 0, Math.PI * 2)
      }
      ctx.fillStyle = style.color
      for (const [i, path] of shades.entries()) {
        ctx.globalAlpha = 0.12 + (0.7 * (i + 0.5)) / SHADES
        ctx.fill(path)
      }
      const y = Math.sin(lat * rad),
        z = Math.cos(lat * rad) * cosTurn
      if (z * cosTilt + y * sinTilt <= 0) return
      const u = R + R * Math.cos(lat * rad) * sinTurn,
        v = R - R * (y * cosTilt - z * sinTilt)
      const dot = (r: number, alpha: number) => {
        ctx.globalAlpha = alpha
        ctx.beginPath()
        ctx.arc(u, v, r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = style.getPropertyValue("--bio-accent")
      dot(still() ? 13 : 13 + 4 * Math.sin(elapsed / 420), 0.3)
      dot(7, 1)
    }
    const keepUpright = () => {
      const kept = Math.max(-MAX_LEAN, Math.min(MAX_LEAN, lat + lean)) - lat
      if (kept !== lean) leanSpeed = 0
      lean = kept
    }
    function tick(now: number) {
      if (still()) return start()
      const dt = Math.min(48, now - last)
      last = now
      elapsed += dt
      if (!drag) {
        if (rested >= REST_MS) {
          // Around its city it never stops completely, so it looks alive.
          const home = 14 * Math.sin(elapsed / 2600)
          turnSpeed += (PULL * PULL * (home - turn) - 2 * PULL * turnSpeed) * dt
          leanSpeed += (-PULL * PULL * lean - 2 * PULL * leanSpeed) * dt
        } else {
          // Let go, it keeps spinning and slows down.
          const kept = Math.exp(-dt / 700)
          turnSpeed *= kept
          leanSpeed *= kept
          if (Math.hypot(turnSpeed, leanSpeed) < 0.004) rested += dt
        }
        turn += turnSpeed * dt
        lean += leanSpeed * dt
        keepUpright()
      }
      draw()
      frame = requestAnimationFrame(tick)
    }
    function start() {
      cancelAnimationFrame(frame)
      if (still()) turn = lean = turnSpeed = leanSpeed = 0
      draw()
      last = performance.now()
      if (visible && !still()) frame = requestAnimationFrame(tick)
    }
    const observer = new IntersectionObserver((entries) => {
      // Out and in again can arrive together: only the last one is true now.
      visible = entries[entries.length - 1].isIntersecting
      start()
    })
    observer.observe(node)
    // As many dots as the screen has, so the globe is sharp at every size.
    const resize = new ResizeObserver(() => {
      const side = Math.round(node.clientWidth * Math.min(2, devicePixelRatio))
      if (side === node.width) return
      node.width = node.height = side
      draw()
    })
    resize.observe(node)
    motion.addEventListener("change", start)
    node.onpointerdown = (e) => {
      if (e.button) return
      node.setPointerCapture(e.pointerId)
      drag = { x: e.clientX, y: e.clientY, at: e.timeStamp }
      turnSpeed = leanSpeed = 0
    }
    node.onpointermove = (e) => {
      if (!drag) return
      // The point under the finger follows it.
      const degrees = 1 / (node.clientWidth / 2) / rad
      const x = (e.clientX - drag.x) * degrees,
        y = (e.clientY - drag.y) * degrees
      if (!x && !y) return
      const dt = Math.max(1, e.timeStamp - drag.at)
      drag = { x: e.clientX, y: e.clientY, at: e.timeStamp }
      turn += x
      lean += y
      // The speed of the last moments, not of one jump of the pointer.
      const fresh = 1 - Math.exp(-dt / 40)
      turnSpeed += (x / dt - turnSpeed) * fresh
      leanSpeed += (y / dt - leanSpeed) * fresh
      keepUpright()
      setTurned(true)
      if (still()) draw()
    }
    node.onlostpointercapture = (e) => {
      // Held still before letting go: it stays there.
      if (!drag || e.timeStamp - drag.at > 80) turnSpeed = leanSpeed = 0
      drag = null
      rested = 0
      // The short way back, however many times it went around.
      turn = ((((turn + 180) % 360) + 360) % 360) - 180
      // Without motion nothing would bring it back later.
      if (still()) start()
    }
    return () => {
      observer.disconnect()
      resize.disconnect()
      cancelAnimationFrame(frame)
      motion.removeEventListener("change", start)
      node.onpointerdown = node.onpointermove = node.onlostpointercapture = null
    }
  }, [coords])
  const hour = Number(time.slice(0, 2))
  return (
    <>
      {cityCoordinates(coords) && (
        <canvas
          role="img"
          aria-label={city}
          ref={ref}
          className={classes.globe}
        />
      )}
      {cityCoordinates(coords) && (
        <span
          aria-hidden="true"
          className={classes.hint}
          data-done={turned || undefined}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14">
            <path
              d="M7 8l-4 4 4 4M17 8l4 4-4 4M3 12h18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>{italian ? "Trascina per girare" : "Drag to spin"}</span>
        </span>
      )}
      <div className={classes.copy}>
        <div className={classes.title}>{city}</div>
        {validZone(zone) && (
          <p className={classes.subtitle}>
            {/* The time is known only in the browser: keep its line free. */}
            {time
              ? `${hour >= 6 && hour < 18 ? "☀\uFE0E" : "☾\uFE0E"} ${time}`
              : "\u00a0"}
          </p>
        )}
      </div>
    </>
  )
}
