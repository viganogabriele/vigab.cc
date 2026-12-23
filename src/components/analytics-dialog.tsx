"use client"

import {
  ChartColumn,
  Copy,
  Download,
  Globe,
  Link2,
  MapPin,
  MonitorSmartphone,
  Pointer,
  QrCode,
  Shuffle,
  Target,
  Users,
} from "lucide-react"
import Link from "next/link"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useAnalytics } from "@/hooks/urls"
import { copyToClipboard } from "@/lib/clipboard"
import type { AnalyticsScope } from "@/lib/schemas"
import { cn, makeAliasUrl } from "@/lib/utils"
import {
  BarChart,
  countryName,
  LifetimeChart,
  Sparkline,
} from "./analytics-chart"
import { useDomain } from "./domain-provider"
import { IconButton } from "./icon-button"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs"

interface AnalyticsDialogProps {
  open: boolean
  shortCode?: string
  onClose: () => void
  /** Both are left out where there is nothing to open them in. */
  onQrCode?: (aliasCode?: string) => void
  onEdit?: () => void
}

/**
 * Every address with its clicks; choosing one filters the charts below. Scopes
 * are told apart by `aliasId`: an alias can be called "link" or "primary" too,
 * so `key` is not unique.
 */
export function Addresses({
  scopes,
  selected,
  select,
  onQrCode,
}: {
  scopes: AnalyticsScope[]
  selected: number
  select: (aliasId: number) => void
  onQrCode?: (aliasCode?: string) => void
}) {
  const domain = useDomain()
  const total = Math.max(1, scopes[0].lifetimeClicks)
  const row = (scope: AnalyticsScope) => {
    const isAddress = scope.aliasId >= 0
    const isPrimary = scope.aliasId === 0
    const code = scope.label.slice(1)
    const current = scope.aliasId === selected
    return (
      <li key={scope.aliasId} className="flex items-center gap-1 pr-1">
        <button
          type="button"
          aria-pressed={current}
          onClick={() => select(scope.aliasId)}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50",
            current && "bg-accent"
          )}
        >
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className={cn("truncate", isAddress && "font-mono")}>
              {scope.label}
            </span>
            {isPrimary && <Badge variant="secondary">Primary</Badge>}
          </span>
          <span
            aria-hidden="true"
            className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-muted max-sm:hidden"
          >
            <span
              className="block h-full bg-blue-500/80"
              style={{ width: `${(scope.lifetimeClicks / total) * 100}%` }}
            />
          </span>
          <span className="w-10 shrink-0 text-right font-medium tabular-nums">
            {scope.lifetimeClicks}
          </span>
        </button>
        {/* Rows without buttons keep their place, so the numbers line up. */}
        <span className="flex w-17 shrink-0 gap-1">
          {isAddress && (
            <>
              <IconButton
                label={`Copy /${code}`}
                onClick={() => copyToClipboard(makeAliasUrl(domain, code))}
              >
                <Copy />
              </IconButton>
              {onQrCode && (
                <IconButton
                  label={`QR code for /${code}`}
                  onClick={() => onQrCode(isPrimary ? undefined : code)}
                >
                  <QrCode />
                </IconButton>
              )}
            </>
          )}
        </span>
      </li>
    )
  }
  const sources = scopes.filter((scope) => scope.key.startsWith("source:"))
  return (
    <section aria-label="Clicks by address" className="rounded-md border p-1">
      <ul>{scopes.filter((scope) => !sources.includes(scope)).map(row)}</ul>
      {sources.length > 0 && (
        <>
          <p className="mt-1 border-t px-3 pt-2 pb-1 text-xs text-muted-foreground">
            Of these clicks, how many came from
          </p>
          <ul>{sources.map(row)}</ul>
        </>
      )}
    </section>
  )
}

export function SummaryTile({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-1 rounded-md border bg-muted/40 px-3 py-2">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </span>
      <span className="text-xl font-semibold tabular-nums">{value}</span>
    </div>
  )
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
  const total = rows.reduce((s, row) => s + row.clicks, 0)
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

export function AnalyticsDialog({
  open,
  shortCode,
  onClose,
  onQrCode,
  onEdit,
}: AnalyticsDialogProps) {
  const { analytics, loading, error } = useAnalytics(shortCode, open)
  // Null shows the first scope, which covers the whole link.
  const [scopeId, setScopeId] = useState<number | null>(null)

  // Reset the scope selector each time a different URL's dialog opens.
  useEffect(() => {
    if (open) setScopeId(null)
  }, [open])

  useEffect(() => {
    if (error) toast.error("Failed to load analytics")
  }, [error])

  if (!shortCode) return null

  const scopes = analytics?.scopes ?? []
  const scope = scopes.find((s) => s.aliasId === scopeId) ?? scopes[0]
  const topCountries = scope?.countries.slice(0, 3) ?? []

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-x-hidden overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-mono">
            <ChartColumn className="h-4 w-4 shrink-0 text-muted-foreground" />/
            {shortCode}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Anonymous, aggregated click analytics. No cookies, no
            fingerprinting.{" "}
            <Link href="/privacy" target="_blank" className="underline">
              How this works
            </Link>
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <p className="text-sm text-muted-foreground text-center py-10">
            Loading analytics…
          </p>
        ) : !scope ? (
          <p className="text-sm text-muted-foreground text-center py-10">
            No analytics available yet.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <Addresses
              scopes={scopes}
              selected={scope.aliasId}
              select={setScopeId}
              onQrCode={onQrCode}
            />

            {/* Compact summary */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <SummaryTile
                icon={<Pointer className="h-3 w-3" />}
                label="Total clicks"
                value={scope.lifetimeClicks}
              />
              <SummaryTile
                icon={<Users className="h-3 w-3" />}
                label="Unique today (est.)"
                value={scope.uniqueToday}
              />
              <SummaryTile
                icon={<Globe className="h-3 w-3" />}
                label="Top countries"
                value={
                  topCountries.length > 0 ? (
                    <span className="flex flex-wrap gap-1 text-sm font-medium">
                      {topCountries.map((c) => (
                        <span
                          key={c.countryCode}
                          className="rounded bg-muted px-1.5 py-0.5"
                          title={`${countryName(c.countryCode)}: ${c.clicks}`}
                        >
                          {countryName(c.countryCode)} {c.clicks}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="text-sm text-muted-foreground">—</span>
                  )
                }
              />
            </div>

            {scope.lifetimeClicks > scope.totalClicks && (
              <p className="text-xs text-muted-foreground">
                The charts cover {scope.totalClicks} of these{" "}
                {scope.lifetimeClicks} clicks: older ones were counted without a
                date.
              </p>
            )}

            {/* Recent trend */}
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <span className="text-xs text-muted-foreground">
                Recent daily trend
              </span>
              <Sparkline points={scope.daily} />
            </div>

            {/* Time charts */}
            <Tabs defaultValue="day">
              <TabsList className="w-full max-sm:[&_button]:px-1 max-sm:[&_button]:text-xs">
                <TabsTrigger value="hour" className="flex-1">
                  By hour
                </TabsTrigger>
                <TabsTrigger value="day" className="flex-1">
                  By day
                </TabsTrigger>
                <TabsTrigger value="month" className="flex-1">
                  By month
                </TabsTrigger>
                <TabsTrigger value="created" className="flex-1">
                  Since created
                </TabsTrigger>
              </TabsList>
              <TabsContent value="hour" className="pt-3">
                <BarChart points={scope.hourly} type="hour" />
              </TabsContent>
              <TabsContent value="day" className="pt-3">
                <BarChart points={scope.daily} type="day" />
              </TabsContent>
              <TabsContent value="month" className="pt-3">
                <BarChart points={scope.monthly} type="month" />
              </TabsContent>
              {analytics && (
                <TabsContent
                  value="created"
                  className="flex flex-col gap-3 pt-3"
                >
                  <p className="text-xs text-muted-foreground">
                    Created on{" "}
                    {analytics.createdAt.toLocaleDateString(undefined, {
                      dateStyle: "long",
                    })}
                  </p>
                  <LifetimeChart
                    scope={scope}
                    createdAt={analytics.createdAt}
                  />
                </TabsContent>
              )}
            </Tabs>

            <Breakdown
              title="Clicks by country"
              icon={<Globe />}
              rows={scope.countries.map((c) => ({
                value: countryName(c.countryCode),
                clicks: c.clicks,
              }))}
            />
            {/* Only about the whole link, and only where they are used. */}
            {scopes[0].variants.length > 0 && scope === scopes[0] && (
              <Breakdown
                title="Split test"
                icon={<Shuffle />}
                rows={scope.variants}
              />
            )}
            {scopes[0].places.length > 0 && scope === scopes[0] && (
              <Breakdown
                title="QR codes by place"
                icon={<MapPin />}
                rows={scope.places}
              />
            )}
            {analytics && analytics.conversions.length > 0 && (
              <Breakdown
                title="Conversions"
                icon={<Target />}
                rows={analytics.conversions.map(
                  ({ event, variant, total }) => ({
                    value: variant ? `${event} (${variant})` : event,
                    clicks: total,
                  })
                )}
              />
            )}
            <Breakdown
              title="Where clicks come from"
              icon={<Link2 />}
              rows={scope.referrers}
            />
            <Breakdown
              title="Devices"
              icon={<MonitorSmartphone />}
              rows={scope.devices}
            />

            <p className="text-xs text-muted-foreground opacity-70">
              Unique counts are same-day estimates derived from a rotating daily
              hash — approximate, never used for cross-day tracking. Country is
              approximate and geolocation may be unavailable ("Unknown"). Sites
              and devices are counted from the day this was added; apps often do
              not say where a click comes from ("Direct").
            </p>
          </div>
        )}

        <DialogFooter>
          {onEdit && (
            <Button variant="outline" className="sm:mr-auto" onClick={onEdit}>
              Edit link and aliases
            </Button>
          )}
          <Button asChild variant="outline">
            <a
              href={`/api/export/analytics?shortCode=${encodeURIComponent(shortCode)}`}
              download
            >
              <Download />
              Download CSV
            </a>
          </Button>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
