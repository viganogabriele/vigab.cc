"use client"

import { TriangleAlert, X } from "lucide-react"
import { useEffect, useState } from "react"
import { IconButton } from "./icon-button"

export type SiteNotice = { id: string; text: string; href: string }

const KEY = "hidden-notices"

function hiddenNotices(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "[]")
    return Array.isArray(stored) ? stored : []
  } catch {
    return []
  }
}

/** What the admin still has to set up. Each one can be hidden for good. */
export function SiteNotices({ notices }: { notices: readonly SiteNotice[] }) {
  const [hidden, setHidden] = useState<string[]>()
  useEffect(() => setHidden(hiddenNotices()), [])
  if (!hidden) return null
  const hide = (id: string) => {
    const next = [...hidden, id]
    setHidden(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      // Then it comes back with the next visit.
    }
  }
  return notices
    .filter(({ id }) => !hidden.includes(id))
    .map(({ id, text, href }) => (
      <div
        key={id}
        className="flex items-center gap-3 rounded-lg border bg-card py-1.5 pr-1.5 pl-3 text-sm"
      >
        <TriangleAlert className="size-4 shrink-0 text-amber-500" />
        <p className="min-w-0 flex-1">
          {text}{" "}
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            How to do it
          </a>
        </p>
        <IconButton label="Hide this notice" onClick={() => hide(id)}>
          <X />
        </IconButton>
      </div>
    ))
}
