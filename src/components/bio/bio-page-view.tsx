import Image from "next/image"
import type { CSSProperties } from "react"
import type { BioIconKey } from "@/lib/bio-icon-keys"
import { BIO_ICONS } from "@/lib/bio-icons"
import type { BioBlock, BioPage } from "@/lib/schemas"
import { isAllowedImageUrl } from "@/lib/validations"
import styles from "./bio-page-view.module.css"
import {
  getAccentTextColor,
  getBioHref,
  resolveBioTheme,
  splitBioSections,
} from "./bio-presentation"

type Profile = Pick<
  BioPage,
  | "display_name"
  | "bio"
  | "badge_text"
  | "avatar_url"
  | "avatar_alt"
  | "lang"
  | "layout_mode"
  | "theme_preset"
  | "accent_color"
>

type Block = Pick<
  BioBlock,
  | "id"
  | "position"
  | "block_type"
  | "bento_size"
  | "is_featured"
  | "title"
  | "subtitle"
  | "content"
  | "icon_key"
  | "url_id"
  | "direct_url"
  | "short_code"
>

export type BioPageViewProps = {
  page: Profile
  blocks: readonly Block[]
}

function BlockIcon({ name }: { name: Block["icon_key"] }) {
  if (!name || !Object.hasOwn(BIO_ICONS, name)) return null
  const Icon = BIO_ICONS[name as BioIconKey]
  return (
    <span className={styles.icon}>
      <Icon aria-hidden="true" size={16} color="currentColor" />
    </span>
  )
}

function SocialLinks({ blocks }: { blocks: readonly Block[] }) {
  const links = blocks.flatMap((block) => {
    const href = getBioHref(block)
    if (!href) return []

    return (
      <li key={block.id}>
        <a className={styles.socialLink} href={href}>
          <BlockIcon name={block.icon_key} />
          <span>{block.title || block.subtitle || block.icon_key || href}</span>
        </a>
      </li>
    )
  })

  return links.length > 0 ? <ul className={styles.socials}>{links}</ul> : null
}

function BioCard({ block }: { block: Block }) {
  const href = block.block_type === "link" ? getBioHref(block) : null
  if (block.block_type === "link" && !href) return null

  const attributes = {
    className: styles.card,
    "data-size": block.bento_size,
    "data-rich": block.is_featured || block.bento_size === "2x2",
  }
  const title = block.title || (!block.subtitle && href)
  const body = (
    <>
      <BlockIcon name={block.icon_key} />
      <div className={styles.cardCopy}>
        {title && <div className={styles.cardTitle}>{title}</div>}
        {block.subtitle && (
          <p className={styles.cardSubtitle}>{block.subtitle}</p>
        )}
        {block.content && <p className={styles.cardContent}>{block.content}</p>}
      </div>
    </>
  )

  return href ? (
    <a {...attributes} href={href}>
      {body}
    </a>
  ) : (
    <div {...attributes}>{body}</div>
  )
}

export function BioPageView({ page, blocks }: BioPageViewProps) {
  const theme = resolveBioTheme(page.theme_preset, page.accent_color)
  const style: CSSProperties &
    Record<"--bio-accent" | "--bio-on-accent", string> = {
    "--bio-accent": theme.accent,
    "--bio-on-accent": getAccentTextColor(theme.accent),
  }
  const ordered = [...blocks].sort((a, b) => a.position - b.position)
  const socials = ordered.filter((block) => block.block_type === "social")
  const sections = splitBioSections(
    ordered.filter(
      (block) =>
        block.block_type === "section" ||
        block.block_type === "text" ||
        (block.block_type === "link" && getBioHref(block))
    )
  )

  return (
    <main
      className={styles.page}
      data-bio-theme={theme.name}
      lang={page.lang}
      style={style}
    >
      <div className={styles.layout} data-layout={page.layout_mode}>
        <header className={styles.profile}>
          {page.avatar_url && isAllowedImageUrl(page.avatar_url) && (
            <Image
              className={styles.avatar}
              src={page.avatar_url}
              alt={page.avatar_alt}
              width={88}
              height={88}
            />
          )}
          {page.badge_text && <p className={styles.badge}>{page.badge_text}</p>}
          <h1 className={styles.name}>{page.display_name}</h1>
          {page.bio && <p className={styles.bio}>{page.bio}</p>}
          <SocialLinks blocks={socials} />
        </header>
        {sections.length > 0 && (
          <div className={styles.sections}>
            {sections.map(({ heading, cards }) => (
              <div key={heading?.id ?? "intro"} className={styles.section}>
                {heading && (heading.title || heading.subtitle) && (
                  <div className={styles.sectionHeader}>
                    <h2>{heading.title || heading.subtitle}</h2>
                    {heading.title && heading.subtitle && (
                      <p>{heading.subtitle}</p>
                    )}
                  </div>
                )}
                {cards.length > 0 && (
                  <div className={styles.cards}>
                    {cards.map((block) => (
                      <BioCard key={block.id} block={block} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  )
}
