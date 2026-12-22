"use client"

import { useEffect, useState } from "react"

const units = [
  [86_400, "giorni", "days"],
  [3600, "ore", "hours"],
  [60, "min", "min"],
  [1, "sec", "sec"],
] as const

/** Time left until a moment, then the text chosen for when it arrives. */
export function Countdown({
  until,
  done,
  italian,
  classes,
}: {
  until: string | Date
  done: string
  italian: boolean
  classes: { timer: string; done: string }
}) {
  const target = +new Date(until)
  // The server and the browser would disagree, so it starts empty.
  const [now, setNow] = useState<number | null>(null)
  const ended = now !== null && now >= target
  useEffect(() => {
    if (ended) return
    const tick = () => setNow(Date.now())
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [ended])

  if (ended) return <div className={classes.done}>{done}</div>

  const left = now === null ? null : Math.ceil((target - now) / 1000)
  return (
    <div role="timer" className={classes.timer}>
      {units.map(([seconds, it, en], index) => {
        const value =
          left === null
            ? null
            : Math.floor((index ? left % units[index - 1][0] : left) / seconds)
        return (
          <span key={en}>
            <b>{value === null ? "–" : String(value).padStart(2, "0")}</b>
            {italian ? it : en}
          </span>
        )
      })}
    </div>
  )
}
