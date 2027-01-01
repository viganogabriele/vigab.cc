import {
  type BioDocument,
  type BioPagePutInput,
  StoredBioDocument,
} from "@/lib/bio-contract"
import { type BioStyle, bioStyleSchema } from "@/lib/validations"
import {
  type Block,
  type Doc,
  emptyItem,
  newBlock,
  pageBody,
  standalone,
  toDocument,
} from "./model"

/** Two weeks from now, at an hour people meet. */
function someEvening(hour: number) {
  const date = new Date(Date.now() + 14 * 86_400_000)
  date.setHours(hour, 0, 0, 0)
  return date.toISOString()
}
const row = (title: string, detail = "", text = "") => ({
  ...emptyItem,
  title,
  detail,
  text,
})
const example = "https://example.com"

type Template = {
  label: string
  /** What the page is for, under the picker. */
  hint: string
  page: Omit<Partial<BioPagePutInput>, "style"> & { style?: Partial<BioStyle> }
  blocks: () => Partial<Block>[]
}

/** Whole pages to start from: a look, a layout and blocks to fill in. */
export const TEMPLATES = {
  cv: {
    label: "CV",
    hint: "Your roles, projects and a download of your CV.",
    page: {
      theme_preset: "gabriele",
      layout_mode: "bento",
      bio: "What you do, in one line.",
      style: { profile: "top" },
    },
    blocks: () => [
      { block_type: "section", title: "Experience" },
      {
        block_type: "experience",
        title: "Your role",
        subtitle: "Company",
        period: "2025 – now",
        content: "What you do there, and one result you are proud of.",
        icon_key: "briefcase",
        bento_size: "4x1",
      },
      {
        block_type: "experience",
        title: "Your course",
        subtitle: "University",
        period: "2023 – 2026",
        icon_key: "book",
        bento_size: "4x1",
      },
      { block_type: "section", title: "Projects" },
      {
        block_type: "link",
        title: "A project",
        subtitle: "What it does",
        direct_url: example,
        icon_key: "repository",
      },
      {
        block_type: "link",
        title: "Another project",
        subtitle: "What it does",
        direct_url: example,
        icon_key: "globe",
      },
      {
        block_type: "link",
        title: "Download the CV",
        direct_url: example,
        icon_key: "download",
        extra: { sticky: true },
      },
    ],
  },
  event: {
    label: "Event",
    hint: "One page before, during and after: the countdown leaves when it starts, the photos come after it.",
    page: {
      theme_preset: "ticket",
      layout_mode: "bento",
      bio: "What happens, for whom, and why to come.",
      style: { profile: "top" },
    },
    blocks: () => {
      const starts = someEvening(18)
      const ends = new Date(+new Date(starts) + 4 * 3_600_000).toISOString()
      return [
        {
          block_type: "countdown",
          title: "It starts in",
          event_at: starts,
          ends_at: starts,
          bento_size: "4x1",
        },
        {
          block_type: "event",
          title: "The event",
          event_at: starts,
          ends_at: ends,
          bento_size: "4x1",
          extra: {
            ends_at: ends,
            location: "Aula Magna, Milano",
            time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
        },
        {
          block_type: "list",
          title: "Program",
          bento_size: "4x1",
          ends_at: ends,
          extra: {
            items: [
              row("Doors open", "18:00"),
              row("Talk", "18:30", "Who speaks, and about what"),
              row("Drinks", "20:00"),
            ],
          },
        },
        {
          block_type: "faq",
          title: "Good to know",
          bento_size: "4x1",
          ends_at: ends,
          extra: {
            items: [
              row("Do I need a ticket?", "", "Write the answer here."),
              row("How do I get there?", "", "Write the answer here."),
            ],
          },
        },
        {
          block_type: "link",
          title: "Get a ticket",
          direct_url: example,
          icon_key: "ticket",
          ends_at: ends,
          extra: { sticky: true },
        },
        {
          block_type: "link",
          title: "Photos of the evening",
          direct_url: example,
          icon_key: "camera",
          starts_at: ends,
        },
      ]
    },
  },
  place: {
    label: "Place",
    hint: "Menu, hours and directions for a bar, a shop or an office.",
    page: {
      theme_preset: "warm-editorial",
      layout_mode: "list",
      bio: "Open every day, 8:00 – 20:00",
    },
    blocks: () => [
      {
        block_type: "list",
        title: "Menu",
        bento_size: "4x1",
        extra: {
          items: [
            row("Espresso", "€ 1.30"),
            row("Cappuccino", "€ 1.80"),
            row("Sandwich", "€ 5", "Tomato, mozzarella, basil"),
          ],
        },
      },
      {
        block_type: "embed",
        title: "Where we are",
        direct_url:
          "https://www.google.com/maps?q=Piazza+Leonardo+da+Vinci,+Milano",
        bento_size: "4x1",
      },
      {
        block_type: "link",
        title: "Write to us",
        direct_url:
          "https://wa.me/393331234567?text=Hi!%20I%20would%20like%20to%20book%20a%20table.",
        icon_key: "whatsapp",
      },
      {
        block_type: "link",
        title: "Call us",
        direct_url: "tel:+393331234567",
        icon_key: "phone",
      },
    ],
  },
  project: {
    label: "Project",
    hint: "One thing you made: what it is, how to try it and what people ask.",
    page: {
      theme_preset: "liquid",
      layout_mode: "bento",
      bio: "What it does, in one line.",
    },
    blocks: () => [
      {
        block_type: "link",
        title: "Try it",
        direct_url: example,
        icon_key: "globe",
        is_featured: true,
        bento_size: "4x1",
      },
      {
        block_type: "link",
        title: "Source code",
        direct_url: "https://github.com/username/project",
        icon_key: "repository",
      },
      {
        block_type: "feed",
        title: "What is new",
        direct_url: "https://github.com/username/project/releases.atom",
        extra: { count: 3 },
      },
      {
        block_type: "faq",
        title: "Questions",
        bento_size: "4x1",
        extra: {
          items: [row("Is it free?", "", "Write the answer here.")],
        },
      },
    ],
  },
  card: {
    label: "Visiting card",
    hint: "Your face, your contacts and a QR code, on one screen.",
    page: {
      theme_preset: "frosted-glass",
      layout_mode: "list",
      style: { spacing: "compact", share: true, share_photo: true },
    },
    blocks: () => [
      {
        block_type: "social",
        title: "Email",
        direct_url: "mailto:name@example.com",
        icon_key: "mail",
      },
      {
        block_type: "social",
        title: "LinkedIn",
        direct_url: "https://linkedin.com/in/username",
        icon_key: "linkedin",
      },
      {
        block_type: "link",
        title: "Book a call",
        direct_url: "https://cal.com/username",
        icon_key: "calendar",
      },
    ],
  },
} as const satisfies Record<string, Template>
export type TemplateName = keyof typeof TEMPLATES

/** A template with the name and photo of the page that is open. */
export function fromTemplate(
  name: TemplateName,
  {
    display_name,
    avatar_url,
    avatar_cutout_url,
    avatar_alt,
    main_photo,
    lang,
    vcard,
  }: BioPagePutInput
): BioDocument {
  const { page, blocks }: Template = TEMPLATES[name]
  const empty: Doc = {
    page: pageBody({ display_name: "Your name" }),
    blocks: [],
  }
  return toDocument(
    {
      page: pageBody({
        display_name,
        avatar_url,
        avatar_cutout_url,
        avatar_alt,
        main_photo,
        lang,
        ...page,
        vcard: name === "card" || name === "cv" ? vcard : null,
        style: bioStyleSchema.parse(page.style ?? {}),
      }),
      blocks: blocks().map(newBlock),
    },
    empty
  )
}

/** The page as a file. Short links leave as their public address. */
export function exportDocument(
  doc: Doc,
  shortUrl: (block: Block) => string | null
): StoredBioDocument {
  const blocks = doc.blocks.flatMap((block) => {
    if (block.opaque) return []
    if (!block.url_id) return [block]
    const direct_url = shortUrl(block)
    return direct_url ? [{ ...block, url_id: null, direct_url }] : []
  })
  return standalone(
    StoredBioDocument.parse(
      toDocument({ ...doc, blocks }, { page: doc.page, blocks: [] })
    )
  )
}

export async function readDocument(file: File): Promise<BioDocument> {
  let json: unknown
  try {
    json = JSON.parse(await file.text())
  } catch {
    throw Error("This file is not a page exported from here.")
  }
  const document = StoredBioDocument.safeParse(json)
  if (!document.success)
    throw Error("This file is not a page exported from here.")
  return standalone(document.data)
}
