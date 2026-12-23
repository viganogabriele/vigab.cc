import type { BioIconKey } from "@/lib/bio-icon-keys"
import type { BioShareApp } from "@/lib/validations"

/**
 * Where people can send a page; `style.share_apps` picks which ones it offers.
 * These only open: nothing is loaded from them. `{url}` and `{text}` stand for
 * the address and the name of the page.
 */
export const SHARE_APPS: Record<
  BioShareApp,
  { name: string; icon: BioIconKey; href: string }
> = {
  telegram: {
    name: "Telegram",
    icon: "telegram",
    href: "https://t.me/share/url?url={url}&text={text}",
  },
  linkedin: {
    name: "LinkedIn",
    icon: "linkedin",
    href: "https://www.linkedin.com/sharing/share-offsite/?url={url}",
  },
  mail: {
    name: "Email",
    icon: "mail",
    href: "mailto:?subject={text}&body={url}",
  },
  whatsapp: {
    name: "WhatsApp",
    icon: "whatsapp",
    href: "https://wa.me/?text={url}",
  },
  x: {
    name: "X",
    icon: "x",
    href: "https://x.com/intent/post?url={url}&text={text}",
  },
  bluesky: {
    name: "Bluesky",
    icon: "bluesky",
    href: "https://bsky.app/intent/compose?text={text}%20{url}",
  },
  threads: {
    name: "Threads",
    icon: "threads",
    href: "https://www.threads.net/intent/post?url={url}&text={text}",
  },
}
