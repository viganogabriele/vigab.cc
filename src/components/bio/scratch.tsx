"use client"

import { type ReactNode, useEffect, useRef, useState } from "react"

/** Part of the foil to take off before the rest goes by itself. */
const ENOUGH = 0.45
const SILVER = "#a9aebb"
const LIGHT = "#e3e5eb"

/** Foil over a few words, to scratch off with a finger or the pointer. */
export function Scratch({
  hint,
  open: openLabel,
  classes,
  children,
}: {
  hint: string
  /** Name of the button for who does not scratch. */
  open: string
  classes: { root: string; secret: string; foil: string; hint: string }
  children: ReactNode
}) {
  const foil = useRef<HTMLCanvasElement>(null)
  const [open, setOpen] = useState(false)
  const [painted, setPainted] = useState(false)

  useEffect(() => {
    const canvas = foil.current
    const pen = canvas?.getContext("2d", { willReadFrequently: true })
    if (!canvas || !pen || open) return
    let grip: { x: number; y: number } | null = null
    let touched = false

    const paint = () => {
      // Its own size: on screen a card that is still coming in is turned.
      const { clientWidth: width, clientHeight: height } = canvas
      if (!width || !height) return
      const scale = Math.min(2, devicePixelRatio)
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      pen.scale(scale, scale)
      const shine = pen.createLinearGradient(0, 0, width, height)
      for (const [at, tone] of [
        [0, SILVER],
        [0.35, LIGHT],
        [0.5, SILVER],
        [0.72, LIGHT],
        [1, SILVER],
      ] as const)
        shine.addColorStop(at, tone)
      pen.fillStyle = shine
      pen.fillRect(0, 0, width, height)
      // Specks, scattered without ever lining up.
      for (let i = 1; i < (width * height) / 90; i++) {
        pen.fillStyle = i % 2 ? "rgb(255 255 255 / 0.2)" : "rgb(0 0 0 / 0.1)"
        pen.fillRect(
          ((i * 0.75487766) % 1) * width,
          ((i * 0.56984029) % 1) * height,
          1.3,
          1.3
        )
      }
      setPainted(true)
    }
    const scratch = (x: number, y: number) => {
      pen.globalCompositeOperation = "destination-out"
      pen.lineWidth = 38
      pen.lineCap = "round"
      pen.lineJoin = "round"
      pen.beginPath()
      pen.moveTo(grip?.x ?? x, grip?.y ?? y)
      pen.lineTo(x + 0.01, y)
      pen.stroke()
      grip = { x, y }
    }
    /** How much of the foil is gone, from a few of its points. */
    const gone = () => {
      const { data } = pen.getImageData(0, 0, canvas.width, canvas.height)
      let points = 0
      let clear = 0
      for (let at = 3; at < data.length; at += 4 * 97) {
        points++
        if (data[at] < 128) clear++
      }
      return points ? clear / points : 0
    }
    const place = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect()
      return [
        ((event.clientX - box.left) * canvas.clientWidth) / box.width,
        ((event.clientY - box.top) * canvas.clientHeight) / box.height,
      ] as const
    }
    const down = (event: PointerEvent) => {
      if (event.button) return
      canvas.setPointerCapture(event.pointerId)
      touched = true
      grip = null
      canvas.dataset.touched = ""
      scratch(...place(event))
    }
    const move = (event: PointerEvent) => {
      if (grip) scratch(...place(event))
    }
    const up = () => {
      if (!grip) return
      grip = null
      if (gone() > ENOUGH) setOpen(true)
    }

    paint()
    // Another width of the window is another foil, until someone scratches it.
    const resized = new ResizeObserver(() => !touched && paint())
    resized.observe(canvas)
    canvas.addEventListener("pointerdown", down)
    canvas.addEventListener("pointermove", move)
    canvas.addEventListener("pointerup", up)
    canvas.addEventListener("pointercancel", up)
    return () => {
      resized.disconnect()
      canvas.removeEventListener("pointerdown", down)
      canvas.removeEventListener("pointermove", move)
      canvas.removeEventListener("pointerup", up)
      canvas.removeEventListener("pointercancel", up)
    }
  }, [open])

  return (
    <div className={classes.root} data-open={open || undefined}>
      <div className={classes.secret}>{children}</div>
      <canvas
        ref={foil}
        className={classes.foil}
        data-painted={painted || undefined}
      />
      <button
        type="button"
        className={classes.hint}
        aria-label={openLabel}
        aria-hidden={open || undefined}
        tabIndex={open ? -1 : undefined}
        onClick={() => setOpen(true)}
      >
        {hint}
      </button>
    </div>
  )
}
