import Image from "next/image"
import type { CSSProperties, ReactNode } from "react"
import type { BIO_OBJECTS } from "@/lib/validations"
import styles from "./bio-page-view.module.css"

type Shape = (typeof BIO_OBJECTS)[number]

/** Copies of one outline, one behind the other: together they are thick. */
const LAYERS = [1, 2, 3, 4, 5, 6]
const SIDES = [0, 1, 2, 3]

/**
 * A screen, a phone, a cube or a record in 3D, drawn by the stylesheet alone.
 * It shows the picture of the card, or its icon when there is none.
 */
export function CardObject({
  shape,
  picture,
  playable,
  children,
}: {
  shape: Shape
  picture: string | null
  /** Shows that pressing the card plays something. */
  playable: boolean
  /** Shown where the picture would be. */
  children: ReactNode
}) {
  const face = picture ? (
    <Image src={picture} alt="" fill sizes="(min-width: 640px) 420px, 60vw" />
  ) : (
    children
  )
  return (
    <span aria-hidden="true" className={styles.object} data-shape={shape}>
      <span className={styles.solid}>
        <span className={styles.turn}>
          {shape === "cube" ? (
            <>
              {SIDES.map((side) => (
                <span
                  key={side}
                  className={styles.face}
                  style={{ "--side": side } as CSSProperties}
                >
                  {face}
                </span>
              ))}
              <span className={styles.lid} />
              <span className={styles.lid} />
            </>
          ) : (
            <>
              {LAYERS.map((layer) => (
                <i key={layer} style={{ "--layer": layer } as CSSProperties} />
              ))}
              <span className={styles.face}>
                {face}
                {playable && shape !== "record" && (
                  <span className={styles.play} />
                )}
              </span>
            </>
          )}
        </span>
      </span>
    </span>
  )
}
