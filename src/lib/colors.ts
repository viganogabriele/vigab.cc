function luminance(color: string) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = Number.parseInt(color.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export const isDarker = (a: string, b: string) => luminance(a) < luminance(b)

export function contrast(a: string, b: string) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

/** Black or white, whichever is easier to read on `color`. */
export const inkOn = (color: string) =>
  contrast(color, "#ffffff") >= contrast(color, "#111318")
    ? "#ffffff"
    : "#111318"

/** The same color, as much darker as it takes to be scanned on white. */
export function darkEnough(color: string, minimum = 4.5): string {
  let result = color
  for (let i = 0; i < 20 && contrast(result, "#ffffff") < minimum; i++)
    result = `#${[1, 3, 5]
      .map((start) =>
        Math.round(Number.parseInt(result.slice(start, start + 2), 16) * 0.88)
          .toString(16)
          .padStart(2, "0")
      )
      .join("")}`
  return result
}
