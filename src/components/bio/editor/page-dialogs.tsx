import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Copy, ExternalLink, History, Loader2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { ConfirmButton } from "@/components/confirm-button"
import { ProjectSelect } from "@/components/project-select"
import { Button } from "@/components/ui/button"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useAction } from "@/hooks/use-action"
import {
  BioPageSettings,
  type BioVersion,
  bioContract,
  StoredBioDocument,
} from "@/lib/bio-contract"
import { bioPath } from "@/lib/bio-seo"
import { copyToClipboard } from "@/lib/clipboard"
import { toLocalInput } from "@/lib/link-access-draft"
import { type BioSettingsPatch, MIN_PASSWORD_LENGTH } from "@/lib/validations"
import { request } from "./api"
import { Choice, Field, More } from "./fields"
import { type Doc, normalizeDestination, toDocument } from "./model"
import { on } from "./query"

const settingsKey = (slug: string | null) => ["bio-settings", slug]

export const useSettings = (slug: string | null, enabled: boolean) =>
  useQuery({
    queryKey: settingsKey(slug),
    queryFn: async () =>
      BioPageSettings.parse(await request(`bio/settings${on(slug)}`)),
    enabled,
  })

/** What only people with this address see, before it is online. */
const draftUrl = (slug: string | null, token: string) =>
  `${window.location.origin}${bioPath(slug)}?draft=${token}`

const when = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
})

/** Who opens the page, and where it leads for a while. */
export function SettingsForm({
  slug,
  close,
}: {
  slug: string | null
  close: () => void
}) {
  const { data } = useSettings(slug, true)
  return (
    <>
      <DialogHeader>
        <DialogTitle>Page settings</DialogTitle>
        <DialogDescription>
          They apply at once, whatever is still unsaved on the page.
        </DialogDescription>
      </DialogHeader>
      {data ? (
        <SettingsFields slug={slug} settings={data} close={close} />
      ) : (
        <Loader2 className="mx-auto my-8 animate-spin" />
      )}
    </>
  )
}

function SettingsFields({
  slug,
  settings,
  close,
}: {
  slug: string | null
  settings: BioPageSettings
  close: () => void
}) {
  const client = useQueryClient()
  const [busy, run] = useAction()
  const [visibility, setVisibility] = useState(settings.visibility)
  const [project, setProject] = useState(settings.project ?? "")
  const [password, setPassword] = useState("")
  const [open, setOpen] = useState(!settings.has_password)
  const [url, setUrl] = useState(settings.takeover?.url ?? "")
  const [until, setUntil] = useState(
    toLocalInput(settings.takeover?.until ?? null)
  )
  const hasPassword = !!password || !open
  const destination = normalizeDestination(url)
  const patch: BioSettingsPatch = {
    visibility,
    project: project.trim() || null,
    takeover: destination
      ? {
          url: destination,
          until: until ? new Date(until).toISOString() : null,
        }
      : null,
    ...(password
      ? { password }
      : open && settings.has_password && { password: null }),
  }
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          client.setQueryData(
            settingsKey(slug),
            BioPageSettings.parse(
              await request(`bio/settings${on(slug)}`, "PATCH", patch)
            )
          )
          await client.invalidateQueries({ queryKey: ["bio-pages"] })
          void client.invalidateQueries({ queryKey: ["bio-folders"] })
          void client.invalidateQueries({ queryKey: ["projects"] })
          close()
        }, "Page settings saved")
      }}
    >
      <Choice
        label="Search engines"
        value={visibility}
        options={[
          { value: "public", label: "Can list it" },
          { value: "unlisted", label: "Only with the link" },
        ]}
        onChange={setVisibility}
      />
      <Field label="Project">
        {(id) => (
          <ProjectSelect id={id} value={project} onChange={setProject} />
        )}
      </Field>
      <More title="Password" summary={hasPassword ? "Set" : "None"}>
        <Field
          label={hasPassword ? "New password" : "Password"}
          hint={`At least ${MIN_PASSWORD_LENGTH} characters. Visitors type it again after closing the browser.`}
        >
          {(id) => (
            <Input
              id={id}
              type="password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!hasPassword}
          onClick={() => {
            setPassword("")
            setOpen(true)
          }}
        >
          Remove the password
        </Button>
      </More>
      <More
        title="Launch mode"
        summary={destination ? "Leads elsewhere" : "Off"}
      >
        <Field
          label="Send visitors to"
          hint="Who opens the page goes straight there. Leave it empty to show the page."
        >
          {(id) => (
            <Input
              id={id}
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="https://…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          )}
        </Field>
        <fieldset disabled={!destination}>
          <Field
            label="Until (optional)"
            hint="Then the page comes back by itself."
          >
            {(id) => (
              <DateTimePicker id={id} value={until} onChange={setUntil} />
            )}
          </Field>
        </fieldset>
      </More>
      <Button type="submit" className="w-full" disabled={busy}>
        {busy && <Loader2 className="animate-spin" />} Save settings
      </Button>
    </form>
  )
}

/** Keeps what is in the editor apart from what visitors see. */
export function KeepForm({
  slug,
  doc,
  saved,
  close,
  done,
}: {
  slug: string | null
  doc: Doc
  saved: Doc
  close: () => void
  /** The editor goes back to what is saved. */
  done: () => void
}) {
  const client = useQueryClient()
  const { data } = useSettings(slug, true)
  const [busy, run] = useAction()
  const [at, setAt] = useState("")
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        void run(
          async () => {
            const settings = BioPageSettings.parse(
              await request(`bio/draft${on(slug)}`, "PUT", {
                ...toDocument(doc, saved),
                publish_at: at ? new Date(at).toISOString() : null,
              })
            )
            client.setQueryData(settingsKey(slug), settings)
            void client.invalidateQueries({ queryKey: ["bio-pages"] })
            done()
            close()
          },
          at ? "Scheduled" : "Draft kept"
        )
      }}
    >
      <DialogHeader>
        <DialogTitle>Keep for later</DialogTitle>
        <DialogDescription>
          Your changes are kept apart: visitors go on seeing the page as it is.
          You get a link to show them to someone first.
        </DialogDescription>
      </DialogHeader>
      <Field
        label="Put them online on (optional)"
        hint="Without a date, they wait until you publish them."
      >
        {(id) => <DateTimePicker id={id} value={at} onChange={setAt} />}
      </Field>
      {data?.has_draft && (
        <p className="rounded-md bg-amber-500/15 px-3 py-2 text-sm text-amber-200">
          This replaces the draft that is already waiting.
        </p>
      )}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy && <Loader2 className="animate-spin" />}
        {at ? "Schedule" : "Keep as a draft"}
      </Button>
    </form>
  )
}

/** A draft that waits, with what can be done about it. */
export function WaitingDraft({
  slug,
  settings,
  canWrite,
  load,
}: {
  slug: string | null
  settings: BioPageSettings
  canWrite: boolean
  /** Puts it in the editor. */
  load: (document: StoredBioDocument) => void
}) {
  const client = useQueryClient()
  const [busy, run] = useAction()
  const { draft_token: token, publish_at } = settings
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
      <p className="min-w-40 flex-1">
        {publish_at
          ? `New version online on ${when.format(publish_at)}.`
          : "A draft is waiting."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            run(async () =>
              load(
                StoredBioDocument.parse(await request(`bio/draft${on(slug)}`))
              )
            )
          }
        >
          Open
        </Button>
        {token && (
          <>
            <Button size="sm" variant="outline" asChild>
              <a href={draftUrl(slug, token)} target="_blank" rel="noopener">
                <ExternalLink /> Preview
              </a>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => copyToClipboard(draftUrl(slug, token))}
            >
              <Copy /> Copy preview link
            </Button>
          </>
        )}
        {canWrite && (
          <ConfirmButton
            title="Discard this draft?"
            detail="The page that visitors see stays as it is."
            action="Discard draft"
            disabled={busy}
            onConfirm={() =>
              run(async () => {
                await request(`bio/draft${on(slug)}`, "DELETE")
                await client.invalidateQueries({ queryKey: settingsKey(slug) })
                void client.invalidateQueries({ queryKey: ["bio-pages"] })
              }, "Draft discarded")
            }
          >
            <Button size="sm" variant="ghost" disabled={busy}>
              Discard
            </Button>
          </ConfirmButton>
        )}
      </div>
    </div>
  )
}

/** Earlier versions; opening one is a change that can be undone. */
export function Versions({
  slug,
  load,
  close,
}: {
  slug: string | null
  load: (document: StoredBioDocument) => void
  close: () => void
}) {
  const [busy, run] = useAction()
  const { data, error } = useQuery({
    queryKey: ["bio-versions", slug],
    queryFn: async () =>
      bioContract.listVersions.responses[200].parse(
        await request(`bio/versions${on(slug)}`)
      ),
    staleTime: 0,
  })
  const open = (version: BioVersion) =>
    run(async () => {
      load(StoredBioDocument.parse(await request(`bio/versions/${version.id}`)))
      close()
      toast.success("Earlier version opened", {
        description: "Save to bring it back, or undo.",
      })
    })
  return (
    <>
      <DialogHeader>
        <DialogTitle>Earlier versions</DialogTitle>
        <DialogDescription>
          Each time you save, the page as it was is kept here.
        </DialogDescription>
      </DialogHeader>
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      {!data && !error && <Loader2 className="mx-auto my-8 animate-spin" />}
      {data?.length === 0 && (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No earlier versions yet.
        </p>
      )}
      <ul className="-mr-2 max-h-[60dvh] divide-y overflow-y-auto pr-2">
        {data?.map((version) => (
          <li key={version.id} className="flex items-center gap-3 py-2 text-sm">
            <History className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p>Until {when.format(version.saved_at)}</p>
              <p className="truncate text-xs text-muted-foreground">
                {version.blocks} {version.blocks === 1 ? "block" : "blocks"}
                {version.actor && `, replaced by ${version.actor}`}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => open(version)}
            >
              Open
            </Button>
          </li>
        ))}
      </ul>
    </>
  )
}
