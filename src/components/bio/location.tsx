"use client"

import { useEffect, useRef, useState } from "react"
import { cityCoordinates, validZone } from "@/lib/city"
import land from "./land.json"

const rad = Math.PI / 180
/** Once the globe has turned to the city, only the pin still moves. */
const CALM_MS = 66

/** A city on a globe that can be dragged, with the time it has there. */
export function Location({
  city,
  coords,
  zone,
}: {
  city: string
  coords: string
  zone: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [time, setTime] = useState("")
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
    const motion = matchMedia("(prefers-reduced-motion: reduce)")
    let angle = 85,
      drag: number | null = null,
      frame = 0,
      last = 0,
      visible = false,
      elapsed = 0,
      drawn = 0
    // Asked again on every start: the editor can turn motion off.
    const still = () =>
      motion.matches ||
      node.closest<HTMLElement>("[data-motion]")?.dataset.motion === "false"
    function draw() {
      if (!ctx || !node) return
      ctx.clearRect(0, 0, 240, 240)
      ctx.fillStyle = getComputedStyle(node).color
      ctx.globalAlpha = 0.08
      ctx.beginPath()
      ctx.arc(120, 120, 115, 0, Math.PI * 2)
      ctx.fill()
      const tilt = lat * rad
      function dot(x: number, y: number, pin = false) {
        if (!ctx || !node) return
        const a = (x - lon + angle) * rad,
          b = y * rad,
          z = Math.cos(a) * Math.cos(b)
        const depth = z * Math.cos(tilt) + Math.sin(b) * Math.sin(tilt)
        if (depth <= 0) return
        const u = 120 + 115 * Math.sin(a) * Math.cos(b),
          v = 120 - 115 * (Math.sin(b) * Math.cos(tilt) - z * Math.sin(tilt))
        ctx.globalAlpha = pin ? 1 : 0.15 + 0.65 * depth
        if (pin) {
          ctx.fillStyle =
            getComputedStyle(node).getPropertyValue("--bio-accent")
          ctx.beginPath()
          ctx.arc(u, v, 8, 0, Math.PI * 2)
          ctx.fill()
          ctx.globalAlpha = 0.3
          ctx.beginPath()
          ctx.arc(
            u,
            v,
            still() ? 13 : 15 + 5 * Math.sin(elapsed / 350),
            0,
            Math.PI * 2
          )
          ctx.fill()
        } else ctx.fillRect(u - 1.6, v - 1.6, 3.2, 3.2)
      }
      for (let i = 0; i < land.length; i += 2) dot(land[i], land[i + 1])
      dot(lon, lat, true)
    }
    function tick(now: number) {
      const dt = Math.min(60, now - last)
      last = now
      elapsed += dt
      if (drag === null) angle *= Math.exp(-dt / 1450)
      if (drag !== null || Math.abs(angle) > 0.05 || now - drawn >= CALM_MS) {
        drawn = now
        draw()
      }
      frame = requestAnimationFrame(tick)
    }
    function start() {
      cancelAnimationFrame(frame)
      if (still()) angle = 0
      draw()
      last = performance.now()
      if (visible && !still()) frame = requestAnimationFrame(tick)
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      start()
    })
    observer.observe(node)
    motion.addEventListener("change", start)
    node.onpointerdown = (e) => {
      node.setPointerCapture(e.pointerId)
      drag = e.clientX
    }
    node.onpointermove = (e) => {
      if (drag !== null) {
        angle += e.clientX - drag
        drag = e.clientX
        draw()
      }
    }
    node.onlostpointercapture = () => {
      drag = null
      if (still()) start()
    }
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      motion.removeEventListener("change", start)
      node.onpointerdown = node.onpointermove = node.onlostpointercapture = null
    }
  }, [coords])
  const hour = Number(time.slice(0, 2))
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 6,
        width: "100%",
      }}
    >
      {cityCoordinates(coords) && (
        <canvas
          role="img"
          aria-label={city}
          ref={ref}
          width={240}
          height={240}
          style={{
            width: "42%",
            maxWidth: 150,
            touchAction: "pan-y",
            cursor: "grab",
          }}
        />
      )}
      <div>
        <strong>{city}</strong>
        <br />
        {time && validZone(zone) && (
          <span>
            {hour >= 6 && hour < 18 ? "☀\uFE0E" : "☾\uFE0E"} {time}
          </span>
        )}
      </div>
    </div>
  )
}
