"use client"

import { type ReactNode, useEffect, useRef, useState } from "react"
import { copyText } from "@/lib/copy-text"
import type { QrStyle } from "@/lib/qr-config"

const OPEN = "bio-share"

/** Opens the sheet of the same page. It wraps the photo, or a word. */
export function ShareTrigger(props: {
  className?: string
  label?: string
  /** Only an icon, drawn like the social ones. */
  iconOnly?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={props.className}
      aria-label={props.label}
      title={props.iconOnly ? props.label : undefined}
      data-icon-only={props.iconOnly}
      aria-haspopup="dialog"
      onClick={(event) =>
        event.currentTarget
          .closest("main")
          ?.querySelector(`dialog[data-share]`)
          ?.dispatchEvent(new Event(OPEN))
      }
    >
      {props.children}
    </button>
  )
}

export type ShareApp = {
  name: string
  icon: ReactNode
  /** `{url}` and `{text}` stand for the page. */
  href: string
}

type Drawn = { src: string; svg: string; width: number; height: number }

/**
 * The page as something to show to a person or send to one: its QR code, with
 * the photo in the middle, and the usual ways to share. What draws the code
 * loads the first time it opens.
 */
export function ShareSheet({
  title,
  site,
  path,
  photo,
  qr,
  contact,
  apps,
  italian,
  classes,
}: {
  title: string
  /** Canonical origin of this site, when known. */
  site?: string
  /** Address of the page on this site. */
  path: string
  photo: string | null
  qr: QrStyle
  /** Address of the contact card, when there is one. */
  contact: string | null
  apps: ShareApp[]
  italian: boolean
  classes: Record<
    | "dialog"
    | "code"
    | "title"
    | "address"
    | "actions"
    | "main"
    | "button"
    | "apps"
    | "close",
    string
  >
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [origin, setOrigin] = useState<string | null>(site ?? null)
  const [drawn, setDrawn] = useState<Drawn | null>(null)
  const [copied, setCopied] = useState(false)
  const [canShare, setCanShare] = useState(false)
  const url = `${origin ?? ""}${path}`

  useEffect(() => {
    const node = dialog.current
    let lock: WakeLockSentinel | undefined
    const release = () => {
      void lock?.release().catch(() => {})
      lock = undefined
    }
    const open = async () => {
      setCopied(false)
      const resolvedOrigin = site ?? window.location.origin
      setOrigin(resolvedOrigin)
      setCanShare(typeof navigator.share === "function")
      node?.showModal()
      // The screen must not go dark while somebody aims a camera at it.
      navigator.wakeLock?.request("screen").then(
        (sentinel) => {
          if (node?.open) lock = sentinel
          else void sentinel.release()
        },
        () => {}
      )
      const { logoData, svgSource } = await import("@/lib/qr-files")
      const { renderQr } = await import("@/lib/qr-render")
      // The marker tells scans from other visits in the statistics.
      const address = `${resolvedOrigin}${path}?src=qr`
      const draw = (logo: string | null) => {
        const code = renderQr(address, qr, { logo })
        setDrawn({ ...code, src: svgSource(code.svg) })
      }
      // Something to scan at once, and the photo when it has loaded.
      draw(null)
      if (photo) logoData(photo).then(draw, () => {})
    }
    node?.addEventListener(OPEN, open)
    node?.addEventListener("close", release)
    return () => {
      release()
      node?.removeEventListener(OPEN, open)
      node?.removeEventListener("close", release)
    }
  }, [path, photo, qr, site])

  const save = async () => {
    if (!drawn) return
    const { logoData, qrPng, saveFile } = await import("@/lib/qr-files")
    const { renderQr } = await import("@/lib/qr-render")
    // The file leaves the page, so it says whose it is.
    const code = renderQr(
      `${url}?src=qr`,
      { ...qr, frame: "label" },
      { logo: photo && (await logoData(photo).catch(() => null)) }
    )
    saveFile(await qrPng(code, 1200), "qr.png")
  }
  const shown = url.replace(/^https?:\/\//, "").replace(/\/$/, "")
  const fill = (href: string) =>
    href
      .replace("{url}", encodeURIComponent(url))
      .replace("{text}", encodeURIComponent(title))

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape already closes it
    <dialog
      ref={dialog}
      data-share
      className={classes.dialog}
      aria-label={italian ? "Condividi" : "Share"}
      onClick={(event) => {
        // Only the dialog itself reaches the dimmed part around it.
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}
    >
      <div>
        <button
          type="button"
          className={classes.close}
          aria-label={italian ? "Chiudi" : "Close"}
          onClick={() => dialog.current?.close()}
        />
        <div className={classes.code} data-ready={drawn !== null}>
          {drawn && (
            // biome-ignore lint/performance/noImgElement: a drawing made here
            <img
              src={drawn.src}
              width={drawn.width}
              height={drawn.height}
              alt={`QR code: ${title}`}
            />
          )}
        </div>
        <p className={classes.title}>{title}</p>
        <p className={classes.address}>{shown}</p>
        <div className={classes.actions}>
          <button
            type="button"
            className={classes.main}
            onClick={() =>
              copyText(url).then(
                () => setCopied(true),
                () => setCopied(false)
              )
            }
          >
            <span aria-live="polite">
              {copied
                ? italian
                  ? "Link copiato"
                  : "Link copied"
                : italian
                  ? "Copia link"
                  : "Copy link"}
            </span>
          </button>
          {canShare && (
            <button
              type="button"
              className={classes.button}
              onClick={() => navigator.share({ title, url }).catch(() => {})}
            >
              {italian ? "Condividi" : "Share"}
            </button>
          )}
          <button type="button" className={classes.button} onClick={save}>
            {italian ? "Salva QR" : "Save QR"}
          </button>
          {contact && (
            <a className={classes.button} href={contact}>
              {italian ? "Salva contatto" : "Save contact"}
            </a>
          )}
        </div>
        {apps.length > 0 && (
          <ul className={classes.apps}>
            {apps.map(({ name, icon, href }) => (
              <li key={name}>
                <a
                  href={origin === null ? undefined : fill(href)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={name}
                  title={name}
                >
                  {icon}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  )
}
