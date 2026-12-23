"use client"

import { useRef, useState } from "react"

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

/**
 * Finds cards by their words, in the page that is already there: nothing is
 * asked to the server, so what people look for stays with them.
 */
export function PageSearch({
  italian,
  classes,
}: {
  italian: boolean
  classes: { field: string; empty: string }
}) {
  const field = useRef<HTMLDivElement>(null)
  const [none, setNone] = useState(false)
  const label = italian ? "Cerca nella pagina" : "Search this page"

  const search = (typed: string) => {
    const words = plain(typed).split(/\s+/).filter(Boolean)
    let found = 0
    const sections =
      field.current?.parentElement?.querySelectorAll<HTMLElement>(
        "[data-section]"
      ) ?? []
    for (const section of sections) {
      const cards = section.querySelectorAll<HTMLElement>("[data-size]")
      const heading = plain(section.dataset.section ?? "")
      let left = 0
      for (const card of cards) {
        const text = plain(
          `${card.textContent ?? ""} ${card.dataset.keywords ?? ""} ${heading}`
        )
        const hit = words.every((word) => text.includes(word))
        card.toggleAttribute("data-miss", !hit)
        if (hit) left++
      }
      section.toggleAttribute("data-miss", words.length > 0 && !left)
      // Closed groups open to show what was found inside.
      if (words.length && left && section instanceof HTMLDetailsElement)
        section.open = true
      found += left
    }
    setNone(words.length > 0 && !found)
  }

  return (
    <div ref={field} className={classes.field}>
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        onChange={(event) => search(event.target.value)}
      />
      <output className={classes.empty}>
        {none && (italian ? "Nessun risultato." : "Nothing found.")}
      </output>
    </div>
  )
}
