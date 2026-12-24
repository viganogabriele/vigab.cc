import { useQuery } from "@tanstack/react-query"
import {
  ChartColumn,
  Copy,
  Globe,
  Link2,
  MonitorSmartphone,
  MousePointerClick,
  Percent,
  Users,
} from "lucide-react"
import { useState } from "react"
import { BarChart, countryName } from "@/components/analytics-chart"
import { Breakdown, SummaryTile } from "@/components/analytics-dialog"
import { useSiteUrl } from "@/components/domain-provider"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { bioContract } from "@/lib/bio-contract"
import { bioPath } from "@/lib/bio-seo"
import { NO_REFERRER, VISIT_MARK } from "@/lib/click-dimensions"
import { copyToClipboard } from "@/lib/clipboard"
import { request } from "./api"
import { Field } from "./fields"

const DAYS = 30

// A Map, because visitors choose these names: "constructor" is one too.
const sourceNames = new Map([
  ["qr", "QR code of the page"],
  [NO_REFERRER, "Direct or unknown"],
])

/** Traffic of all public pages; opens the details. */
export function Stats({ slug }: { slug: string | null }) {
  const { data } = useQuery({
    queryKey: ["bio-stats"],
    queryFn: async () =>
      bioContract.stats.responses[200].parse(await request("bio/stats")),
  })
  if (!data) return null

  // Short link clicks are hidden from people who cannot read short links.
  const clicks = data.clicks === null ? null : data.clicks + data.direct_clicks
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">
          <ChartColumn /> {data.views} visits
          <span className="font-normal text-muted-foreground max-sm:hidden lg:max-xl:hidden">
            in {DAYS} days
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent
        // The first field is at the very end, and would open the keyboard.
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus()
        }}
        className="max-h-[90vh] overflow-x-hidden overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>Visits to your bio</DialogTitle>
          <DialogDescription>
            All pages, last {DAYS} days. Anonymous totals, without cookies.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <SummaryTile
            icon={<ChartColumn className="size-3" />}
            label="Visits"
            value={data.views}
          />
          <SummaryTile
            icon={<Users className="size-3" />}
            label="Unique (est.)"
            value={data.unique_views}
          />
          <SummaryTile
            icon={<MousePointerClick className="size-3" />}
            label={clicks === null ? "Direct clicks" : "Clicks"}
            value={clicks ?? data.direct_clicks}
          />
          <SummaryTile
            icon={<Percent className="size-3" />}
            label="Clicks per visit"
            value={
              clicks !== null && data.views > 0
                ? `${Math.round((clicks / data.views) * 100)}%`
                : "—"
            }
          />
        </div>
        <Traffic views={data.views} />
        <MarkedLink path={bioPath(slug)} />
      </DialogContent>
    </Dialog>
  )
}

function Traffic({ views }: { views: number }) {
  const { data, error } = useQuery({
    queryKey: ["bio-traffic"],
    queryFn: async () =>
      bioContract.traffic.responses[200].parse(await request("bio/traffic")),
  })
  if (!data)
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        {error
          ? `The details could not be loaded: ${error.message}`
          : "Loading…"}
      </p>
    )
  const rows = (
    counts: typeof data.sources,
    name: (value: string) => string = (value) => value
  ) => counts.map(({ value, views }) => ({ value: name(value), clicks: views }))
  const known = data.sources.reduce((sum, { views }) => sum + views, 0)
  return (
    <div className="space-y-4">
      <BarChart
        type="day"
        unit="visits"
        days={DAYS}
        points={data.days.map(({ date, views, unique_views }) => ({
          bucketStart: new Date(`${date}T00:00:00Z`),
          clicks: views,
          unique: unique_views,
        }))}
      />
      <Breakdown
        title="Where visits come from"
        icon={<Link2 />}
        rows={rows(data.sources, (value) => sourceNames.get(value) ?? value)}
      />
      {known < views && (
        <p className="text-xs text-muted-foreground">
          {views - known} earlier visits were counted before this was recorded.
        </p>
      )}
      <Breakdown
        title="Devices"
        icon={<MonitorSmartphone />}
        rows={rows(data.devices)}
      />
      <Breakdown
        title="Countries"
        icon={<Globe />}
        rows={rows(data.countries, countryName)}
      />
    </div>
  )
}

/** Files and apps do not say where a visit started; a marked link does. */
function MarkedLink({ path }: { path: string }) {
  const site = useSiteUrl()
  const [typed, setTyped] = useState("")
  const mark = typed.trim().toLowerCase().replace(/\s+/g, "-")
  const valid = VISIT_MARK.test(mark)
  const link = `${site}${path}?src=${mark || "cv"}`
  return (
    <div className="border-t pt-4">
      <Field
        label="Recognize one place"
        hint={
          mark && !valid
            ? "Use letters, numbers and dashes."
            : `Name it, then share ${link} there. Its visits get a row of their own.`
        }
      >
        {(id) => (
          <div className="flex gap-2">
            <Input
              id={id}
              maxLength={40}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              placeholder="cv, email, talk…"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              disabled={!valid}
              onClick={() => copyToClipboard(link)}
            >
              <Copy /> Copy link
            </Button>
          </div>
        )}
      </Field>
    </div>
  )
}
