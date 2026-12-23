import Image from "next/image"
import type { CSSProperties, ReactNode } from "react"
import type { BIO_OBJECTS } from "@/lib/validations"
import styles from "./bio-page-view.module.css"
import { PICTURE_SIZES } from "./pictures"

type Shape = (typeof BIO_OBJECTS)[number]

/** Copies of one outline, one behind the other: together they are thick. */
const LAYERS = [1, 2, 3, 4, 5, 6]
/** A coin is round all the way, so its edge needs them closer. */
const COIN_LAYERS = Array.from({ length: 14 }, (_, i) => i + 1)
const SIDES = [0, 1, 2, 3]
/** The prints of a stack, the ones behind first. */
const PRINTS = [-1, 1, 0]
const MERIDIANS = [0, 1, 2, 3, 4, 5]
/** Circles of latitude: how high each is, and how large that makes it. */
const LATITUDES = [-0.66, 0, 0.66].map((lat) => ({
  lat,
  size: Math.sqrt(1 - lat * lat),
}))

/**
 * A screen, a phone, a cube or another thing in 3D, drawn by the stylesheet alone.
 * It shows the picture of the card, or its icon when there is none.
 */
export function CardObject({
  shape,
  extra,
  picture,
  playable,
  children,
}: {
  shape: Shape
  extra?: (string | undefined)[]
  picture: string | null
  /** Shows that pressing the card plays something. */
  playable: boolean
  /** Shown where the picture would be. */
  children: ReactNode
}) {
  const face = picture ? (
    <Image src={picture} alt="" fill sizes={PICTURE_SIZES.object} />
  ) : (
    children
  )
  return (
    <span
      aria-hidden="true"
      className={styles.object}
      data-shape={shape}
      data-pictured={picture ? true : undefined}
    >
      <span className={styles.solid}>
        <span className={styles.turn}>
          <Body extra={extra} shape={shape} face={face} playable={playable} />
        </span>
      </span>
    </span>
  )
}

function Body({
  shape,
  extra,
  face,
  playable,
}: {
  shape: Shape
  extra?: (string | undefined)[]
  face: ReactNode
  playable: boolean
}) {
  if (shape === "cube")
    return (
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
    )
  const front = (
    <span className={styles.face}>
      {face}
      {playable && shape !== "record" && <span className={styles.play} />}
    </span>
  )
  if (shape === "stack")
    return PRINTS.map((side) => (
      <span
        key={side}
        className={styles.face}
        style={{ "--side": side } as CSSProperties}
      >
        {side && extra?.[side < 0 ? 0 : 1] ? (
          <Image
            src={extra[side < 0 ? 0 : 1] ?? ""}
            alt=""
            fill
            sizes={PICTURE_SIZES.print}
          />
        ) : (
          face
        )}
        {playable && side === 0 && <span className={styles.play} />}
      </span>
    ))
  if (shape === "globe")
    return (
      <>
        <span className={styles.rings}>
          {MERIDIANS.map((ring) => (
            <i key={ring} style={{ "--ring": ring } as CSSProperties} />
          ))}
          {LATITUDES.map(({ lat, size }) => (
            <b
              key={lat}
              style={{ "--lat": lat, "--size": size } as CSSProperties}
            />
          ))}
        </span>
        {front}
      </>
    )
  if (shape === "laptop")
    return (
      <>
        <span className={styles.deck} />
        {front}
      </>
    )
  return (
    <>
      {(shape === "coin" ? COIN_LAYERS : LAYERS).map((layer) => (
        <i key={layer} style={{ "--layer": layer } as CSSProperties} />
      ))}
      {front}
      {shape === "coin" && (
        <span className={`${styles.face} ${styles.back}`}>{face}</span>
      )}
    </>
  )
}
