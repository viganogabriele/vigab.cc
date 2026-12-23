"use client"

import { type ComponentProps, useState } from "react"
import type { BioEmbed } from "@/lib/bio-embeds"

/**
 * A player or calendar of another site. Nothing is loaded from there until the
 * visitor presses the card, so opening the page tells that site nothing.
 */
export function EmbedCard({
  embed,
  href,
  title,
  italian,
  classes,
  children,
  ...props
}: Omit<ComponentProps<"button">, "type" | "onClick"> & {
  embed: BioEmbed
  href: string
  title: string
  italian: boolean
  classes: { open: string; frame: string }
}) {
  const [open, setOpen] = useState(false)
  if (!open)
    return (
      <button {...props} type="button" onClick={() => setOpen(true)}>
        {children}
      </button>
    )

  return (
    <div
      className={classes.open}
      // The player stays on the screens its card was on.
      data-screen={(props as { "data-screen"?: string })["data-screen"]}
    >
      <iframe
        className={classes.frame}
        data-shape={embed.shape}
        // Twitch plays only where it is told who the page is.
        src={
          embed.provider === "Twitch"
            ? `${embed.src}&parent=${window.location.hostname}`
            : embed.src
        }
        title={title}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-write"
        referrerPolicy="strict-origin-when-cross-origin"
        // The button that had the focus is gone.
        ref={(frame) => frame?.focus({ preventScroll: true })}
      />
      <a href={href} target="_blank" rel="noopener">
        {italian ? `Apri su ${embed.provider}` : `Open on ${embed.provider}`}
      </a>
    </div>
  )
}
