"use client"

import { useRef, useState } from "react"

/** Shows a QR code of the current page. The QR library loads on first use. */
export function ShareButton({
  title,
  italian,
  classes,
}: {
  title: string
  italian: boolean
  classes: { button: string; dialog: string; qr: string; actions: string }
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const code = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)
  const share = italian ? "Condividi" : "Share"
  const address = () => window.location.origin + window.location.pathname

  const open = async () => {
    setCopied(false)
    dialog.current?.showModal()
    const { default: QRCodeStyling } = await import("qr-code-styling")
    code.current?.replaceChildren()
    new QRCodeStyling({
      type: "svg",
      width: 256,
      height: 256,
      margin: 12,
      // The marker tells scans from other visits in the statistics.
      data: `${address()}?src=qr`,
    }).append(code.current ?? undefined)
  }

  return (
    <>
      <button type="button" className={classes.button} onClick={open}>
        {share}
      </button>
      <dialog ref={dialog} className={classes.dialog} aria-label={share}>
        <div
          ref={code}
          className={classes.qr}
          role="img"
          aria-label={`QR code: ${title}`}
        />
        <div className={classes.actions} style={{ justifyContent: "center" }}>
          <button
            type="button"
            className={classes.button}
            onClick={() =>
              navigator.clipboard.writeText(address()).then(
                () => setCopied(true),
                () => setCopied(false)
              )
            }
          >
            <span aria-live="polite">
              {copied
                ? italian
                  ? "Copiato"
                  : "Copied"
                : italian
                  ? "Copia link"
                  : "Copy link"}
            </span>
          </button>
          <form method="dialog">
            <button type="submit" className={classes.button}>
              {italian ? "Chiudi" : "Close"}
            </button>
          </form>
        </div>
      </dialog>
    </>
  )
}
