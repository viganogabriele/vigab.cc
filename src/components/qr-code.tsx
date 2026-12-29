"use client"

import { useEffect, useState } from "react"
import type { QrStyle } from "@/lib/qr-config"
import { logoData, svgSource } from "@/lib/qr-files"
import { renderQr } from "@/lib/qr-render"
import { cn } from "@/lib/utils"

/** A checkerboard, so a transparent background can be told from a white one. */
const CHECKS =
  "bg-[repeating-conic-gradient(#d4d4d8_0_25%,#fafafa_0_50%)] bg-size-[16px_16px]"

/** Draws a QR code as large as its box, whatever its shape. */
export function QrCode({
  url,
  style,
  label,
  className,
}: {
  url: string
  style: QrStyle
  label: string
  className?: string
}) {
  const [logo, setLogo] = useState<{ name: string; data: string | null }>()
  const { logo: name } = style
  useEffect(() => {
    if (!name) return
    let current = true
    logoData(name).then(
      (data) => current && setLogo({ name, data }),
      () => current && setLogo({ name, data: null })
    )
    return () => {
      current = false
    }
  }, [name])
  const loaded = name && logo?.name === name ? logo.data : null
  let svg: string | null = null
  try {
    svg = renderQr(url, style, { logo: loaded }).svg
  } catch {
    svg = null
  }
  if (!svg) {
    return (
      <div
        role="alert"
        className={cn(
          "flex size-full items-center justify-center rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground",
          className
        )}
      >
        Too much text for a QR code. Shorten it to fit.
      </div>
    )
  }
  return (
    // biome-ignore lint/performance/noImgElement: drawn here, nothing to load
    <img
      src={svgSource(svg)}
      alt={label}
      className={cn(
        "size-full rounded-md object-contain",
        !style.background && CHECKS,
        className
      )}
    />
  )
}
