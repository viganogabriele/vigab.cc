"use client"

import { type ReactNode, useState } from "react"

/**
 * Two pictures one over the other, with a line to drag between them. The line
 * is a slider of the browser, so the keyboard and screen readers know it.
 */
export function Compare({
  label,
  classes,
  children,
}: {
  label: string
  classes: { root: string; line: string }
  /** Both pictures: the second one is cut at `--at`. */
  children: ReactNode
}) {
  const [at, setAt] = useState(50)
  return (
    <div className={classes.root} style={{ "--at": `${at}%` } as object}>
      {children}
      <input
        type="range"
        min={0}
        max={100}
        step={0.5}
        value={at}
        aria-label={label}
        aria-valuetext={`${Math.round(at)}%`}
        onChange={(event) => setAt(Number(event.target.value))}
      />
      <span aria-hidden="true" className={classes.line}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
          <path
            d="m9 6-6 6 6 6M15 6l6 6-6 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </div>
  )
}
