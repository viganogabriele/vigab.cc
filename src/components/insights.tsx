"use client"

import { useQueryClient } from "@tanstack/react-query"
import { Bot, Copy, Download, Share2, X } from "lucide-react"
import { useId, useState } from "react"
import { apiPath, useOverview, useProjects, useReports } from "@/hooks/platform"
import { useAction } from "@/hooks/use-action"
import { copyToClipboard } from "@/lib/clipboard"
import { cn } from "@/lib/utils"
import { AnalyticsDialog } from "./analytics-dialog"
import { request } from "./bio/editor/api"
import { useDomain } from "./domain-provider"
import { IconButton } from "./icon-button"
import { OverviewView } from "./overview"
import { Button } from "./ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { Segmented } from "./ui/segmented"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select"
import { Toggle } from "./ui/toggle"

const ALL = "__all__"

export function ProjectFilter({
  value,
  onChange,
  className,
}: {
  value?: string
  onChange: (project?: string) => void
  className?: string
}) {
  const { data: projects = [] } = useProjects()
  return (
    <Select
      value={value ?? ALL}
      onValueChange={(next) => onChange(next === ALL ? undefined : next)}
      disabled={!projects.length && !value}
    >
      <SelectTrigger
        aria-label="Filter by project"
        className={cn("w-full", className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>All projects</SelectItem>
        {projects.map(({ name }) => (
          <SelectItem key={name} value={name}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Pages with these numbers for people without an account. */
function ReportsDialog({
  open,
  project,
  onOpenChange,
}: {
  open: boolean
  project?: string
  onOpenChange: (open: boolean) => void
}) {
  const id = useId()
  const client = useQueryClient()
  const { data } = useReports(open)
  const [name, setName] = useState("")
  const [days, setDays] = useState("30")
  const [address, setAddress] = useState<string>()
  const [busy, run] = useAction()
  const reload = () => client.invalidateQueries({ queryKey: ["reports"] })
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setAddress(undefined)
        onOpenChange(next)
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Share these numbers</DialogTitle>
          <DialogDescription>
            A page that anyone with the address can read, without an account. It
            shows the last 30 days
            {project ? ` of “${project}”` : " of all links"} and stays up to
            date.
          </DialogDescription>
        </DialogHeader>
        {address && (
          <div className="flex flex-col gap-2 rounded-md border border-primary p-3">
            <p className="text-sm font-medium" aria-live="polite">
              Copy the address now. It will not be shown again.
            </p>
            <div className="flex gap-2">
              <Input
                readOnly
                aria-label="Address of the report"
                className="font-mono text-xs"
                value={address}
                onFocus={(e) => e.target.select()}
              />
              <IconButton
                size="icon"
                variant="outline"
                label="Copy the address"
                onClick={() => copyToClipboard(address)}
              >
                <Copy />
              </IconButton>
            </div>
          </div>
        )}
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void run(async () => {
              const { url } = await request("reports", "POST", {
                name: name.trim(),
                project: project ?? null,
                ...(days !== "0" && { expires_in_days: Number(days) }),
              })
              setAddress(url)
              setName("")
              await reload()
            })
          }}
        >
          <div className="flex min-w-40 flex-1 flex-col gap-1.5">
            <Label htmlFor={`${id}-name`}>Title</Label>
            <Input
              id={`${id}-name`}
              maxLength={80}
              placeholder="Open day 2027"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-days`}>Works for</Label>
            <Select value={days} onValueChange={setDays}>
              <SelectTrigger id={`${id}-days`} className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">7 days</SelectItem>
                <SelectItem value="30">30 days</SelectItem>
                <SelectItem value="365">1 year</SelectItem>
                <SelectItem value="0">Until closed</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={busy || !name.trim()}>
            Create
          </Button>
        </form>
        <ul className="divide-y">
          {data?.map((report) => (
            <li key={report.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{report.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {report.project ?? "All links"} ·{" "}
                  {report.expires_at
                    ? `until ${report.expires_at.toLocaleDateString()}`
                    : "until closed"}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await request(`reports/${report.id}`, "DELETE")
                    await reload()
                  }, "Report closed")
                }
              >
                <X /> Close
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

/** All links together, next to the period before. */
export function Insights({ canWrite }: { canWrite: boolean }) {
  const domain = useDomain()
  const [days, setDays] = useState<"7" | "30" | "90" | "365" | "all">("30")
  const [project, setProject] = useState<string>()
  const [bots, setBots] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [link, setLink] = useState<string>()
  const { data, error, isPlaceholderData } = useOverview({
    days: days === "all" ? days : Number(days),
    project,
    bots,
  })
  return (
    <Card className="max-sm:gap-3 max-sm:py-3">
      <CardHeader className="max-sm:px-3">
        <CardTitle>Insights</CardTitle>
        <CardDescription className="max-sm:hidden">
          Every link together, next to the period before
        </CardDescription>
        <CardAction className="flex gap-2">
          <Button variant="outline" asChild>
            <a
              href={`/api/${apiPath("export/statistics", { days, project })}`}
              download
              title="Every number of this period in one file, ready for an AI"
            >
              <Download />
              Export
            </a>
          </Button>
          {canWrite && (
            <Button variant="outline" onClick={() => setSharing(true)}>
              <Share2 />
              Share
            </Button>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-6 max-sm:px-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Period"
            value={days}
            options={[
              { value: "7", label: "7 days" },
              { value: "30", label: "30 days" },
              { value: "90", label: "90 days" },
              { value: "365", label: "Year" },
              { value: "all", label: "All" },
            ]}
            onChange={setDays}
            className="max-sm:w-full max-sm:[&_button]:px-1.5"
          />
          <ProjectFilter
            value={project}
            onChange={setProject}
            className="w-44"
          />
          <Toggle
            variant="outline"
            pressed={bots}
            onPressedChange={setBots}
            title="Previews of chats, search engines and scripts"
          >
            <Bot className="size-4" />
            Count bots
          </Toggle>
        </div>
        {error && !data ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            The numbers could not be loaded.
          </p>
        ) : !data ? (
          <div aria-busy="true" className="h-96 animate-pulse">
            <div className="h-full rounded-lg bg-muted" />
          </div>
        ) : (
          <div
            aria-busy={isPlaceholderData}
            className={cn(
              "transition-opacity",
              isPlaceholderData && "opacity-60"
            )}
          >
            <OverviewView overview={data} domain={domain} onLink={setLink} />
          </div>
        )}
      </CardContent>
      <ReportsDialog
        open={sharing}
        project={project}
        onOpenChange={setSharing}
      />
      <AnalyticsDialog
        open={!!link}
        shortCode={link}
        onClose={() => setLink(undefined)}
      />
    </Card>
  )
}
