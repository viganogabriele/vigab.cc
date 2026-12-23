import { useId } from "react"
import type { QrStyle } from "@/lib/qr-config"
import { renderQr } from "@/lib/qr-render"

/** A QR code drawn with the page: on the public one it needs no script. */
export function QrDrawing({
  address,
  look,
  photo,
  label,
  className,
}: {
  address: string
  look: QrStyle
  /** Shown in the middle. */
  photo: string | null
  label: string
  className: string
}) {
  const scope = useId()
  const { svg } = renderQr(address, look, { logo: photo, label, scope })
  return (
    <div
      className={className}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: drawn by renderQr, which escapes every text
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
