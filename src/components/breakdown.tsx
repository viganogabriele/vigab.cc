import type { AnalyticsScope } from "@/lib/schemas"

const regionNames = new Map<string, Intl.DisplayNames>()

function displayNamesFor(locale: string): Intl.DisplayNames {
  let cached = regionNames.get(locale)
  if (!cached) {
    cached = new Intl.DisplayNames(locale, { type: "region" })
    regionNames.set(locale, cached)
  }
  return cached
}

/**
 * ISO alpha-2 -> display name; falls back to the raw value (e.g. "Unknown").
 * Defaults to "en" so SSR and client hydration always match regardless of
 * browser locale.
 */
export function countryName(code: string, locale = "en"): string {
  if (code === "Unknown") return "Unknown"
  try {
    return displayNamesFor(locale).of(code) ?? code
  } catch {
    return code
  }
}

export function Breakdown({
  title,
  icon,
  rows,
}: {
  title: string
  icon: React.ReactNode
  rows: AnalyticsScope["referrers"]
}) {
  const total = Math.max(
    1,
    rows.reduce((s, row) => s + row.clicks, 0)
  )
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium flex items-center gap-1.5 [&_svg]:size-4 [&_svg]:text-muted-foreground">
        {icon}
        {title}
      </span>
      <div className="flex flex-col divide-y rounded-md border overflow-hidden">
        {rows.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-6">
            No data yet.
          </p>
        )}
        {rows.slice(0, 12).map(({ value, clicks }) => (
          <div
            key={value}
            className="flex items-center gap-3 px-3 py-2 text-sm"
          >
            <span className="flex-1 truncate" title={value}>
              {value}
            </span>
            <div className="w-24 h-2 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full bg-blue-500/80"
                style={{ width: `${(clicks / total) * 100}%` }}
              />
            </div>
            <span className="w-10 text-right tabular-nums text-muted-foreground">
              {clicks}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
