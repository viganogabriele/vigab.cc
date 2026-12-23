import { usePresets } from "@/hooks/platform"
import type { BioPagePutInput } from "@/lib/bio-contract"
import {
  isScannable,
  QR_LOOKS,
  type QrStyle,
  qrStyleSchema,
} from "@/lib/qr-config"
import { svgSource } from "@/lib/qr-files"
import { renderQr } from "@/lib/qr-render"
import type { BioBlockExtra } from "@/lib/validations"
import { resolveBioLook } from "../bio-presentation"
import { accentOf, cardQrStyle, pageQrStyle } from "../page-qr"
import { Choice, SwitchField } from "./fields"
import type { Block } from "./model"

const same = (a: QrStyle, b: QrStyle) => JSON.stringify(a) === JSON.stringify(b)

/** The looks of QR studio, also the saved ones, for the code of a card. */
export function QrFields({
  block,
  page,
  set,
}: {
  block: Block
  page: BioPagePutInput
  set: (change: BioBlockExtra) => void
}) {
  const { data: presets = [] } = usePresets()
  const { vars, attributes } = resolveBioLook(page, "dark")
  const pageStyle = pageQrStyle({
    accent: accentOf(vars),
    corners: attributes["data-corners"],
    dots: page.style.qr,
    name: page.display_name,
  })
  const chosen = block.extra?.qr_style ?? "page"
  const looks: {
    value: string
    label: string
    look: NonNullable<BioBlockExtra["qr_style"]>
  }[] = [
    { value: "page", label: "Page", look: "page" },
    ...Object.keys(QR_LOOKS).map((label) => {
      const value = label.toLowerCase()
      return { value, label, look: value }
    }),
    ...presets.flatMap(({ kind, name, data }) => {
      const look = kind === "qr" ? qrStyleSchema.safeParse(data) : null
      return look?.success &&
        isScannable({ ...look.data, background: "#ffffff" })
        ? [{ value: `saved ${name}`, label: name, look: look.data }]
        : []
    }),
  ]
  const saved =
    typeof chosen === "object" &&
    looks.find(({ look }) => typeof look === "object" && same(look, chosen))
  // It was deleted from QR studio, or written by an assistant.
  if (typeof chosen === "object" && !saved)
    looks.push({ value: "custom", label: "Custom", look: chosen })
  return (
    <>
      <Choice
        label="Look of the code"
        columns={5}
        value={
          typeof chosen === "string" ? chosen : saved ? saved.value : "custom"
        }
        options={looks.map(({ value, label, look }) => ({
          value,
          label,
          art: (
            // biome-ignore lint/performance/noImgElement: drawn here, nothing to load
            <img
              alt=""
              className="aspect-square w-full max-w-16 rounded-sm"
              src={svgSource(
                renderQr("vigab", cardQrStyle(look, pageStyle)).svg
              )}
            />
          ),
        }))}
        onChange={(value) => {
          const look = looks.find((option) => option.value === value)?.look
          set({ qr_style: look === "page" ? undefined : look })
        }}
      />
      <SwitchField
        label="Your photo in the middle"
        hint={
          page.avatar_url
            ? "The code gets smaller squares, to stay easy to scan."
            : "Add a photo to your profile first."
        }
        checked={!!block.extra?.qr_photo}
        onChange={(qr_photo) => set({ qr_photo })}
      />
    </>
  )
}
