"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import { isInterrupted, mayReload } from "@/lib/page-recovery"
import { siteIcon } from "@/lib/site-url"

const words = {
  it: {
    title: "La pagina non si è caricata",
    text: "Qualcosa si è interrotto. Di solito basta riprovare.",
    retry: "Riprova",
    home: "Vai alla pagina principale",
  },
  en: {
    title: "This page did not load",
    text: "Something stopped halfway. Trying again usually fixes it.",
    retry: "Try again",
    home: "Go to the main page",
  },
}

/** After this long, a reload that has not started is not going to. */
const RELOAD_MS = 4000

const never = () => () => {}

/**
 * Takes the place of a page that crashed. When only the connection was lost it
 * loads the page again by itself, once, and nobody has to read this.
 */
export function PageCrash({ error }: { error: Error }) {
  // Blank at first when it may reload: the words would only flash.
  const [shown, setShown] = useState(() => !isInterrupted(error))
  const italian = useSyncExternalStore(
    never,
    () => navigator.language.startsWith("it"),
    () => false
  )
  useEffect(() => {
    if (!isInterrupted(error)) return
    if (!navigator.onLine || !mayReload(() => sessionStorage)) {
      setShown(true)
      return
    }
    window.location.reload()
    const timer = setTimeout(() => setShown(true), RELOAD_MS)
    return () => clearTimeout(timer)
  }, [error])

  const t = words[italian ? "it" : "en"]
  return (
    <main
      lang={italian ? "it" : "en"}
      className="grid min-h-svh place-items-center bg-neutral-950 p-6 text-neutral-50"
    >
      {shown && (
        <div role="alert" className="grid w-full max-w-xs gap-4 text-center">
          {/* biome-ignore lint/performance/noImgElement: must work when the rest does not */}
          <img
            src={siteIcon(192)}
            alt=""
            width={56}
            height={56}
            className="mx-auto rounded-xl"
          />
          <h1 className="text-xl font-semibold">{t.title}</h1>
          <p className="text-sm text-neutral-300">{t.text}</p>
          {/* Both load the page again: the copy that Next.js keeps is broken. */}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-12 rounded-xl bg-white font-semibold text-neutral-950"
          >
            {t.retry}
          </button>
          <a
            href="/"
            className="grid h-12 place-items-center rounded-xl border border-white/20 font-semibold"
          >
            {t.home}
          </a>
        </div>
      )}
    </main>
  )
}
