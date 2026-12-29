"use client"

import { ArrowUpToLine, Plus, TriangleAlert, X } from "lucide-react"
import { useId, useState } from "react"
import { useDebounce } from "use-debounce"
import { useDuplicates } from "@/hooks/platform"
import { splitCode } from "@/lib/codes"
import {
  accessChanges,
  accessDraft,
  accessProblem,
  targetProblem,
  variantsProblem,
} from "@/lib/link-access-draft"
import { readUtm, UTM_FIELDS } from "@/lib/redirect-url"
import type { UrlRecord } from "@/lib/schemas"
import {
  displayCode,
  displayUrl,
  makeAliasUrl,
  makeShortUrl,
} from "@/lib/utils"
import {
  destinationSchema,
  type LinkSettingsInput,
  newShortCodeValidator,
  tagSchema,
} from "@/lib/validations"
import { useDomain, useExtraDomains } from "./domain-provider"
import { IconButton } from "./icon-button"
import { LinkAccessFields, useAccessSummary } from "./link-access-fields"
import {
  backupSummary,
  LinkBackupFields,
  LinkNotesFields,
  LinkNoticeFields,
  noticeMode,
} from "./link-page-fields"
import { LinkTargetFields, LinkVariantFields } from "./link-rules-fields"
import { LinkPreviewFields } from "./link-sharing-fields"
import { TagChip } from "./tag-chip"
import { Button } from "./ui/button"
import { DialogFooter } from "./ui/dialog"
import { Disclosure } from "./ui/disclosure"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select"
import { Switch } from "./ui/switch"
import { UtmFields } from "./utm-fields"

export type LinkFormValues = {
  url: string
  /** Empty when a new link should get a generated code. */
  shortCode: string
  aliases: string[]
  tags: string[]
  /** Only the settings that changed. */
  settings: LinkSettingsInput
}

type Field = "url" | "shortCode" | "alias" | "tag"

function FieldError({ id, error }: { id: string; error?: string }) {
  if (!error) return null
  return (
    <p id={id} role="alert" className="text-xs text-destructive">
      {error}
    </p>
  )
}

/**
 * Input for a short code after its domain. Where there are other domains, the
 * prefix chooses one: its codes are stored as "go.example.com:promo".
 */
function CodeInput({
  value,
  onValueChange,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "value" | "onChange"> & {
  value: string
  onValueChange: (code: string) => void
}) {
  const domain = useDomain()
  const domains = useExtraDomains()
  const { host, path } = splitCode(value)
  return (
    <div className="flex min-w-0 flex-1 items-center rounded-md border bg-input/30 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 has-aria-invalid:border-destructive">
      {domains.length ? (
        <Select
          value={host ?? domain}
          onValueChange={(next) =>
            onValueChange(next === domain ? path : `${next}:${path}`)
          }
        >
          <SelectTrigger
            aria-label="Domain"
            className="h-8.5 max-w-44 shrink-0 border-0 bg-transparent pr-1 pl-3 font-mono text-muted-foreground shadow-none focus-visible:ring-0 dark:bg-transparent"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[domain, ...domains].map((name) => (
              <SelectItem key={name} value={name}>
                {name}/
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <span className="shrink-0 pl-3 font-mono text-sm text-muted-foreground">
          {domain}/
        </span>
      )}
      <Input
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        {...props}
        value={path}
        onChange={(e) =>
          onValueChange(host ? `${host}:${e.target.value}` : e.target.value)
        }
        className="h-8.5 border-0 bg-transparent pl-0.5 font-mono shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
    </div>
  )
}

/** Links that already lead there, so nobody makes the same one twice. */
function Duplicates({ destination }: { destination: string }) {
  const domain = useDomain()
  const [url] = useDebounce(destination, 500)
  const valid = destinationSchema.safeParse(url).success
  const { data: links = [] } = useDuplicates(valid ? url : null)
  return (
    // Always there, so a match never pushes the form down.
    <p className="min-h-4 truncate text-xs text-muted-foreground">
      {links.length > 0 && url === destination && (
        <>
          Already shortened as{" "}
          {links.slice(0, 3).map((link, index) => (
            <span key={link.id}>
              {index > 0 && ", "}
              <a
                href={`${makeShortUrl(domain, link)}+`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-blue-400 hover:underline"
              >
                {displayCode(link.short_code)}
              </a>
            </span>
          ))}
        </>
      )}
    </p>
  )
}

function firstError(result: {
  success: boolean
  error?: { issues: { message: string }[] }
}) {
  return result.error?.issues[0].message
}

/** The fields shared by "create" and "edit"; pass `initial` when editing. */
export function LinkForm({
  initial,
  start,
  submitLabel,
  submittingLabel,
  onSubmit,
  onCancel,
}: {
  initial?: UrlRecord
  /** What a new link begins with, e.g. from a bookmarklet. */
  start?: { url?: string; shortCode?: string; tags?: string[] }
  submitLabel: string
  submittingLabel: string
  /** Resolves to an error message to show, or null once saved. */
  onSubmit: (values: LinkFormValues) => Promise<string | null>
  onCancel: () => void
}) {
  const domain = useDomain()
  const id = useId()
  const [url, setUrl] = useState(initial?.original_url ?? start?.url ?? "")
  const [shortCode, setShortCode] = useState(
    initial?.short_code ?? start?.shortCode ?? ""
  )
  const [aliases, setAliases] = useState(initial?.aliases ?? [])
  const [tags, setTags] = useState(initial?.tags ?? start?.tags ?? [])
  const [savedAccess] = useState(() => accessDraft(initial))
  const [access, setAccess] = useState(savedAccess)
  const [aliasDraft, setAliasDraft] = useState("")
  const [tagDraft, setTagDraft] = useState("")
  const [keepOldCode, setKeepOldCode] = useState(true)
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const accessSummary = useAccessSummary(access, initial)

  const changeAccess = (draft: typeof access) => {
    setAccess(draft)
    setFormError(null)
  }
  const setError = (field: Field, error?: string) =>
    setErrors((prev) => ({ ...prev, [field]: error }))
  const fieldProps = (field: Field) => ({
    id: `${id}-${field}`,
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": errors[field] ? `${id}-${field}-error` : undefined,
  })

  /** Shows a field that was refused, also inside a closed section. */
  const reveal = (field: Field) => {
    const input = document.getElementById(`${id}-${field}`)
    const section = input?.closest("details")
    if (section) section.open = true
    input?.focus()
  }

  const typed = url.trim()
  // "example.com/page" is a natural thing to paste; make it a real URL.
  const destination =
    typed && !/^[a-z][a-z\d+.-]*:/i.test(typed) ? `https://${typed}` : typed
  const code = shortCode.trim()
  // The original code was typed over, rather than swapped with an alias.
  const renamed =
    initial !== undefined &&
    code !== initial.short_code &&
    !aliases.includes(initial.short_code)
  const finalAliases =
    renamed && keepOldCode ? [...aliases, initial.short_code] : aliases
  const removed = initial
    ? [initial.short_code, ...initial.aliases].filter(
        (item) => item !== code && !finalAliases.includes(item)
      )
    : []

  /** Move what is still typed in the alias field to the list, if valid. */
  const commitAlias = () => {
    const alias = aliasDraft.trim()
    if (!alias) return { aliases: finalAliases }
    const existing = initial?.aliases.includes(alias)
    const error =
      alias === code
        ? "This is already the primary link"
        : finalAliases.includes(alias)
          ? "This alias is already in the list"
          : existing
            ? undefined
            : firstError(newShortCodeValidator.safeParse(alias))
    setError("alias", error)
    if (error) return { error }
    setAliases([...aliases, alias])
    setAliasDraft("")
    return { aliases: [...finalAliases, alias] }
  }

  const commitTag = () => {
    const tagName = tagDraft.trim()
    if (!tagName) return { tags }
    const error = tags.includes(tagName)
      ? "This tag is already in the list"
      : tagName.length > 50
        ? "Tags can be at most 50 characters"
        : firstError(tagSchema.safeParse({ tagName }))
    setError("tag", error)
    if (error) return { error }
    const next = [...tags, tagName]
    setTags(next)
    setTagDraft("")
    return { tags: next }
  }

  const makePrimary = (alias: string) => {
    if (!initial) return
    // Swap with the saved primary, or with the alias that replaced it.
    const demoted = aliases.includes(initial.short_code)
      ? code
      : initial.short_code
    const keepDemoted =
      demoted &&
      demoted !== alias &&
      !aliases.includes(demoted) &&
      ([initial.short_code, ...initial.aliases].includes(demoted) ||
        newShortCodeValidator.safeParse(demoted).success)
    setAliases(
      keepDemoted
        ? aliases.map((item) => (item === alias ? demoted : item))
        : aliases.filter((item) => item !== alias)
    )
    setShortCode(alias)
    setError("shortCode")
    setFormError(null)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submitting) return
    setFormError(null)

    const urlError = destination
      ? firstError(destinationSchema.safeParse(destination))
      : "Enter the address this link should open"
    const codeError =
      code === ""
        ? initial && "The primary link needs a code"
        : aliases.includes(code)
          ? "This is one of the aliases below: use “Make primary” instead"
          : initial && [initial.short_code, ...initial.aliases].includes(code)
            ? undefined
            : firstError(newShortCodeValidator.safeParse(code))
    setError("url", urlError)
    setError("shortCode", codeError)
    const alias = commitAlias()
    const tag = commitTag()
    if (urlError) return reveal("url")
    if (codeError) return reveal("shortCode")
    if (!alias.aliases) return reveal("alias")
    if (!tag.tags) return reveal("tag")
    const accessError = accessProblem(access)
    if (accessError) return setFormError(accessError)

    setSubmitting(true)
    try {
      setFormError(
        await onSubmit({
          url: destination,
          shortCode: code,
          aliases: alias.aliases,
          tags: tag.tags,
          settings: accessChanges(access, savedAccess),
        })
      )
    } catch {
      setFormError("Something went wrong. Check your connection and retry.")
    } finally {
      setSubmitting(false)
    }
  }

  const addOnEnter = (add: () => void) => (event: React.KeyboardEvent) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return
    event.preventDefault()
    add()
  }

  const utm = readUtm(destination)
  const campaign =
    utm &&
    UTM_FIELDS.map((field) => utm[field])
      .filter(Boolean)
      .join(", ")

  const more = (
    <>
      <Disclosure
        title="Aliases"
        summary={finalAliases.map(displayCode).join(", ") || "None"}
        className="flex flex-col gap-1.5"
      >
        <p className="text-xs text-muted-foreground">
          Extra short links that open the same destination.
        </p>
        {aliases.length > 0 && (
          <ul className="max-h-44 divide-y overflow-y-auto rounded-md border">
            {aliases.map((alias) => (
              <li
                key={alias}
                className="flex min-w-0 items-center gap-1 py-1 pr-1 pl-3"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-sm">
                  {displayUrl(makeAliasUrl(domain, alias))}
                </span>
                {initial && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => makePrimary(alias)}
                    aria-label={`Make ${displayCode(alias)} the primary link`}
                    className="text-xs text-muted-foreground"
                  >
                    <ArrowUpToLine />
                    Make primary
                  </Button>
                )}
                <IconButton
                  label={`Remove ${displayCode(alias)}`}
                  onClick={() => {
                    setAliases(aliases.filter((item) => item !== alias))
                    setFormError(null)
                  }}
                >
                  <X />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <CodeInput
            {...fieldProps("alias")}
            value={aliasDraft}
            onValueChange={(code) => {
              setAliasDraft(code)
              setError("alias")
            }}
            onKeyDown={addOnEnter(commitAlias)}
            aria-label="New alias"
            placeholder="another-name"
          />
          <Button type="button" variant="outline" onClick={commitAlias}>
            <Plus />
            Add
          </Button>
        </div>
        <FieldError id={`${id}-alias-error`} error={errors.alias} />
      </Disclosure>
      <Disclosure title="Campaign (UTM)" summary={campaign || "None"}>
        <UtmFields
          url={destination}
          onChange={(value) => {
            setUrl(value)
            setError("url")
          }}
        />
      </Disclosure>
      <Disclosure
        title="Rules"
        summary={
          access.targets.length === 0
            ? "Same for everyone"
            : access.targets.length === 1
              ? "1 rule"
              : `${access.targets.length} rules`
        }
      >
        <LinkTargetFields
          draft={access}
          destination={destination}
          onChange={changeAccess}
        />
      </Disclosure>
      <Disclosure
        title="Split test"
        summary={
          access.variants.length
            ? access.variants.map(({ name }) => name).join(" / ")
            : "One destination"
        }
      >
        <LinkVariantFields
          draft={access}
          destination={destination}
          onChange={changeAccess}
        />
      </Disclosure>
      <Disclosure
        title="Page before the redirect"
        summary={
          { none: "None", confirm: "Shown", look: "Only the password page" }[
            noticeMode(access.notice)
          ]
        }
      >
        <LinkNoticeFields
          draft={access}
          destination={destination}
          onChange={changeAccess}
        />
      </Disclosure>
      <Disclosure
        title="Social preview"
        summary={
          access.ogTitle ||
          (access.ogDescription || access.ogImage
            ? "Custom"
            : "From the destination")
        }
      >
        <LinkPreviewFields draft={access} onChange={changeAccess} />
      </Disclosure>
      <Disclosure title="Backup and results" summary={backupSummary(access)}>
        <LinkBackupFields
          draft={access}
          destination={destination}
          onChange={changeAccess}
        />
      </Disclosure>
    </>
  )

  return (
    <form
      onSubmit={handleSubmit}
      onChange={() => setFormError(null)}
      noValidate
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-url`}>Destination</Label>
        <Input
          {...fieldProps("url")}
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          value={url}
          onChange={(e) => {
            setUrl(e.target.value)
            setError("url")
          }}
          placeholder="https://example.com/page"
        />
        <FieldError id={`${id}-url-error`} error={errors.url} />
        {!initial && !errors.url && <Duplicates destination={destination} />}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-shortCode`}>
          {initial ? "Primary link" : "Short link"}
        </Label>
        <div className="flex">
          <CodeInput
            {...fieldProps("shortCode")}
            value={shortCode}
            onValueChange={(code) => {
              setShortCode(code)
              setError("shortCode")
            }}
            placeholder={initial ? undefined : "random, or a name"}
          />
        </div>
        <FieldError id={`${id}-shortCode-error`} error={errors.shortCode} />
        {renamed && (
          <div className="flex items-center gap-2 text-sm">
            <Switch
              id={`${id}-keep`}
              checked={keepOldCode}
              onCheckedChange={setKeepOldCode}
            />
            <Label htmlFor={`${id}-keep`} className="font-normal">
              <span>
                Keep{" "}
                <span className="font-mono">
                  {displayCode(initial.short_code)}
                </span>{" "}
                working as an alias
              </span>
            </Label>
          </div>
        )}
      </div>

      <div className="border-y py-1">
        <Disclosure title="Availability" summary={accessSummary}>
          <LinkAccessFields
            draft={access}
            link={initial}
            onChange={changeAccess}
          />
        </Disclosure>
        <Disclosure
          title="Tags"
          summary={tags.join(", ") || "None"}
          className="flex flex-col gap-1.5"
        >
          <p className="text-xs text-muted-foreground">
            Labels to organise and filter this list. Visitors never see them.
          </p>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <TagChip
                  key={tag}
                  tag={tag}
                  onRemove={() => setTags(tags.filter((item) => item !== tag))}
                />
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Input
              {...fieldProps("tag")}
              value={tagDraft}
              onChange={(e) => {
                setTagDraft(e.target.value)
                setError("tag")
              }}
              onKeyDown={addOnEnter(commitTag)}
              aria-label="New tag"
              placeholder="work"
            />
            <Button type="button" variant="outline" onClick={commitTag}>
              <Plus />
              Add
            </Button>
          </div>
          <FieldError id={`${id}-tag-error`} error={errors.tag} />
        </Disclosure>
        <Disclosure
          title="Project and notes"
          summary={
            [access.project.trim(), access.notes.trim() && "Notes"]
              .filter(Boolean)
              .join(", ") || "None"
          }
        >
          <LinkNotesFields draft={access} onChange={changeAccess} />
        </Disclosure>
        {/* A saved link shows all it has; a new one starts with little. */}
        {initial ? (
          more
        ) : (
          <Disclosure
            title="More options"
            summary="Aliases, campaign, rules, split, preview"
            className="ml-2 border-l pt-0 pl-4"
          >
            {more}
          </Disclosure>
        )}
      </div>

      {removed.length > 0 && (
        <p className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />
          <span className="min-w-0 break-words">
            Will stop working when you save:{" "}
            <span className="font-mono">
              {removed.map(displayCode).join(", ")}
            </span>
          </span>
        </p>
      )}
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={
            submitting ||
            access.targets.some(targetProblem) ||
            !!variantsProblem(access.variants)
          }
        >
          {submitting ? submittingLabel : submitLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}
