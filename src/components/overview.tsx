"use client"

import {
  CalendarClock,
  Eye,
  Globe,
  Link2,
  MonitorSmartphone,
  Pointer,
  QrCode,
  Target,
  TrendingDown,
  TrendingUp,
  Unlink,
  Users,
} from "lucide-react"
import type { Overview } from "@/lib/schemas"
import type { SiteUrl } from "@/lib/site-url"
import { cn, displayCode, displayUrl, makeAliasUrl } from "@/lib/utils"
import { countryName } from "./analytics-chart"
import { Breakdown } from "./analytics-dialog"

const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
})
const number = new Intl.NumberFormat("en")
const dayOfYear = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "2-digit",
  timeZone: "UTC",
})
const at = (date: string, withYear = false) =>
  (withYear ? dayOfYear : day).format(new Date(`${date}T00:00:00Z`))

/** "+12%" against the period before, or "new" where that one was empty. */
function Change({ now, before }: { now: number; before: number }) {
  if (!before && !now) return null
  const percent = before ? Math.round(((now - before) / before) * 100) : null
  const down = percent !== null && percent < 0
  const Icon = down ? TrendingDown : TrendingUp
  return (
    <span
      title={`${number.format(before)} in the period before`}
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium tabular-nums",
        percent === 0
          ? "text-muted-foreground"
          : down
            ? "text-amber-500"
            : "text-emerald-500"
      )}
    >
      {percent !== 0 && <Icon className="size-3.5" aria-hidden="true" />}
      {percent === null ? "new" : `${percent > 0 ? "+" : ""}${percent}%`}
    </span>
  )
}

function Tile({
  icon,
  label,
  value,
  children,
}: {
  icon: React.ReactNode
  label: string
  value: number
  children?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border bg-muted/40 px-4 py-3">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground [&_svg]:size-3.5">
        {icon}
        {label}
      </span>
      <span className="flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums">
          {number.format(value)}
        </span>
        {children}
      </span>
    </div>
  )
}

const [WIDTH, HEIGHT] = [720, 180]

/** Weeks that end today, named after their first day. */
function byWeek(days: Overview["daily"]) {
  const weeks: Overview["daily"] = []
  for (let end = days.length; end > 0; end -= 7) {
    const week = days.slice(Math.max(0, end - 7), end)
    weeks.unshift({
      date: week[0].date,
      clicks: week.reduce((total, d) => total + d.clicks, 0),
      previous: week.reduce((total, d) => total + d.previous, 0),
    })
  }
  return weeks
}

/** Clicks of every day, over a line with the same days of the period before. */
function Daily({
  daily: days,
  compare,
}: {
  daily: Overview["daily"]
  compare: boolean
}) {
  // Past a year the days would be thinner than a pixel.
  const weekly = days.length > 366
  const daily = weekly ? byWeek(days) : days
  const title = weekly ? "Clicks by week" : "Clicks by day"
  const max = Math.max(1, ...daily.flatMap((d) => [d.clicks, d.previous]))
  const step = WIDTH / daily.length
  const bar = Math.max(1, step - Math.min(4, step * 0.25))
  const y = (value: number) => HEIGHT - (value / max) * (HEIGHT - 8)
  const labels = daily.length > 7 ? Math.ceil(daily.length / 6) : 1
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="mr-auto text-sm font-medium text-foreground">
          {title}
        </span>
        {compare && (
          <>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-blue-500/80" />
              This period
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-4 border-t-2 border-dashed border-amber-400" />
              The one before
            </span>
          </>
        )}
        <span className="tabular-nums">Highest: {number.format(max)}</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="h-44 w-full overflow-visible border-b"
        aria-hidden="true"
      >
        {daily.map((d, index) => (
          <g key={d.date}>
            <rect
              x={index * step + (step - bar) / 2}
              y={y(d.clicks)}
              width={bar}
              height={HEIGHT - y(d.clicks)}
              className="fill-blue-500/80"
            />
            {/* The whole column answers to the pointer, not only the bar. */}
            <rect
              x={index * step}
              y={0}
              width={step}
              height={HEIGHT}
              className="fill-transparent hover:fill-foreground/5"
            >
              <title>
                {`${weekly ? "Week from " : ""}${at(d.date, weekly)}: ${d.clicks} clicks${compare ? ` (${d.previous} the period before)` : ""}`}
              </title>
            </rect>
          </g>
        ))}
        {compare && (
          <polyline
            points={daily
              .map((d, index) => `${(index + 0.5) * step},${y(d.previous)}`)
              .join(" ")}
            fill="none"
            vectorEffect="non-scaling-stroke"
            className="pointer-events-none stroke-amber-400"
            strokeWidth={1.5}
            strokeDasharray="4 4"
          />
        )}
      </svg>
      <div
        className="flex text-[10px] text-muted-foreground"
        aria-hidden="true"
      >
        {daily.map((d, index) => (
          <span key={d.date} className="w-0 flex-1 whitespace-nowrap">
            {index % labels === 0 && at(d.date, weekly)}
          </span>
        ))}
      </div>
      <div className="sr-only">
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th>{weekly ? "Week from" : "Day"}</th>
              <th>Clicks</th>
              {compare && <th>The period before</th>}
            </tr>
          </thead>
          <tbody>
            {daily.map((d) => (
              <tr key={d.date}>
                <td>{at(d.date, weekly)}</td>
                <td>{d.clicks}</td>
                {compare && <td>{d.previous}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  )
}

/** The numbers of all links, in the dashboard and in shared reports. */
export function OverviewView({
  overview,
  site,
  onLink,
}: {
  overview: Overview
  site: SiteUrl
  /** Opens the statistics of one link; without it, the link itself opens. */
  onLink?: (shortCode: string) => void
}) {
  const { totals, daily, links, health, conversions } = overview
  const compare = !overview.all_time
  const name =
    "block max-w-full truncate text-left font-mono text-sm hover:underline"
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile icon={<Pointer />} label="Clicks" value={totals.clicks}>
          {compare && <Change now={totals.clicks} before={totals.previous} />}
        </Tile>
        <Tile
          icon={<Users />}
          label="Unique visitors (est.)"
          value={totals.uniques}
        />
        <Tile icon={<QrCode />} label="QR scans" value={totals.scans} />
        <Tile icon={<Eye />} label="Bio visits" value={totals.views}>
          {compare && (
            <Change now={totals.views} before={totals.previous_views} />
          )}
        </Tile>
      </div>
      {overview.undated > 0 && (
        <p className="-mt-3 text-xs text-muted-foreground">
          Not included: {number.format(overview.undated)} older clicks that were
          counted without a date.
        </p>
      )}
      <Daily daily={daily} compare={compare} />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-medium">
            <Link2 className="size-4 text-muted-foreground" />
            Most clicked
          </h3>
          <ul className="divide-y rounded-md border">
            {!links.length && (
              <li className="py-6 text-center text-sm text-muted-foreground">
                No clicks yet.
              </li>
            )}
            {links.map((link) => (
              <li
                key={link.short_code}
                className="flex items-center gap-3 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  {onLink ? (
                    <button
                      type="button"
                      className={name}
                      onClick={() => onLink(link.short_code)}
                    >
                      {displayCode(link.short_code)}
                    </button>
                  ) : (
                    <a
                      className={name}
                      href={makeAliasUrl(site, link.short_code)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {displayCode(link.short_code)}
                    </a>
                  )}
                  <p className="truncate text-xs text-muted-foreground">
                    {displayUrl(link.original_url)}
                  </p>
                </div>
                {compare && <Change now={link.clicks} before={link.previous} />}
                <span className="w-12 text-right text-sm font-medium tabular-nums">
                  {number.format(link.clicks)}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <div className="flex min-w-0 flex-col gap-6">
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Links right now</h3>
            <ul className="grid grid-cols-2 gap-3 text-sm">
              {[
                [<Link2 key="i" />, "in the list", health.links, false],
                [
                  <Unlink key="i" />,
                  "broken",
                  health.broken,
                  health.broken > 0,
                ],
                [
                  <CalendarClock key="i" />,
                  "end within a week",
                  health.expiring,
                  false,
                ],
                [
                  <Target key="i" />,
                  compare ? "new in this period" : "created in all",
                  health.created,
                  false,
                ],
              ].map(([icon, label, value, alarm]) => (
                <li
                  key={label as string}
                  className={cn(
                    "flex items-center gap-2 rounded-md border px-3 py-2 [&_svg]:size-4 [&_svg]:shrink-0",
                    alarm ? "text-destructive" : "text-muted-foreground"
                  )}
                >
                  {icon}
                  <span className="min-w-0">
                    <span
                      className={cn(
                        "font-medium tabular-nums",
                        !alarm && "text-foreground"
                      )}
                    >
                      {value}
                    </span>{" "}
                    {label}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          {conversions.length > 0 && (
            <Breakdown
              title="Conversions"
              icon={<Target />}
              rows={conversions}
            />
          )}
          <Breakdown
            title="Where clicks come from"
            icon={<Link2 />}
            rows={overview.referrers}
          />
          <Breakdown
            title="Devices"
            icon={<MonitorSmartphone />}
            rows={overview.devices}
          />
          <Breakdown
            title="Countries"
            icon={<Globe />}
            rows={overview.countries.map(({ value, clicks }) => ({
              value: countryName(value),
              clicks,
            }))}
          />
        </div>
      </div>
    </div>
  )
}
