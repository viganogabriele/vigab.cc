"use client"

import { useEffect, useRef, useState } from "react"
import { cityCoordinates, validZone } from "@/lib/city"

const rad = Math.PI / 180
/** The globe is drawn on a square of this side, whatever its real size. */
const SIDE = 240
const R = SIDE / 2
/** Drifting around its city it moves a fifth of a pixel a frame: half the frames look the same. */
const DRIFT_MS = 30
/** Degrees per millisecond; faster than this, every frame counts. */
const DRIFT_SPEED = 0.008
/** How often the colors of the page are read again: the editor changes them. */
const INK_MS = 500
/** How quickly the globe goes back to its city, per millisecond. */
const PULL = 0.0024
/** How long it stays where it was left before going back. */
const REST_MS = 1600
/** The poles never come all the way to the middle. */
const MAX_LEAN = 80

/** The land as points of a ball, with the city's meridian in front. */
function landAround(land: readonly number[], lon: number) {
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

/**
 * Draws the dots straight into the pixels, in one go. As shapes, over a
 * thousand circles in every frame were the heaviest thing on the page.
 */
function dotsOn(ctx: CanvasRenderingContext2D, side: number) {
  const image = ctx.createImageData(side, side)
  const pixels = new Uint32Array(image.data.buffer)
  let rgb = 0
  return {
    /** Any color that CSS can write, as the bytes of a pixel. */
    dip(color: string) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = 1
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      const [red, green, blue] = ctx.getImageData(0, 0, 1, 1).data
      rgb = red | (green << 8) | (blue << 16)
    },
    clear: () => pixels.fill(0),
    /** Its edge is as soft as that of a circle, so it moves without steps. */
    dot(x: number, y: number, radius: number, alpha: number) {
      const reach = radius + 0.5
      const right = Math.min(side - 1, Math.floor(x + reach)),
        bottom = Math.min(side - 1, Math.floor(y + reach))
      for (let row = Math.max(0, Math.ceil(y - reach)); row <= bottom; row++)
        for (let col = Math.max(0, Math.ceil(x - reach)); col <= right; col++) {
          const cover = reach - Math.sqrt((col - x) ** 2 + (row - y) ** 2)
          if (cover <= 0) continue
          const at = row * side + col,
            shade = Math.round(255 * alpha * Math.min(1, cover))
          // Where two dots touch, the stronger one stays.
          if (shade > pixels[at] >>> 24) pixels[at] = rgb | (shade << 24)
        }
    },
    show: () => ctx.putImageData(image, 0, 0),
  }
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
      // Kept in memory: every frame is written by hand.
      ctx = node?.getContext("2d", { willReadFrequently: true }),
      point = cityCoordinates(coords)
    if (!node || !ctx || !point) return
    const [lat, lon] = point
    /** Fetched when the globe is first seen. */
    let points: Float32Array | undefined
    let asked = false,
      gone = false
    let dots: ReturnType<typeof dotsOn> | undefined
    let ink = "",
      accent = "",
      inkAt = 0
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
      if (!ctx || !node?.width || !points) return
      const scale = node.width / SIDE
      const now = performance.now()
      const fresh = !dots
      dots ??= dotsOn(ctx, node.width)
      if (fresh || now - inkAt > INK_MS) {
        const style = getComputedStyle(node)
        if (fresh || style.color !== ink) {
          ink = style.color
          dots.dip(ink)
        }
        accent = style.getPropertyValue("--bio-accent")
        inkAt = now
      }
      dots.clear()
      const sinTurn = Math.sin(turn * rad),
        cosTurn = Math.cos(turn * rad),
        sinTilt = Math.sin((lat + lean) * rad),
        cosTilt = Math.cos((lat + lean) * rad)
      for (let i = 0; i < points.length; i += 3) {
        const x = points[i],
          y = points[i + 1],
          z = points[i + 2] * cosTurn - x * sinTurn
        const depth = z * cosTilt + y * sinTilt
        if (depth <= 0) continue
        const u = R + R * (x * cosTurn + points[i + 2] * sinTurn),
          v = R - R * (y * cosTilt - z * sinTilt)
        // The middle of a pixel is half a pixel in.
        dots.dot(
          u * scale - 0.5,
          v * scale - 0.5,
          (1 + 0.8 * depth) * scale,
          0.12 + 0.7 * depth
        )
      }
      dots.show()
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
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
      ctx.fillStyle = accent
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
      const drifting =
        !drag &&
        rested >= REST_MS &&
        Math.hypot(turnSpeed, leanSpeed) < DRIFT_SPEED
      if (drifting && now - last < DRIFT_MS) {
        frame = requestAnimationFrame(tick)
        return
      }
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
      if (!points) return
      if (still()) turn = lean = turnSpeed = leanSpeed = 0
      draw()
      last = performance.now()
      if (visible && !still()) frame = requestAnimationFrame(tick)
    }
    const observer = new IntersectionObserver((entries) => {
      // Out and in again can arrive together: only the last one is true now.
      visible = entries[entries.length - 1].isIntersecting
      if (visible && !asked) {
        asked = true
        import("./land.json").then(
          ({ default: land }) => {
            if (gone) return
            points = landAround(land, lon)
            start()
          },
          // The city and its time are still there. Asked again next time.
          () => {
            asked = false
          }
        )
      }
      start()
    })
    observer.observe(node)
    // As many dots as the screen has, so the globe is sharp at every size.
    const resize = new ResizeObserver(() => {
      const side = Math.round(node.clientWidth * Math.min(2, devicePixelRatio))
      if (side === node.width) return
      node.width = node.height = side
      dots = undefined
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
      gone = true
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
