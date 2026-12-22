import { useQuery } from "@tanstack/react-query"
import { CopyPlus, Trash2, TriangleAlert } from "lucide-react"
import { useDebounce } from "use-debounce"
import { AvailabilityField } from "@/components/availability-field"
import { Button } from "@/components/ui/button"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useNow } from "@/hooks/use-now"
import { type BioPagePutInput, bioContract } from "@/lib/bio-contract"
import { toLocalInput } from "@/lib/link-access-draft"
import {
  BIO_BENTO_SIZES,
  type BioBlockTranslation,
  bioBlockTranslationSchema,
} from "@/lib/validations"
import { resolveBioTheme } from "../bio-presentation"
import { request } from "./api"
import { Destination } from "./destination"
import { languageLabel } from "./extras"
import {
  BlockGlyph,
  Choice,
  ColorField,
  Field,
  Group,
  IconField,
  ImageField,
  More,
  PanelHeader,
  SwitchField,
} from "./fields"
import { type BioLinks, blockAvailability, blockStatus } from "./links"
import { type Block, blockProblem, normalizeDestination } from "./model"

export const blockNames: Record<Block["block_type"], string> = {
  link: "Link",
  social: "Icon under your name",
  section: "Heading",
  text: "Text",
  copy: "Copy text",
  image: "Image",
  embed: "Player or calendar",
  countdown: "Countdown",
  feed: "Latest post",
  experience: "Experience",
}

const sizeNames: Record<Block["bento_size"], string> = {
  "1x1": "Small",
  "2x1": "Wide",
  "1x2": "Tall",
  "2x2": "Large",
  "4x1": "Full",
}

function SizeArt({ size }: { size: string }) {
  const [columns, rows] = size.split("x").map(Number)
  return (
    <span aria-hidden="true" className="grid grid-cols-4 gap-0.5">
      {Array.from({ length: 8 }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed drawing
          key={i}
          className={
            i % 4 < columns && Math.floor(i / 4) < rows
              ? "size-1.5 rounded-[2px] bg-foreground"
              : "size-1.5 rounded-[2px] bg-foreground/20"
          }
        />
      ))}
    </span>
  )
}

/** Shows what the feed says now, so a wrong address is noticed here. */
function FeedStatus({ url }: { url: string }) {
  const { data, error, isFetching } = useQuery({
    queryKey: ["bio-feed", url],
    queryFn: async () =>
      bioContract.previewFeed.responses[200].parse(
        await request(`bio/feed?url=${encodeURIComponent(url)}`)
      ),
    retry: false,
    staleTime: 60_000,
  })
  return (
    <p aria-live="polite" className="text-xs text-muted-foreground">
      {isFetching
        ? "Reading the feed…"
        : error
          ? `${error.message} The card stays hidden until it works.`
          : data && `Newest: ${data.title}`}
    </p>
  )
}

function TranslationFields({
  block,
  lang,
  update,
}: {
  block: Block
  lang: string
  update: (change: Partial<Block>, tag?: string) => void
}) {
  const words = block.translation ?? bioBlockTranslationSchema.parse({})
  const fields: [keyof BioBlockTranslation, string, number, string | null][] = [
    ["title", "Title", 80, block.title],
    ["subtitle", "Subtitle", 140, block.subtitle],
  ]
  if (block.block_type === "experience")
    fields.push(["period", "When", 60, block.period])
  if (["text", "countdown", "experience"].includes(block.block_type))
    fields.push(["content", "Text", 1000, block.content])
  if (block.block_type === "image")
    fields.push(["image_alt", "Image description", 140, block.image_alt])
  return (
    <Group title={languageLabel(lang)}>
      {fields.map(([key, label, max, original]) => (
        <Field key={key} label={label}>
          {(id) => {
            const props = {
              id,
              maxLength: max,
              placeholder: original ?? "",
              value: words[key],
              onChange: (e: { target: { value: string } }) => {
                const translation = { ...words, [key]: e.target.value }
                update(
                  {
                    translation: Object.values(translation).some(Boolean)
                      ? translation
                      : null,
                  },
                  `translation.${key}`
                )
              },
            }
            return key === "content" ? (
              <Textarea {...props} />
            ) : (
              <Input {...props} />
            )
          }}
        </Field>
      ))}
    </Group>
  )
}

/** The picker works in local time without a zone; we store UTC. */
const toLocal = (value: Block["starts_at"]) =>
  toLocalInput(value ? new Date(value) : null)
const toUtc = (value: string) => (value ? new Date(value).toISOString() : null)

export function BlockPanel({
  block,
  page,
  links,
  readUrls,
  writeUrls,
  update,
  close,
  duplicate,
  remove,
}: {
  block: Block
  page: BioPagePutInput
  links: BioLinks
  readUrls: boolean
  writeUrls: boolean
  update: (change: Partial<Block>, tag?: string) => void
  close: () => void
  duplicate: () => void
  remove: () => void
}) {
  const type = block.block_type
  const feedUrl =
    type === "feed" && !blockProblem(block)
      ? normalizeDestination(block.direct_url ?? "")
      : null
  const [settledFeed] = useDebounce(feedUrl, 700)
  const problem = blockProblem(block)
  const isExperience = type === "experience"
  const isCard = type !== "section" && type !== "social"
  const link = block.url_id ? links.get(block.url_id) : undefined
  const now = useNow(link?.active_from, link?.expires_at)
  const linkProblem = link && blockStatus(block, link, now)?.problem
  return (
    <div className="space-y-5">
      <PanelHeader title={blockNames[type]} close={close}>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Duplicate block"
          title="Duplicate"
          disabled={block.opaque}
          onClick={duplicate}
        >
          <CopyPlus />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Delete block"
          title="Delete"
          onClick={remove}
        >
          <Trash2 />
        </Button>
      </PanelHeader>

      {problem && (
        <p className="flex items-center gap-2 rounded-md bg-amber-500/15 px-3 py-2 text-sm text-amber-200">
          <TriangleAlert className="size-4 shrink-0" /> {problem}
        </p>
      )}

      <Group title="Content">
        {(type === "link" || type === "social") && (
          <>
            <Destination
              block={block}
              link={link}
              problem={linkProblem}
              readUrls={readUrls}
              writeUrls={writeUrls}
              onChange={update}
            />
            <Choice
              label="Show as"
              value={type}
              options={[
                { value: "link", label: "Card" },
                { value: "social", label: "Icon under your name" },
              ]}
              onChange={(block_type) => update({ block_type })}
            />
          </>
        )}
        {type === "image" && (
          <>
            <ImageField
              label="Image"
              value={block.image_url}
              maxSize={1600}
              onChange={(image_url) => update({ image_url })}
            />
            <Field
              label="Image description"
              hint="For people who cannot see it. Leave empty if it is only decoration."
            >
              {(id) => (
                <Input
                  id={id}
                  maxLength={140}
                  value={block.image_alt ?? ""}
                  onChange={(e) =>
                    update({ image_alt: e.target.value || null }, "image_alt")
                  }
                />
              )}
            </Field>
          </>
        )}
        {(type === "embed" || type === "feed") && (
          <Field
            label={type === "feed" ? "Feed address" : "Link"}
            hint={
              type === "feed"
                ? "An RSS or Atom feed, a YouTube channel or a blog. For GitHub, add .atom to the releases page of a repository."
                : "A YouTube video, something on Spotify or a Cal.com event. It loads only when a visitor opens it."
            }
          >
            {(id) => (
              <Input
                id={id}
                inputMode="url"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="https://…"
                value={block.direct_url ?? ""}
                onChange={(e) =>
                  update({ direct_url: e.target.value || null }, "direct_url")
                }
              />
            )}
          </Field>
        )}
        {settledFeed && <FeedStatus url={settledFeed} />}
        {type === "countdown" && (
          <>
            <Field label="Date and time">
              {(id) => (
                <DateTimePicker
                  id={id}
                  value={toLocal(block.event_at)}
                  onChange={(value) =>
                    update({ event_at: toUtc(value) }, "event_at")
                  }
                />
              )}
            </Field>
            <Field
              label="Text when it ends"
              hint="To make the block disappear instead, set when it ends under Visibility."
            >
              {(id) => (
                <Input
                  id={id}
                  maxLength={1000}
                  placeholder="It’s time!"
                  value={block.content ?? ""}
                  onChange={(e) =>
                    update({ content: e.target.value || null }, "content")
                  }
                />
              )}
            </Field>
          </>
        )}
        {type === "copy" && (
          <Field label="Text to copy">
            {(id) => (
              <Input
                id={id}
                maxLength={1000}
                placeholder="A handle, an email, a code…"
                value={block.content ?? ""}
                onChange={(e) =>
                  update({ content: e.target.value || null }, "content")
                }
              />
            )}
          </Field>
        )}
        <Field
          label={
            type === "feed"
              ? "Label"
              : isExperience
                ? "Role or course"
                : "Title"
          }
          count={[block.title.length, 80]}
        >
          {(id) => (
            <Input
              id={id}
              maxLength={80}
              value={block.title}
              onChange={(e) => update({ title: e.target.value }, "title")}
            />
          )}
        </Field>
        <Field
          label={isExperience ? "Company or school" : "Subtitle"}
          count={[block.subtitle?.length ?? 0, 140]}
        >
          {(id) => (
            <Input
              id={id}
              maxLength={140}
              value={block.subtitle ?? ""}
              onChange={(e) =>
                update({ subtitle: e.target.value || null }, "subtitle")
              }
            />
          )}
        </Field>
        {isExperience && (
          <Field label="When">
            {(id) => (
              <Input
                id={id}
                maxLength={60}
                placeholder="2024 – now"
                value={block.period ?? ""}
                onChange={(e) =>
                  update({ period: e.target.value || null }, "period")
                }
              />
            )}
          </Field>
        )}
        {(type === "text" || isExperience) && (
          <Field
            label={isExperience ? "What you do there" : "Text"}
            count={[block.content?.length ?? 0, 1000]}
          >
            {(id) => (
              <Textarea
                id={id}
                maxLength={1000}
                value={block.content ?? ""}
                onChange={(e) =>
                  update({ content: e.target.value || null }, "content")
                }
              />
            )}
          </Field>
        )}
        {(type === "image" || type === "countdown" || isExperience) && (
          <Destination
            block={block}
            link={link}
            problem={linkProblem}
            readUrls={readUrls}
            writeUrls={writeUrls}
            optional
            onChange={update}
          />
        )}
      </Group>

      <Group title="Visibility">
        <AvailabilityField
          kind="block"
          canTurnOff
          presets={["tonight", "weekend", "week"]}
          off={!block.is_active}
          value={blockAvailability(block)}
          onChange={({ from, until, off }) =>
            update(
              {
                is_active: !off,
                starts_at: from?.toISOString() ?? null,
                ends_at: until?.toISOString() ?? null,
              },
              "visibility"
            )
          }
        />
      </Group>

      {page.translation && (
        <TranslationFields
          block={block}
          lang={page.translation.lang}
          update={update}
        />
      )}

      {isCard && (
        <Group title="Look">
          {page.layout_mode === "bento" && (
            <Choice
              label="Size"
              value={block.bento_size}
              options={BIO_BENTO_SIZES.map((value) => ({
                value,
                label: sizeNames[value],
                art: <SizeArt size={value} />,
              }))}
              onChange={(bento_size) => update({ bento_size })}
            />
          )}
          {type !== "image" && (
            <ColorField
              label="Card color"
              value={block.color}
              fallback={
                resolveBioTheme(page.theme_preset, page.accent_color).accent
              }
              resetLabel="Use the theme color"
              onChange={(color) => update({ color }, "color")}
            />
          )}
          <SwitchField
            label="Featured"
            hint={
              type === "image"
                ? "Adds a star."
                : "Adds a star and makes the card stand out."
            }
            checked={block.is_featured}
            onChange={(is_featured) => update({ is_featured })}
          />
        </Group>
      )}

      {type !== "section" && (
        <More
          title="Icon"
          summary={
            block.icon_key ? <BlockGlyph name={block.icon_key} /> : "None"
          }
        >
          <IconField
            value={block.icon_key}
            onChange={(icon_key) => update({ icon_key })}
          />
        </More>
      )}
    </div>
  )
}
