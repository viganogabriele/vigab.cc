"use client"

import { useEffect, useRef, useState } from "react"
import type { BioLiveData } from "@/lib/bio-live"
import type { BioBlock } from "@/lib/schemas"
import { streaks } from "@/lib/streaks"

/** Tall cards cut the year into rows, one below the other. */
const ROWS: Record<string, number> = { "2x2": 2, "1x2": 3 }
/** How far a day of the skyline leans to the side, in cells. */
const LEAN = 6

/**
 * A year of GitHub contributions. The drawing has no size of its own: the
 * stylesheet makes it as large as the card, so it is right from the first
 * paint. Where the whole year does not fit, the oldest weeks are cut.
 */
export function Contributions({
  days,
  sky: skyFirst,
  size,
  login,
  italian,
  classes,
}: {
  days: BioLiveData[number]["contributions"]
  sky: boolean
  size: BioBlock["bento_size"]
  login: string
  italian: boolean
  classes: Record<
    "root" | "weeks" | "title" | "subtitle" | "period" | "foot" | "view",
    string
  >
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(false)
  // What the visitor chose, as long as the page still opens on the same view.
  const [chosen, choose] = useState<{ first: boolean; sky: boolean }>()
  const sky = chosen?.first === skyFirst ? chosen.sky : skyFirst
  const rises = !!days && sky
  useEffect(() => {
    const node = ref.current
    if (!rises || !node) return
    const visible = new IntersectionObserver((entries) =>
      setActive(entries[entries.length - 1].isIntersecting)
    )
    visible.observe(node)
    return () => visible.disconnect()
  }, [rises])
  if (!days) return <div className={classes.title}>GitHub @{login}</div>
  const { total, current, longest } = streaks(days)
  const peak = Math.max(1, ...days.map((d) => d.contributionCount))
  /** Cells free above the first day, whose week may have started before. */
  const start = new Date(days[0].date).getUTCDay()
  const rows = ROWS[size] ?? 1
  const cols = Math.ceil((start + days.length) / 7 / rows)
  /** The last week is always the last one of its row. */
  const skipped = cols * rows - Math.ceil((start + days.length) / 7)
  const width = cols + (sky ? LEAN + 1 : -0.15)
  // In a single row both views have the same shape, so the card never changes
  // its height; the skyline has the room that is left above it.
  const room =
    sky && rows === 1
      ? Math.round(((width * 6.85) / (cols - 0.15) - 7) * 100) / 100
      : 0
  const height = rows * 8 - (sky ? 1 : 1.15) + room
  return (
    <div className={classes.root}>
      <div className={classes.title}>
        {total} {italian ? "contributi" : "contributions"}{" "}
        <span className={classes.period}>
          {italian ? "nell’ultimo anno" : "in the last year"}
        </span>
      </div>
      <div
        ref={ref}
        className={classes.weeks}
        data-year={size === "4x1" || undefined}
        data-rows={rows > 1 || undefined}
      >
        <svg
          key={sky ? "sky" : "flat"}
          data-changed={!!chosen || undefined}
          role="img"
          aria-label={`GitHub @${login}`}
          viewBox={`0 ${room ? -room : 0} ${width} ${height}`}
          preserveAspectRatio={rows > 1 ? "xMidYMid" : "xMaxYMid slice"}
        >
          {/* One string: React leaves out a title made of parts. */}
          <title>{`GitHub @${login}`}</title>
          {days.map(({ date, contributionCount: n }, i) => {
            const week = skipped + Math.floor((start + i) / 7),
              x = week % cols,
              y = (start + i) % 7,
              top = Math.floor(week / cols) * 8
            const h = (n * (3 + room)) / peak
            const fill = `color-mix(in srgb,var(--bio-accent) ${n ? Math.round(30 + 70 * Math.sqrt(n / peak)) : 0}%,currentColor 12%)`
            return (
              <g
                key={date}
                transform={`translate(${sky ? x + LEAN - y : x} ${top + (sky ? 3 + (x / cols + y / 7) * 1.7 : y)})`}
                fill={fill}
              >
                <title>{`${date}: ${n}`}</title>
                {sky ? (
                  <g
                    data-tower=""
                    style={{
                      animationPlayState: active ? "running" : "paused",
                    }}
                  >
                    <path d={`M0 0v-${h}l.5 -.2 .5 .2v${h}l-.5 .2Z`} />
                    <path fill="#0003" d={`M.5 .2v-${h}l.5 -.2v${h}Z`} />
                  </g>
                ) : (
                  <rect width=".85" height=".85" rx=".15" />
                )}
              </g>
            )
          })}
        </svg>
      </div>
      <div className={classes.foot}>
        <p className={classes.subtitle}>
          {italian ? "Serie" : "Streak"} {current},{" "}
          {italian ? "record" : "best"} {longest}
        </p>
        <button
          type="button"
          role="switch"
          aria-checked={sky}
          aria-label={italian ? "Vista in 3D" : "3D view"}
          className={classes.view}
          onClick={() => choose({ first: skyFirst, sky: !sky })}
        >
          <span>2D</span>
          <span>3D</span>
        </button>
      </div>
    </div>
  )
}
