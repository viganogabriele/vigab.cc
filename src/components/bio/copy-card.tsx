"use client"

import { type ComponentProps, useEffect, useState } from "react"
import { copyText } from "@/lib/copy-text"

/** A card that copies its text, e.g. an email address or a Discord handle. */
export function CopyCard({
  text,
  labels: [copy, copied],
  labelClassName,
  children,
  ...props
}: Omit<ComponentProps<"button">, "type" | "onClick"> & {
  text: string
  labels: [copy: string, copied: string]
  labelClassName: string
}) {
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => setDone(false), 1800)
    return () => clearTimeout(timer)
  }, [done])

  return (
    <button
      {...props}
      type="button"
      onClick={() =>
        copyText(text).then(
          () => setDone(true),
          () => setDone(false)
        )
      }
    >
      {children}
      <span className={labelClassName} aria-live="polite" data-done={done}>
        {done ? copied : copy}
      </span>
    </button>
  )
}
