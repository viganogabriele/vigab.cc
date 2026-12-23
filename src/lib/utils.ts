import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"
import { splitCode } from "./codes"
import type { UrlRecord } from "./schemas"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function withPages(current: number, total: number) {
  return Array.from({ length: total }, (_, i) => i + 1)
    .filter((page) => {
      // Show first page, last page, current page, and pages around current
      return page === 1 || page === total || Math.abs(page - current) <= 1
    })
    .map((page, index, arr) => {
      // Add ellipsis if there's a gap
      const prevPage = arr[index - 1]
      const ellipses = !!(prevPage && page - prevPage > 1)

      return {
        page,
        ellipses,
      }
    })
}

/** Address of a code. Codes like "go.example.com:promo" bring their domain. */
export function makeAliasUrl(domain: string, code: string): string {
  const { host, path } = splitCode(code)
  return `https://${host ?? domain}/${path}`
}

export function makeShortUrl(
  domain: string,
  url: Pick<UrlRecord, "short_code">
): string {
  return makeAliasUrl(domain, url.short_code)
}

/** How a code is written in lists: "/promo" or "go.example.com/promo". */
export function displayCode(code: string): string {
  const { host, path } = splitCode(code)
  return `${host ?? ""}/${path}`
}

/** A URL without its scheme or trailing slash, for display only. */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "")
}

export function relativeTime(date: Date | null | undefined): string {
  if (!date) return "never"
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000)
  if (seconds < 60) return "just now"
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  return date.toLocaleDateString()
}

const TAG_PALETTE: { bg: string; text: string; border: string }[] = [
  { bg: "#dbeafe", text: "#1e40af", border: "#bfdbfe" }, // blue
  { bg: "#d1fae5", text: "#065f46", border: "#a7f3d0" }, // green
  { bg: "#fce7f3", text: "#9d174d", border: "#fbcfe8" }, // pink
  { bg: "#fef3c7", text: "#92400e", border: "#fde68a" }, // amber
  { bg: "#e0e7ff", text: "#3730a3", border: "#c7d2fe" }, // indigo
  { bg: "#fee2e2", text: "#991b1b", border: "#fecaca" }, // red
  { bg: "#ccfbf1", text: "#134e4a", border: "#99f6e4" }, // teal
  { bg: "#f3e8ff", text: "#6b21a8", border: "#e9d5ff" }, // purple
  { bg: "#ffedd5", text: "#9a3412", border: "#fed7aa" }, // orange
  { bg: "#ecfccb", text: "#365314", border: "#d9f99d" }, // lime
]

function tagHash(tag: string): number {
  let h = 0
  for (let i = 0; i < tag.length; i++) {
    h = (h * 31 + tag.charCodeAt(i)) >>> 0
  }
  return h % TAG_PALETTE.length
}

export function getTagColor(tag: string) {
  return TAG_PALETTE[tagHash(tag)]
}
