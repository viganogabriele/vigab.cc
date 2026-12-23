import type { BioEmbed } from "@/lib/bio-embeds"
import styles from "./bio-page-view.module.css"

const range = (length: number) => Array.from({ length }, (_, i) => i)

/**
 * Drawings for cards that open something: a screen, a record, a calendar. They
 * are ours, so the page asks the other site for nothing, not even a cover.
 */
export function EmbedArt({ shape }: { shape: BioEmbed["shape"] }) {
  if (shape === "video")
    return (
      <span aria-hidden="true" className={styles.screen}>
        <span className={styles.play} />
        <span className={styles.progress} />
      </span>
    )
  if (shape === "booking")
    return (
      <span aria-hidden="true" className={styles.month}>
        {range(21).map((day) => (
          <i key={day} data-on={day === 10 || undefined} />
        ))}
      </span>
    )
  if (shape === "board") return null
  if (shape === "map")
    return (
      <svg
        aria-hidden="true"
        className={styles.branches}
        viewBox="0 0 200 120"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
      >
        <path d="M-4 96 62 58l58 20 84-44M40 124 62 58 48-4M120 78l22 46M120 78 150-4" />
        <path
          d="M96 66c-13-15-20-25-20-35a20 20 0 0 1 40 0c0 10-7 20-20 35z"
          fill="var(--art-fill)"
        />
        <circle cx="96" cy="31" r="7" />
      </svg>
    )
  return (
    <span aria-hidden="true" className={styles.record}>
      <span className={styles.disc} />
      <span className={styles.bars}>
        {range(5).map((bar) => (
          <i key={bar} style={{ "--bar": bar } as React.CSSProperties} />
        ))}
      </span>
    </span>
  )
}

/** Branches that leave a trunk and come back. */
export function RepositoryArt() {
  return (
    <svg
      aria-hidden="true"
      className={styles.branches}
      viewBox="0 0 200 120"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
    >
      <path d="M0 92h200M22 92c26 0 22-34 48-34h48c26 0 22 34 48 34M84 58c22 0 18-34 44-34h72" />
      <g fill="var(--art-fill)">
        <circle cx="22" cy="92" r="7" />
        <circle cx="84" cy="58" r="7" />
        <circle cx="140" cy="24" r="7" />
        <circle cx="166" cy="92" r="7" />
      </g>
    </svg>
  )
}
