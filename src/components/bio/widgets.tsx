"use client"

import {
  SiDocker,
  SiGithub,
  SiGo,
  SiNextdotjs,
  SiNodedotjs,
  SiPostgresql,
  SiPython,
  SiReact,
  SiRust,
  SiTypescript,
} from "@icons-pack/react-simple-icons"
import { useEffect, useRef, useState } from "react"
import { entries } from "@/lib/widget-data"

const logos = {
  React: SiReact,
  TypeScript: SiTypescript,
  Python: SiPython,
  Docker: SiDocker,
  PostgreSQL: SiPostgresql,
  GitHub: SiGithub,
  "Next.js": SiNextdotjs,
  Rust: SiRust,
  "Node.js": SiNodedotjs,
  Go: SiGo,
}
const numbers = {
  it: new Intl.NumberFormat("it-IT"),
  en: new Intl.NumberFormat("en-GB"),
}

/** Movement waits until the card is on the screen. */
function useVisible() {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, set] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver((entries) =>
      set(entries[entries.length - 1].isIntersecting)
    )
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return { ref, visible }
}
/** Logos that scroll past in an endless row. */
export function Tech({ text }: { text: string }) {
  const { ref, visible } = useVisible()
  const names = text
    .split(",")
    .map((n) => n.trim())
    .filter((n) => Object.hasOwn(logos, n))
  return (
    <div
      ref={ref}
      style={{
        width: "100%",
        overflow: "hidden",
        containerType: "inline-size",
      }}
    >
      <div data-tech="" data-seen={visible}>
        {[0, 1].map((copy) => (
          <div key={copy} aria-hidden={copy === 1}>
            {[...new Set(names)].map((n) => {
              const Logo = logos[n as keyof typeof logos]
              return (
                <span key={n} style={{ paddingInline: 14 }} title={n}>
                  <Logo size={30} title={n} />
                </span>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
export function Stats({
  rows,
  italian,
}: {
  rows: { label: string; value: number }[]
  italian: boolean
}) {
  const { ref, visible } = useVisible()
  const [progress, set] = useState(1)
  const elapsed = useRef(0)
  useEffect(() => {
    if (!visible || elapsed.current >= 850) return
    const page = ref.current?.closest<HTMLElement>("[data-motion]")
    // The numbers are already there; counting up is only decoration.
    if (
      page?.dataset.motion === "false" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      // A count that was interrupted before motion was turned off.
      set(1)
      return
    }
    let id = 0,
      last = performance.now()
    function tick(now: number) {
      elapsed.current += Math.max(0, now - last)
      last = now
      const t = Math.min(1, elapsed.current / 850)
      set(1 - (1 - t) ** 3)
      if (t < 1) id = requestAnimationFrame(tick)
    }
    tick(last)
    return () => cancelAnimationFrame(id)
  }, [visible, ref])
  return (
    <div
      ref={ref}
      style={{
        width: "100%",
        display: "grid",
        gridTemplateColumns: "repeat(2,minmax(0,1fr))",
        gap: 8,
      }}
    >
      {rows.map(({ label, value }) => (
        <div
          key={`${label}=${value}`}
          style={{ overflowWrap: "anywhere", fontSize: 12 }}
        >
          <strong
            style={{
              display: "block",
              fontSize: "clamp(20px, 4vw, 36px)",
              fontVariantNumeric: "tabular-nums",
              letterSpacing: "-.04em",
            }}
          >
            {numbers[italian ? "it" : "en"].format(
              Math.round(value * progress)
            )}
          </strong>
          {label}
        </div>
      ))}
    </div>
  )
}
/** Looks up the answers of the author; nothing that is typed ever runs. */
export function Terminal({ text }: { text: string }) {
  const commands = new Map(
    entries(text).map(({ label, value }) => [label, value])
  )
  const help = commands.get("help") ?? ["help", ...commands.keys()].join(", ")
  const [result, set] = useState("")
  return (
    <form
      style={{ fontFamily: "monospace", fontSize: 13, width: "100%" }}
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        const cmd = String(new FormData(form).get("command"))
          .trim()
          .toLowerCase()
        set(commands.get(cmd) ?? help)
        form.reset()
      }}
    >
      <output style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
        {result || help}
      </output>
      <label
        style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}
      >
        ${" "}
        <input
          name="command"
          aria-label="Command"
          autoComplete="off"
          maxLength={32}
          placeholder="help"
          spellCheck={false}
          style={{
            minWidth: 0,
            border: 0,
            borderBottom: "1px solid currentColor",
            padding: "4px 0",
            font: "inherit",
            // Below 16px iPhones zoom in on the field.
            fontSize: 16,
            width: "100%",
            background: "transparent",
            color: "inherit",
          }}
        />
      </label>
    </form>
  )
}
