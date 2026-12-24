import {
  ArrowDown,
  ArrowUp,
  Copy,
  ImagePlus,
  Loader2,
  Plus,
  X,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useSiteUrl } from "@/components/domain-provider"
import { IconButton } from "@/components/icon-button"
import { Button } from "@/components/ui/button"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { BioPagePutInput } from "@/lib/bio-contract"
import { bioPath } from "@/lib/bio-seo"
import { copyToClipboard } from "@/lib/clipboard"
import { toLocalInput } from "@/lib/link-access-draft"
import { displayUrl } from "@/lib/utils"
import {
  BIO_BENTO_SIZES,
  BIO_MAX_ITEMS,
  type BioBlockExtra,
  type BioItem,
  bioContextSchema,
} from "@/lib/validations"
import { uploadImage } from "./api"
import { languageLabel } from "./extras"
import { Choice, Field, ImageField, More, SwitchField } from "./fields"
import {
  type Block,
  emptyItem,
  hasPictures,
  readMessage,
  writeMessage,
} from "./model"

type Props = {
  block: Block
  /** Changes only the given options. */
  set: (change: BioBlockExtra, tag?: string) => void
}

const words = {
  faq: { title: "Question", text: "Answer", add: "Add a question" },
  list: { title: "Name", text: "Details", add: "Add a row" },
  gallery: { title: "Caption", text: "Description", add: "Add pictures" },
  carousel: { title: "Caption", text: "Description", add: "Add pictures" },
  compare: {
    title: "Word on the picture",
    text: "Description",
    add: "Add both pictures",
  },
}

/** The questions, rows or pictures of a block. */
export function ItemsField({ block, set }: Props) {
  const [uploading, setUploading] = useState(false)
  const type = block.block_type as keyof typeof words
  const labels = words[type]
  const items = block.extra?.items ?? []
  const pictures = hasPictures(type)
  const room = (type === "compare" ? 2 : BIO_MAX_ITEMS) - items.length
  const change = (index: number, values: Partial<BioItem>, tag: string) =>
    set(
      { items: items.with(index, { ...items[index], ...values }) },
      `items.${index}.${tag}`
    )
  const move = (index: number, to: number) => {
    const next = items.toSpliced(index, 1)
    set({ items: next.toSpliced(to, 0, items[index]) })
  }
  const addPictures = async (files: File[]) => {
    setUploading(true)
    try {
      const added: BioItem[] = []
      for (const file of files.slice(0, room))
        added.push({ ...emptyItem, image_url: await uploadImage(file, 1200) })
      set({ items: [...items, ...added] })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed.")
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="space-y-3">
      <ol className="space-y-3">
        {items.map((item, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: the fields are controlled
            key={index}
            className="space-y-2 rounded-lg border bg-input/10 p-2"
          >
            {pictures && (
              <ImageField
                label={
                  type === "compare"
                    ? index
                      ? "After"
                      : "Before"
                    : `Picture ${index + 1}`
                }
                value={item.image_url}
                maxSize={1200}
                onChange={(image_url) => change(index, { image_url }, "image")}
              />
            )}
            <div className="flex gap-1">
              <Input
                aria-label={`${labels.title} ${index + 1}`}
                placeholder={labels.title}
                maxLength={140}
                value={item.title}
                onChange={(e) =>
                  change(index, { title: e.target.value }, "title")
                }
              />
              {type === "list" && (
                <Input
                  aria-label={`Price or time ${index + 1}`}
                  placeholder="€ 12"
                  className="w-24 shrink-0"
                  maxLength={40}
                  value={item.detail}
                  onChange={(e) =>
                    change(index, { detail: e.target.value }, "detail")
                  }
                />
              )}
              <IconButton
                label="Move up"
                className="w-7"
                disabled={!index}
                onClick={() => move(index, index - 1)}
              >
                <ArrowUp />
              </IconButton>
              <IconButton
                label="Move down"
                className="w-7"
                disabled={index === items.length - 1}
                onClick={() => move(index, index + 1)}
              >
                <ArrowDown />
              </IconButton>
              <IconButton
                label="Remove"
                className="w-7"
                onClick={() => set({ items: items.toSpliced(index, 1) })}
              >
                <X />
              </IconButton>
            </div>
            {type === "faq" ? (
              <Textarea
                aria-label={`${labels.text} ${index + 1}`}
                placeholder={labels.text}
                maxLength={1000}
                className="min-h-16"
                value={item.text}
                onChange={(e) =>
                  change(index, { text: e.target.value }, "text")
                }
              />
            ) : (
              <Input
                aria-label={`${labels.text} ${index + 1}`}
                placeholder={
                  pictures
                    ? "Description, for people who cannot see it"
                    : `${labels.text} (optional)`
                }
                maxLength={1000}
                value={item.text}
                onChange={(e) =>
                  change(index, { text: e.target.value }, "text")
                }
              />
            )}
            {type !== "compare" && (
              <Input
                aria-label={`Link ${index + 1}`}
                placeholder="Link (optional)"
                inputMode="url"
                autoCapitalize="none"
                spellCheck={false}
                value={item.url ?? ""}
                onChange={(e) =>
                  change(index, { url: e.target.value || null }, "url")
                }
              />
            )}
          </li>
        ))}
      </ol>
      {pictures ? (
        <Button
          asChild
          variant="outline"
          className="w-full focus-within:ring-[3px] focus-within:ring-ring/50"
        >
          <label>
            {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}
            {labels.add}
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              disabled={uploading || room <= 0}
              onChange={(e) => {
                void addPictures([...(e.target.files ?? [])])
                e.target.value = ""
              }}
            />
          </label>
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={room <= 0}
          onClick={() => set({ items: [...items, { ...emptyItem }] })}
        >
          <Plus /> {labels.add}
        </Button>
      )}
    </div>
  )
}

const local = (value: string | Date | null | undefined) =>
  toLocalInput(value ? new Date(value) : null)
const utc = (value: string) => (value ? new Date(value).toISOString() : null)

export function EventFields({
  block,
  set,
  setStart,
}: Props & {
  setStart: (event_at: string | null, extra: BioBlockExtra) => void
}) {
  return (
    <>
      <Field label="Starts">
        {(id) => (
          <DateTimePicker
            id={id}
            value={local(block.event_at)}
            onChange={(value) =>
              setStart(utc(value), {
                // Visitors read the hours of the place, not of a server.
                time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              })
            }
          />
        )}
      </Field>
      <Field label="Ends (optional)">
        {(id) => (
          <DateTimePicker
            id={id}
            value={local(block.extra?.ends_at)}
            onChange={(value) => set({ ends_at: utc(value) }, "ends_at")}
          />
        )}
      </Field>
      <Field
        label="Place (optional)"
        hint="Visitors get a map and “Add to calendar”."
      >
        {(id) => (
          <Input
            id={id}
            maxLength={140}
            placeholder="Aula Magna, Milano"
            value={block.extra?.location ?? ""}
            onChange={(e) => set({ location: e.target.value }, "location")}
          />
        )}
      </Field>
    </>
  )
}

/** What the visitor's message already says when the app opens. */
export function MessageField({
  href,
  onChange,
}: {
  href: string
  onChange: (href: string) => void
}) {
  const message = readMessage(href)
  if (message === null) return null
  return (
    <Field
      label={
        /^mailto:/i.test(href)
          ? "Subject already written (optional)"
          : "Message already written (optional)"
      }
    >
      {(id) => (
        <Input
          id={id}
          maxLength={400}
          placeholder="Hi! I found you on your page…"
          value={message}
          onChange={(e) => onChange(writeMessage(href, e.target.value))}
        />
      )}
    </Field>
  )
}

export function FeedCount({ block, set }: Props) {
  return (
    <Choice
      label="How many"
      value={String(block.extra?.count ?? 1)}
      options={["1", "2", "3", "4", "5", "6"].map((value) => ({
        value,
        label: value,
      }))}
      onChange={(value) =>
        set({ count: value === "1" ? undefined : Number(value) })
      }
    />
  )
}

const ANYONE = "any"
const sizeNames = {
  "1x1": "Small",
  "2x1": "Wide",
  "1x2": "Tall",
  "2x2": "Large",
  "4x1": "Banner",
} as const

/** Who sees a block, on which screens, and what the search finds it by. */
export function AudienceFields({
  block,
  page,
  slug,
  set,
}: Props & { page: BioPagePutInput; slug: string | null }) {
  const site = useSiteUrl()
  const { extra } = block
  const [typed, setTyped] = useState<string | null>(null)
  const isCard = block.block_type !== "social"
  return (
    <div>
      <More
        title="Only with a special link"
        summary={
          extra?.contexts?.length
            ? `?via=${extra.contexts[0]}`
            : extra?.lang
              ? languageLabel(extra.lang)
              : "Everyone"
        }
      >
        <Field
          label="Name of the link"
          hint={
            extra?.contexts?.length
              ? "The page hides this, unless it is opened with one of these links. Everything without a name is always there."
              : "Hides this from everyone, except who opens the page with a link you choose. Write cv, for example, and put the link you get in your CV."
          }
        >
          {(id) => (
            <Input
              id={id}
              autoCapitalize="none"
              spellCheck={false}
              placeholder="Everyone"
              value={typed ?? extra?.contexts?.join(", ") ?? ""}
              onChange={(e) => {
                setTyped(e.target.value)
                set(
                  {
                    contexts: [
                      ...new Set(
                        e.target.value
                          .toLowerCase()
                          .split(/[\s,]+/)
                          .filter(
                            (name) => bioContextSchema.safeParse(name).success
                          )
                      ),
                    ].slice(0, 10),
                  },
                  "contexts"
                )
              }}
              onBlur={() => setTyped(null)}
            />
          )}
        </Field>
        {extra?.contexts?.map((name) => {
          const address = `${site}${slug ? bioPath(slug) : "/"}?via=${name}`
          return (
            <Button
              key={name}
              type="button"
              variant="outline"
              className="w-full justify-between gap-2 font-normal"
              aria-label={`Copy ${address}`}
              onClick={() => copyToClipboard(address)}
            >
              <span className="truncate">{displayUrl(address)}</span>
              <Copy />
            </Button>
          )
        })}
        {page.translation && (
          <Choice
            label="Language"
            value={extra?.lang ?? ANYONE}
            options={[
              { value: ANYONE, label: "Both" },
              ...[page.lang, page.translation.lang].map((lang) => ({
                value: lang,
                label: languageLabel(lang),
              })),
            ]}
            onChange={(lang) =>
              set({ lang: lang === ANYONE ? undefined : lang })
            }
          />
        )}
      </More>
      {isCard && block.block_type !== "section" && (
        <Choice
          label="Place on phones"
          value={extra?.phone_order ?? ANYONE}
          options={[
            { value: ANYONE, label: "The same" },
            { value: "first", label: "First" },
            { value: "last", label: "Last" },
          ]}
          onChange={(order) =>
            set({ phone_order: order === ANYONE ? undefined : order })
          }
        />
      )}
      {isCard && page.style.search && block.block_type !== "section" && (
        <More title="Words for the search" summary={extra?.keywords || "None"}>
          <Field
            label="Other words that find it"
            hint="The title and the text already do."
          >
            {(id) => (
              <Input
                id={id}
                maxLength={200}
                value={extra?.keywords ?? ""}
                onChange={(e) => set({ keywords: e.target.value }, "keywords")}
              />
            )}
          </Field>
        </More>
      )}
    </div>
  )
}

/** Options of a single kind of block. */
export function KindSwitch({ block, set }: Props) {
  if (block.block_type === "section")
    return (
      <SwitchField
        label="Closed until pressed"
        hint="Visitors open the cards below by pressing the heading."
        checked={!!block.extra?.collapse}
        onChange={(collapse) => set({ collapse })}
      />
    )
  if (block.block_type === "link")
    return (
      <SwitchField
        label="Always in sight"
        hint="A button at the bottom of the screen. Only the first one stays."
        checked={!!block.extra?.sticky}
        onChange={(sticky) => set({ sticky })}
      />
    )
  return null
}
