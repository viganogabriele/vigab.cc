import type { CSSProperties } from "react"
import type { BioStyle } from "@/lib/validations"
import styles from "./bio-page-view.module.css"

/** The curves behind the pages of PoliNetwork, the faintest first. */
const LOOPER = [
  "M125 1261c34 45 143 121 305 62 203-74 282-269 463-371 134-75 493-187 700-63",
  "M92 1166c29 48 129 135 297 93 210-52 308-238 499-320 141-60 510-135 703 10",
  "M66 1070c24 51 114 148 286 124 214-30 332-205 530-266 146-45 522-81 698 84",
  "M49 974c18 53 98 159 271 153 216-7 351-169 555-210 150-30 527-26 685 156",
  "M40 878c13 55 81 168 254 180 216 15 367-132 574-150 153-14 527 30 665 227",
  "M40 783c7 56 63 176 233 206 213 38 379-92 586-90 153 2 521 85 638 295",
  "M47 691c1 57 44 182 210 229 208 60 386-52 593-28 152 18 509 139 603 360",
  "M63 601c-5 56 25 185 185 250 200 81 390-12 592 34 150 34 492 191 562 422",
  "M85 516c-11 55 6 187 158 268 191 102 389 29 585 96 145 49 469 241 515 478",
  "M115 434c-17 54-14 186 129 283 179 121 384 70 572 157C955 938 1258 1163 1279 1403",
  "M151 358c-22 52-33 184 99 295 165 139 374 109 553 216C934 947 1211 1203 1207 1444",
  "M192 288c-27 49-52 179 68 304 150 156 361 148 527 272 123 92 372 375 342 614",
  "M239 225c-32 46-71 173 36 309 133 170 343 185 496 326C883 964 1101 1271 1047 1506",
  "M291 168c-37 43-89 165 3 311 114 183 322 220 459 376 101 115 286 444 207 672",
  "M346 119c-41 39-105 154-30 310 95 194 297 252 417 422 88 125 238 471 136 690",
  "M404 77c-45 34-121 143-62 305 74 203 269 282 371 463 75 134 187 493 63 700",
  "M464 44c-48 29-135 129-93 297 52 210 238 308 320 499 60 141 135 510-10 703",
  "M526 18c-51 24-148 114-124 286 30 214 205 332 266 530 45 146 81 522-84 698",
  "M588 1c-53 18-159 98-153 271 7 216 169 351 210 555 30 150 26 527-156 685",
]

const PLATES = Array.from({ length: 12 }, (_, i) => i)
const SPHERES = [0, 1, 2, 3, 4]
const THREE = [0, 1, 2]
const FACETS = [0, 1, 2, 3, 4, 5, 6, 7]

/** What moves behind the page. Only drawn for the backgrounds that need it. */
export function Scene({ background }: { background: BioStyle["background"] }) {
  if (background === "corona")
    return (
      <span className={styles.stage} data-scene>
        <i className={styles.corona} />
      </span>
    )
  if (background === "waves" || background === "equalizer")
    return (
      <span
        className={background === "waves" ? styles.waves : styles.equalizer}
      >
        {(background === "waves" ? SPHERES : PLATES).map((step) => (
          <i
            key={step}
            style={
              {
                "--step": step,
                "--level":
                  background === "equalizer"
                    ? (((step * 7) % 11) + 4) / 15
                    : undefined,
              } as CSSProperties
            }
          />
        ))}
      </span>
    )
  if (
    background === "cubes" ||
    background === "records" ||
    background === "coil"
  )
    return (
      <span className={styles.stage} data-scene>
        {background === "coil" ? (
          <span className={styles.coil}>
            {PLATES.map((step) => (
              <i key={step} style={{ "--step": step } as CSSProperties} />
            ))}
          </span>
        ) : background === "cubes" ? (
          [0, 1, 2].map((cube) => (
            <span className={styles.cube} key={cube}>
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          ))
        ) : (
          <>
            <i className={styles.backdropRecord} />
            <i className={styles.backdropRecord} />
          </>
        )}
      </span>
    )
  if (background === "tunnel" || background === "orbit")
    return (
      <span className={styles.stage} data-scene>
        {background === "tunnel" ? (
          <span className={styles.tunnel}>
            {PLATES.map((step) => (
              <i key={step} style={{ "--step": step } as CSSProperties} />
            ))}
          </span>
        ) : (
          <span className={styles.orbit}>
            <b />
            {THREE.map((ring) => (
              <span key={ring} style={{ "--ring": ring } as CSSProperties}>
                <u />
              </span>
            ))}
          </span>
        )}
      </span>
    )
  if (background === "meteors")
    return (
      <span className={styles.meteors}>
        <u />
        {PLATES.map((step) => (
          <i key={step} style={{ "--step": step } as CSSProperties} />
        ))}
      </span>
    )
  if (background === "lava")
    return (
      <span className={styles.lava}>
        {PLATES.slice(0, 7).map((step) => (
          <i key={step} style={{ "--step": step } as CSSProperties} />
        ))}
      </span>
    )
  if (background === "crystals")
    return (
      <span className={styles.stage} data-scene>
        {SPHERES.map((gem) => (
          <span key={gem} className={styles.crystal}>
            <span>
              {FACETS.map((facet) => (
                <i
                  key={facet}
                  data-below={facet > 3 || undefined}
                  style={{ "--side": facet % 4 } as CSSProperties}
                />
              ))}
            </span>
          </span>
        ))}
      </span>
    )
  if (background === "stars")
    return (
      <span className={styles.starfield}>
        {THREE.map((step) => (
          <i key={step} style={{ "--step": step } as CSSProperties} />
        ))}
      </span>
    )
  if (background === "orbs")
    return (
      <>
        <i className={styles.orb} />
        <i className={styles.orb} />
        <i className={styles.orb} />
        <svg
          aria-hidden="true"
          className={styles.looper}
          viewBox="0 0 1610 1562"
          fill="none"
        >
          {LOOPER.map((d, i) => (
            <path key={d} d={d} opacity={(i + 1) / LOOPER.length} />
          ))}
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
