"use client"

import { useEffect, useRef, useState } from "react"
import type { BioLiveData } from "@/lib/bio-live"
import { streaks } from "@/lib/contributions"
import type { BioBlock } from "@/lib/schemas"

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
  sky,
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
  classes: { root: string; weeks: string; title: string; subtitle: string }
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(false)
  const rises = !!days && sky
  useEffect(() => {
    const node = ref.current
    if (!rises || !node) return
    const visible = new IntersectionObserver(([e]) =>
      setActive(e.isIntersecting)
    )
    visible.observe(node)
    return () => visible.disconnect()
  }, [rises])
  if (!days) return <div className={classes.title}>GitHub · @{login}</div>
  const { total, current, longest } = streaks(days)
  const peak = Math.max(1, ...days.map((d) => d.contributionCount))
  /** Cells free above the first day, whose week may have started before. */
  const start = new Date(days[0].date).getUTCDay()
  const rows = ROWS[size] ?? 1
  const cols = Math.ceil((start + days.length) / 7 / rows)
  /** The last week is always the last one of its row. */
  const skipped = cols * rows - Math.ceil((start + days.length) / 7)
  const width = cols + (sky ? LEAN + 1 : -0.15)
  const height = rows * 8 - (sky ? 1 : 1.15)
  return (
    <div className={classes.root}>
      <div className={classes.title}>
        {total} {italian ? "contributi" : "contributions"}
      </div>
      <div
        ref={ref}
        className={classes.weeks}
        data-year={size === "4x1" || undefined}
        data-rows={rows > 1 || undefined}
      >
        <svg
          role="img"
          aria-label={`GitHub @${login}`}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio={rows > 1 ? "xMidYMid" : "xMaxYMid slice"}
        >
          {/* One string: React leaves out a title made of parts. */}
          <title>{`GitHub @${login}`}</title>
          {days.map(({ date, contributionCount: n }, i) => {
            const week = skipped + Math.floor((start + i) / 7),
              x = week % cols,
              y = (start + i) % 7,
              top = Math.floor(week / cols) * 8
            const h = (n * 3) / peak
            const fill = `color-mix(in srgb,var(--bio-accent) ${n ? 30 + 70 * Math.sqrt(n / peak) : 0}%,currentColor 12%)`
            return (
              <g
                key={date}
                transform={`translate(${sky ? x + LEAN - y : x} ${top + (sky ? 3 + (x / cols + y / 7) * 1.7 : y)})`}
                fill={fill}
              >
                <title>{`${date} · ${n}`}</title>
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
      <p className={classes.subtitle}>
        {italian ? "Serie" : "Streak"} {current} · {italian ? "Record" : "Best"}{" "}
        {longest}
      </p>
    </div>
  )
}
