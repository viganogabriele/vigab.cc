import { useQuery } from "@tanstack/react-query"
import {
  Box,
  CalendarClock,
  CopyPlus,
  Palette,
  PencilLine,
  Trash2,
  TriangleAlert,
} from "lucide-react"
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
  type BioBlockExtra,
  type BioBlockTranslation,
  bioBlockTranslationSchema,
} from "@/lib/validations"
import type { BioScreen } from "../bio-presentation"
import { request } from "./api"
import {
  AudienceFields,
  EventFields,
  FeedCount,
  ItemsField,
  KindSwitch,
  MessageField,
} from "./block-extras"
import { CardLook, CardPicture, canHavePicture, IconPart } from "./card-look"
import { Destination } from "./destination"
import { languageLabel } from "./extras"
import {
  Choice,
  Field,
  Group,
  ImageField,
  PanelHeader,
  SectionTabs,
} from "./fields"
import { type BioLinks, blockAvailability, blockStatus } from "./links"
import {
  type Block,
  blockProblem,
  hasItems,
  normalizeDestination,
  withExtra,
  withLook,
} from "./model"
import { QrFields } from "./qr-fields"
import { widgetFields } from "./widget-fields"

export const blockNames: Record<Block["block_type"], string> = {
  link: "Link",
  social: "Icon under your name",
  section: "Heading",
  text: "Text",
  copy: "Copy text",
  image: "Image",
  embed: "Opens inside the page",
  countdown: "Countdown",
  feed: "Latest posts",
  contributions: "GitHub activity",
  location: "Location",
  stats: "Numbers",
  now: "Now",
  tech: "Technologies",
  activity: "Releases",
  terminal: "Terminal",
  experience: "Experience",
  event: "Event",
  faq: "Questions",
  gallery: "Gallery",
  list: "Price list or program",
  qr: "QR code",
  carousel: "3D carousel",
  compare: "Before and after",
  scratch: "Scratch card",
  marquee: "Running text",
}

/** What can be translated in a block that has its own fields. */
function translatedWidget({
  block_type,
  title,
  content,
}: Block): [keyof BioBlockTranslation, string, number, string | null][] | null {
  switch (block_type) {
    case "contributions":
    case "tech":
      return []
    case "location":
      return [["title", "City", 80, title]]
    case "stats":
    case "activity":
      return [["title", "Title", 80, title]]
    case "now":
      return [
        ["title", "Title", 80, title],
        ["content", "Text", 1000, content],
      ]
    case "terminal":
      return [["content", "Commands", 1000, content]]
    case "marquee":
      return [
        ["title", "Title", 80, title],
        ["content", "Phrases, one per line", 1000, content],
      ]
    default:
      return null
  }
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
  const fields: [keyof BioBlockTranslation, string, number, string | null][] =
    translatedWidget(block) ?? [
      ["title", "Title", 80, block.title],
      ["subtitle", "Subtitle", 140, block.subtitle],
    ]
  if (block.block_type === "experience")
    fields.push(["period", "When", 60, block.period])
  if (
    [
      "text",
      "countdown",
      "experience",
      "event",
      "faq",
      "list",
      "scratch",
    ].includes(block.block_type)
  )
    fields.push(["content", "Text", 1000, block.content])
  if (block.block_type === "image")
    fields.push(["image_alt", "Image description", 140, block.image_alt])
  if (!fields.length) return null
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

const sections = [
  { value: "content", label: "Content", icon: <PencilLine /> },
  { value: "look", label: "Style", icon: <Palette /> },
  { value: "picture", label: "Picture, 3D", icon: <Box /> },
  { value: "visibility", label: "When, for whom", icon: <CalendarClock /> },
] as const
export type BlockTab = (typeof sections)[number]["value"]

export function BlockPanel({
  block,
  slug,
  onCover,
  tab,
  setTab,
  screen,
  setScreen,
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
  /** The page this block is on; null for the main one. */
  slug: string | null
  onCover: (url: string) => void
  tab: BlockTab
  setTab: (tab: BlockTab) => void
  screen: BioScreen
  setScreen: (screen: BioScreen) => void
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
  // A copy would start to publish clicks, which needs the right to see them.
  const locked = !readUrls && !!block.look?.publish_clicks
  const isExperience = type === "experience"
  const isItems = hasItems(type)
  const set = (change: BioBlockExtra, tag?: string) =>
    update({ extra: withExtra(block, change) }, tag && `extra.${tag}`)
  const isCard = type !== "section" && type !== "social"
  const Widget = widgetFields(type)
  const parts = sections.filter(({ value }) =>
    value === "look"
      ? // A heading has nothing to style.
        type !== "section"
      : value !== "picture" || canHavePicture(type)
  )
  // The last card can have had a part that this one misses.
  const shown = parts.some(({ value }) => value === tab) ? tab : "content"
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
          title={
            locked
              ? "Only people who can see the links can copy a card that publishes clicks"
              : "Duplicate"
          }
          disabled={block.opaque || locked}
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

      <SectionTabs
        label="What to change"
        value={shown}
        options={parts}
        onChange={setTab}
      >
        {shown === "content" && (
          <div className="space-y-4">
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
                {block.direct_url && (
                  <MessageField
                    href={block.direct_url}
                    onChange={(direct_url) =>
                      update({ direct_url }, "direct_url")
                    }
                  />
                )}
                <Choice
                  label="Show as"
                  value={type}
                  options={[
                    { value: "link", label: "Card" },
                    { value: "social", label: "Icon under your name" },
                  ]}
                  onChange={(block_type) =>
                    update({
                      block_type,
                      // Icons have no room for a picture.
                      ...(block_type === "social" && {
                        image_url: null,
                        image_alt: null,
                      }),
                    })
                  }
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
                <ImageField
                  label="Another image on phones (optional)"
                  maxSize={1600}
                  value={block.look?.phone_image ?? null}
                  onChange={(url) =>
                    update({
                      look: withLook(block, { phone_image: url ?? undefined }),
                    })
                  }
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
                        update(
                          { image_alt: e.target.value || null },
                          "image_alt"
                        )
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
                    : "YouTube, Vimeo, Twitch, Spotify, SoundCloud, Apple Music, Cal.com, Calendly, Google Maps, OpenStreetMap, CodePen, Figma or Google Slides. It loads only when a visitor opens it."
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
                      update(
                        { direct_url: e.target.value || null },
                        "direct_url"
                      )
                    }
                  />
                )}
              </Field>
            )}
            {settledFeed && <FeedStatus url={settledFeed} />}
            {type === "feed" && <FeedCount block={block} set={set} />}
            {type === "event" && (
              <EventFields
                block={block}
                set={set}
                setStart={(event_at, extra) =>
                  update(
                    { event_at, extra: withExtra(block, extra) },
                    "event_at"
                  )
                }
              />
            )}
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
                  hint="To make the block disappear instead, set when it ends under “When, for whom”."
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
            {Widget ? (
              <Widget block={block} update={update} readUrls={readUrls} />
            ) : (
              <>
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
                      onChange={(e) =>
                        update({ title: e.target.value }, "title")
                      }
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
              </>
            )}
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
            {(type === "text" ||
              type === "event" ||
              type === "faq" ||
              type === "list" ||
              type === "scratch" ||
              isExperience) && (
              <Field
                label={
                  isExperience
                    ? "What you do there"
                    : type === "text"
                      ? "Text"
                      : type === "scratch"
                        ? "Under the foil"
                        : "Introduction (optional)"
                }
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
            {isItems && <ItemsField block={block} set={set} />}
            <KindSwitch block={block} set={set} />
            {(type === "image" ||
              type === "countdown" ||
              type === "event" ||
              type === "qr" ||
              isExperience) && (
              <Destination
                block={block}
                link={link}
                problem={linkProblem}
                readUrls={readUrls}
                writeUrls={writeUrls}
                optional
                hint={
                  type === "qr"
                    ? "Leave it empty to open this page. Scans of this page and of short links are counted."
                    : undefined
                }
                onChange={update}
              />
            )}
            {type === "qr" && <QrFields block={block} page={page} set={set} />}
          </div>
        )}

        {shown === "visibility" && (
          <>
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
            <AudienceFields block={block} page={page} slug={slug} set={set} />
          </>
        )}

        {shown === "content" && page.translation && (
          <TranslationFields
            block={block}
            lang={page.translation.lang}
            update={update}
          />
        )}

        {shown === "picture" && (
          <CardPicture
            onCover={onCover}
            block={block}
            page={page}
            destination={link?.original_url}
            update={update}
            screen={screen}
            setScreen={setScreen}
          />
        )}
        {shown === "look" &&
          (isCard ? (
            <CardLook
              block={block}
              page={page}
              update={update}
              screen={screen}
              setScreen={setScreen}
            />
          ) : (
            <IconPart block={block} update={update} />
          ))}
      </SectionTabs>
    </div>
  )
}
