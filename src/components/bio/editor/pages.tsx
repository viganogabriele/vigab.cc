import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2, Upload } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useDomain } from "@/components/domain-provider"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { bioContract, type StoredBioDocument } from "@/lib/bio-contract"
import { bioSlugSchema } from "@/lib/validations"
import { request } from "./api"
import { Choice, Field } from "./fields"
import type { Doc } from "./model"
import { KeepForm, SettingsForm, Versions } from "./page-dialogs"
import {
  fromTemplate,
  readDocument,
  TEMPLATES,
  type TemplateName,
} from "./templates"

const MAIN = "/"
const pagesKey = ["bio-pages"]
type FormStep = "create" | "rename" | "delete"
export type PageStep = FormStep | "settings" | "versions" | "keep"

/** Picks which page to edit. The toolbar menu adds, renames and deletes. */
export function Pages({
  slug,
  dirty,
  step,
  setStep,
  go,
  doc,
  saved,
  load,
  reset,
}: {
  slug: string | null
  /** Leaving now would lose changes. */
  dirty: boolean
  step: PageStep | null
  setStep: (step: PageStep | null) => void
  go: (slug: string | null) => void
  doc: Doc
  saved: Doc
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
  const others = pages?.filter((page) => page.slug !== null) ?? []

  return (
    <div
      className="min-w-0 max-sm:flex-1"
      title={dirty ? "Save or undo your changes first" : undefined}
    >
      <Select
        disabled={dirty}
        value={slug ?? MAIN}
        onValueChange={(value) => go(value === MAIN ? null : value)}
      >
        <SelectTrigger aria-label="Page to edit" className="w-44 max-sm:w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={MAIN}>Main page</SelectItem>
          {others.map((page) => (
            <SelectItem key={page.id} value={page.slug ?? ""}>
              /{page.slug}
              <span className="ml-2 text-xs text-muted-foreground">
                {!page.is_published
                  ? "Draft"
                  : page.has_password
                    ? "Password"
                    : `${page.views} views`}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Dialog open={step !== null} onOpenChange={close}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
          {step === "settings" && <SettingsForm slug={slug} close={close} />}
          {step === "versions" && (
            <Versions slug={slug} load={load} close={close} />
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
  doc,
  done,
}: {
  step: FormStep
  slug: string | null
  doc: Doc
  done: (slug: string | null) => void
}) {
  const client = useQueryClient()
  const domain = useDomain()
  const [typed, setTyped] = useState(step === "rename" ? (slug ?? "") : "")
  const [start, setStart] = useState<Start>("look")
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
          ...(start === "copy"
            ? { from: slug }
            : start === "file"
              ? file && { document: await readDocument(file) }
              : start !== "look" && {
                  document: fromTemplate(start, doc.page),
                }),
        })
      else if (step === "rename") await request(path, "PATCH", { slug: typed })
      else await request(path, "DELETE")
    },
    onSuccess: async () => {
      // Deleting a page can remove links from the "In Bio" filter.
      if (step === "delete")
        void client.invalidateQueries({ queryKey: ["urls"] })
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
          <Choice<Start>
            label="Start from"
            columns={4}
            value={start}
            options={starts}
            onChange={setStart}
          />
          <p className="min-h-8 text-xs text-muted-foreground">
            {start === "look"
              ? "Your profile and the look of the main page, without blocks."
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
