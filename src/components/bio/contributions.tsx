"use client"

import { useEffect, useRef, useState } from "react"
import type { BioLiveData } from "@/lib/bio-live"
import { streaks } from "@/lib/contributions"

/** A year of GitHub contributions, as many weeks as fit in the card. */
export function Contributions({
  days,
  sky,
  full,
  login,
  italian,
}: {
  days: BioLiveData[number]["contributions"]
  sky: boolean
  full: boolean
  login: string
  italian: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [phone, setPhone] = useState(true)
  const [active, setActive] = useState(false)
  const hasDays = !!days
  useEffect(() => {
    const node = ref.current
    if (!hasDays || !node) return
    // As in the stylesheet, a phone is a narrow page: the editor previews it.
    const page = node.closest("main")
    const resize = new ResizeObserver(() => {
      setWidth(node.clientWidth)
      setPhone((page?.clientWidth ?? window.innerWidth) < 640)
    })
    const visible = new IntersectionObserver(([e]) =>
      setActive(e.isIntersecting)
    )
    resize.observe(node)
    visible.observe(node)
    return () => {
      resize.disconnect()
      visible.disconnect()
    }
  }, [hasDays])
  if (!days) return <strong>GitHub · @{login}</strong>
  const { total, current, longest } = streaks(days)
  const peak = Math.max(1, ...days.map((d) => d.contributionCount))
  const end = new Date(days[days.length - 1].date).getUTCDay()
  const cols =
    full && width >= 230 && !phone
      ? 54
      : Math.min(phone ? 40 : 26, Math.floor(width / 9))
  const shown = days.slice(-((cols - 1) * 7 + end + 1))
  const step = Math.min(full && !phone ? 13 : 9, width / (cols + (sky ? 7 : 0)))
  return (
    <div
      ref={ref}
      style={{ width: "100%", minWidth: 0, fontSize: 12, lineHeight: 1.35 }}
    >
      <b>
        {total} {italian ? "contributi" : "contributions"}
      </b>
      {width >= 145 && (
        <svg
          role="img"
          aria-label={`GitHub @${login}`}
          width="100%"
          height={step * 7}
          viewBox={`0 0 ${width} ${step * 7}`}
          style={{ display: "block" }}
        >
          <title>GitHub @{login}</title>
          {shown.map(({ date, contributionCount: n }, i) => {
            const offset = i + cols * 7 - 6 + end - shown.length,
              x = Math.floor(offset / 7),
              y = offset % 7
            const h = (n * 3) / peak
            const fill = `color-mix(in srgb,var(--bio-accent) ${n ? 30 + 70 * Math.sqrt(n / peak) : 0}%,currentColor 12%)`
            return (
              <g
                key={date}
                transform={`translate(${step * (sky ? x + 6 - y : x)} ${step * (sky ? 3 + (x / cols + y / 7) * 1.7 : y)}) scale(${step})`}
                fill={fill}
              >
                <title>
                  {date} · {n}
                </title>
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
      )}
      <div>
        {italian ? "Serie" : "Streak"} {current} · {italian ? "Record" : "Best"}{" "}
        {longest}
      </div>
    </div>
  )
}
