import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2, Upload } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { bioFontVariables } from "@/app/bio-fonts"
import { useDomain } from "@/components/domain-provider"
import { ProjectSelect } from "@/components/project-select"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { bioContract, type StoredBioDocument } from "@/lib/bio-contract"
import { cn } from "@/lib/utils"
import { bioSlugSchema } from "@/lib/validations"
import { request } from "./api"
import { Choice, Field } from "./fields"
import type { BioLinks } from "./links"
import type { Doc } from "./model"
import { KeepForm, SettingsForm } from "./page-dialogs"
import { PagePicker } from "./page-picker"
import {
  fromTemplate,
  readDocument,
  TEMPLATES,
  type TemplateName,
} from "./templates"
import { foldersKey, pagesKey } from "./use-page-order"
import { Versions } from "./versions"

type FormStep = "create" | "rename" | "delete"
export type PageStep = FormStep | "settings" | "versions" | "keep"

/** Picks which page to edit. The toolbar menu adds, renames and deletes. */
export function Pages({
  slug,
  dirty,
  writeBio,
  writeUrls,
  step,
  setStep,
  go,
  doc,
  saved,
  links,
  shownPage,
  load,
  reset,
}: {
  slug: string | null
  /** Leaving now would lose changes. */
  dirty: boolean
  writeBio: boolean
  writeUrls: boolean
  step: PageStep | null
  setStep: (step: PageStep | null) => void
  go: (slug: string | null) => void
  doc: Doc
  saved: Doc
  links: BioLinks
  shownPage: (page: Doc["page"]) => Doc["page"]
  /** Puts a document in the editor, as a change that can be undone. */
  load: (document: StoredBioDocument) => void
  /** Back to what is saved. */
  reset: () => void
}) {
  const close = () => setStep(null)
  const { data: pages } = useQuery({
    queryKey: pagesKey,
    queryFn: async () =>
      bioContract.listPages.responses[200].parse(await request("bio/pages")),
  })
  const { data: folders } = useQuery({
    queryKey: foldersKey,
    queryFn: async () =>
      bioContract.listFolders.responses[200].parse(
        await request("bio/folders")
      ),
  })

  return (
    <div
      className="min-w-0 max-sm:flex-1"
      title={dirty ? "Save or discard your changes first" : undefined}
    >
      <PagePicker
        slug={slug}
        pages={pages ?? []}
        disabled={dirty}
        folders={folders ?? []}
        // A place can be chosen only among folders that are all there.
        canMove={writeBio && !!pages && !!folders}
        canRename={writeBio && writeUrls}
        go={go}
      />
      <Dialog open={step !== null} onOpenChange={close}>
        <DialogContent
          onOpenAutoFocus={(event) => {
            // The version that is shown, not the first of the list.
            const shown =
              step === "versions" &&
              (event.currentTarget as HTMLElement).querySelector<HTMLElement>(
                "input:checked"
              )
            if (!shown) return
            event.preventDefault()
            shown.focus()
          }}
          className={cn(
            "max-h-[90dvh] overflow-y-auto sm:max-w-md",
            // Outside the editor, so it needs the fonts of the page again.
            step === "versions" &&
              `flex h-[90dvh] flex-col sm:max-w-6xl ${bioFontVariables}`
          )}
        >
          {step === "settings" && <SettingsForm slug={slug} close={close} />}
          {step === "versions" && (
            <Versions
              slug={slug}
              doc={doc}
              saved={saved}
              links={links}
              shownPage={shownPage}
              load={load}
              close={close}
            />
          )}
          {step === "keep" && (
            <KeepForm
              slug={slug}
              doc={doc}
              saved={saved}
              close={close}
              done={reset}
            />
          )}
          {(step === "create" || step === "rename" || step === "delete") && (
            <PageForm
              step={step}
              slug={slug}
              folder={pages?.find((page) => page.slug === slug)?.project ?? ""}
              doc={doc}
              done={(next) => {
                setStep(null)
                go(next)
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

const texts = {
  create: [
    "New page",
    "It starts as a draft that only you see.",
    "Create page",
  ],
  rename: ["Change address", "The old address stops working.", "Change"],
  delete: [
    "Delete this page?",
    "Its blocks are deleted too. This cannot be undone.",
    "Delete page",
  ],
} as const

const starts = [
  { value: "look", label: "Empty" },
  { value: "copy", label: "Copy this page" },
  ...(Object.keys(TEMPLATES) as TemplateName[]).map((value) => ({
    value,
    label: TEMPLATES[value].label,
  })),
  { value: "file", label: "From a file" },
] as const
type Start = "look" | "copy" | "file" | TemplateName

function PageForm({
  step,
  slug,
  folder,
  doc,
  done,
}: {
  step: FormStep
  slug: string | null
  /** Project of the open page, where a new one starts too. */
  folder: string
  doc: Doc
  done: (slug: string | null) => void
}) {
  const client = useQueryClient()
  const domain = useDomain()
  const [typed, setTyped] = useState(step === "rename" ? (slug ?? "") : "")
  const [start, setStart] = useState<Start>("look")
  const [project, setProject] = useState(folder)
  const [file, setFile] = useState<File>()
  const checked = bioSlugSchema.safeParse(typed)
  const ready =
    step === "delete" ||
    (checked.success && (step !== "create" || start !== "file" || !!file))
  const [title, description, action] = texts[step]
  const path = `bio/pages/${encodeURIComponent(slug ?? "")}`

  const submit = useMutation({
    mutationFn: async () => {
      if (step === "create")
        await request("bio/pages", "POST", {
          slug: typed,
          project: project.trim() || null,
          ...(start === "copy"
            ? { from: slug }
            : start === "file"
              ? file && { document: await readDocument(file) }
              : start !== "look" && {
                  document: fromTemplate(
                    start,
                    // As the server does: linked, where a copy would stay
                    // behind when the photo of the main page changes.
                    slug
                      ? doc.page
                      : {
                          ...doc.page,
                          main_photo: true,
                          avatar_url: null,
                          avatar_cutout_url: null,
                          avatar_alt: "",
                        }
                  ),
                }),
        })
      else if (step === "rename") await request(path, "PATCH", { slug: typed })
      else await request(path, "DELETE")
    },
    onSuccess: async () => {
      // Deleting, renaming or copying a page changes which links appear in the "In Bio" filter.
      if (step === "delete" || step === "rename" || start === "copy")
        void client.invalidateQueries({ queryKey: ["urls"] })
      void client.invalidateQueries({ queryKey: ["projects"] })
      void client.invalidateQueries({ queryKey: foldersKey })
      await client.invalidateQueries({ queryKey: pagesKey })
      done(step === "delete" ? null : typed)
    },
    onError: (error) => toast.error(error.message),
  })

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) submit.mutate()
      }}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {step !== "delete" && (
        <Field
          label="Address"
          hint={
            typed && !checked.success
              ? checked.error.issues[0].message
              : `${domain}/${typed || "cv"} opens the page.`
          }
        >
          {(id) => (
            <Input
              id={id}
              autoFocus
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              maxLength={25}
              placeholder="cv"
              value={typed}
              onChange={(e) => setTyped(e.target.value.trim())}
            />
          )}
        </Field>
      )}
      {step === "create" && (
        <>
          <Field label="Project">
            {(id) => (
              <ProjectSelect id={id} value={project} onChange={setProject} />
            )}
          </Field>
          <Choice<Start>
            label="Start from"
            columns={4}
            value={start}
            options={starts}
            onChange={setStart}
          />
          <p className="min-h-8 text-xs text-muted-foreground">
            {start === "look"
              ? "Your profile and the look of the main page, without blocks. Its photo follows the one there."
              : start === "copy"
                ? "The same blocks and look, to change as you like."
                : start === "file"
                  ? "A page exported from here, also from another site."
                  : TEMPLATES[start].hint}
          </p>
          {start === "file" && (
            <Button
              asChild
              variant="outline"
              className="w-full focus-within:ring-[3px] focus-within:ring-ring/50"
            >
              <label>
                <Upload />
                <span className="truncate">
                  {file?.name ?? "Choose a file"}
                </span>
                <input
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  onChange={(e) => setFile(e.target.files?.[0])}
                />
              </label>
            </Button>
          )}
        </>
      )}
      <Button
        type="submit"
        className="w-full"
        variant={step === "delete" ? "destructive" : "default"}
        disabled={submit.isPending || !ready}
      >
        {submit.isPending && <Loader2 className="animate-spin" />}
        {action}
      </Button>
    </form>
  )
}
