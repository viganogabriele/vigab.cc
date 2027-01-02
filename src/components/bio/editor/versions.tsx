import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import { useId, useMemo, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  type BioVersion,
  bioContract,
  StoredBioDocument,
} from "@/lib/bio-contract"
import { cn } from "@/lib/utils"
import type { BioScreen } from "../bio-presentation"
import { request } from "./api"
import type { BioLinks } from "./links"
import { type Doc, fromDocument } from "./model"
import { when } from "./page-dialogs"
import { Preview } from "./preview"
import { on } from "./query"

/**
 * Earlier versions, each drawn as it was. Looking at them changes nothing;
 * opening one in the editor is a change that can be undone.
 */
export function Versions({
  slug,
  doc,
  saved,
  links,
  shownPage,
  load,
  close,
}: {
  slug: string | null
  /** What is in the editor, to compare with. */
  doc: Doc
  saved: Doc
  links: BioLinks
  /** With the photo of the main page, if it follows that one. */
  shownPage: (page: Doc["page"]) => Doc["page"]
  load: (document: StoredBioDocument) => void
  close: () => void
}) {
  const [chosen, setChosen] = useState<number | "now" | null>(null)
  // Kept from one version to the next, so the same view can be compared.
  const [device, setDevice] = useState<BioScreen>("phone")
  const { data: versions, error } = useQuery({
    queryKey: ["bio-versions", slug],
    queryFn: async () =>
      bioContract.listVersions.responses[200].parse(
        await request(`bio/versions${on(slug)}`)
      ),
    staleTime: 0,
  })
  const current = chosen ?? versions?.[0]?.id ?? "now"
  const version = useQuery({
    queryKey: ["bio-version", current],
    queryFn: async () =>
      StoredBioDocument.parse(await request(`bio/versions/${current}`)),
    enabled: current !== "now",
    // A version never changes.
    staleTime: Number.POSITIVE_INFINITY,
    placeholderData: keepPreviousData,
  })
  const document = current === "now" ? undefined : version.data
  const earlier = useMemo(
    () => document && fromDocument(document, saved),
    [document, saved]
  )
  const shown = current === "now" ? doc : earlier
  const waiting = current !== "now" && version.isPlaceholderData
  const problem = error ?? (current === "now" ? null : version.error)

  return (
    <>
      <DialogHeader>
        <DialogTitle>Earlier versions</DialogTitle>
        <DialogDescription>
          Each time you save, the page as it was is kept here. Looking at one
          changes nothing.
        </DialogDescription>
      </DialogHeader>
      {versions?.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No earlier versions yet.
        </p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row lg:gap-6">
          {versions && (
            <VersionList
              versions={versions}
              value={current}
              onChange={setChosen}
            />
          )}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
            {problem && (
              <p role="alert" className="text-sm text-destructive">
                {problem.message}
              </p>
            )}
            <div
              aria-busy={waiting}
              className={cn(
                "min-h-0 flex-1 transition-opacity",
                waiting && "opacity-50"
              )}
            >
              {versions && shown ? (
                <Preview
                  slug={slug}
                  doc={{ ...shown, page: shownPage(shown.page) }}
                  links={links}
                  selected={null}
                  device={device}
                  setDevice={setDevice}
                />
              ) : (
                !problem && <Loader2 className="mx-auto my-8 animate-spin" />
              )}
            </div>
            <Button
              className="self-end max-sm:w-full"
              disabled={!document || waiting || version.isError}
              onClick={() => {
                if (!document) return
                load(document)
                close()
                toast.success("Earlier version opened", {
                  description: "Save to bring it back, or undo.",
                })
              }}
            >
              Open in the editor
            </Button>
          </div>
        </div>
      )}
    </>
  )
}

/** Beside the preview, or a strip above it on small screens. */
function VersionList({
  versions,
  value,
  onChange,
}: {
  versions: BioVersion[]
  value: number | "now"
  onChange: (value: number | "now") => void
}) {
  const name = useId()
  const rows = [
    { id: "now" as const, title: "Now", detail: "What is in the editor" },
    ...versions.map(({ id, saved_at, blocks, actor }) => ({
      id,
      title: `Until ${when.format(saved_at)}`,
      detail: `${blocks} ${blocks === 1 ? "block" : "blocks"}${
        actor ? `, replaced by ${actor}` : ""
      }`,
    })),
  ]
  return (
    <fieldset className="flex min-w-0 shrink-0 gap-1 max-lg:overflow-x-auto max-lg:pb-2 lg:w-64 lg:flex-col lg:overflow-y-auto lg:pr-2">
      <legend className="sr-only">Version to look at</legend>
      {rows.map(({ id, title, detail }) => (
        // Radio buttons, so the arrow keys go from one version to the next.
        <label
          key={id}
          className="relative block w-52 shrink-0 cursor-pointer rounded-md border border-transparent px-3 py-2 text-sm hover:bg-accent/50 has-checked:border-border has-checked:bg-accent has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50 has-focus-visible:ring-inset lg:w-full"
        >
          <input
            type="radio"
            className="sr-only"
            name={name}
            checked={value === id}
            onChange={() => onChange(id)}
          />
          <span className="block truncate">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {detail}
          </span>
        </label>
      ))}
    </fieldset>
  )
}
