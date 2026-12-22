import type { CSSProperties } from "react"
import type { BioStyle } from "@/lib/validations"
import styles from "./bio-page-view.module.css"

/** Thin lines that fan out from one curve to another and twist in between. */
const FAN = Array.from({ length: 24 }, (_, i) => {
  const u = i / 23
  const y = (from: number, to: number) => Math.round(from + (to - from) * u)
  return `M0 ${y(360, 470)}C${y(180, 250)} ${y(60, 640)} ${y(420, 380)} ${y(620, -40)} 800 ${y(90, 330)}`
}).join("")

const PLATES = Array.from({ length: 12 }, (_, i) => i)
const SPHERES = [0, 1, 2, 3, 4]

/** What moves behind the page. Only drawn for the backgrounds that need it. */
export function Scene({ background }: { background: BioStyle["background"] }) {
  if (background === "orbs")
    return (
      <>
        <i className={styles.orb} />
        <i className={styles.orb} />
        <i className={styles.orb} />
        <svg
          aria-hidden="true"
          className={styles.fan}
          viewBox="0 0 800 600"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
        >
          <path d={FAN} vectorEffect="non-scaling-stroke" />
        </svg>
      </>
    )
  if (background === "spheres")
    return SPHERES.map((sphere) => <i key={sphere} className={styles.sphere} />)
  if (background === "ring")
    return (
      <span className={styles.stage} data-scene>
        <span className={styles.ring}>
          {PLATES.map((plate) => (
            <i key={plate} style={{ "--plate": plate } as CSSProperties} />
          ))}
        </span>
      </span>
    )
  return null
}
