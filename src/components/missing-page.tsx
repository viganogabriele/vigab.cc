"use client"

import { useSyncExternalStore } from "react"
import {
  MISSING_STYLE,
  type MissingLanguage,
  missingHtml,
} from "@/lib/missing-page"

const never = () => () => {}

/**
 * The 404 of the pages. The language is read in the browser: reading it from
 * the request here, in a part of every route, would stop Next.js from
 * preparing any page ahead.
 */
export function MissingPage({ domain }: { domain: string }) {
  const language = useSyncExternalStore<MissingLanguage>(
    never,
    () => (navigator.language.startsWith("it") ? "it" : "en"),
    () => "en"
  )
  return (
    <>
      <style>{MISSING_STYLE}</style>
      <main
        lang={language}
        className="missing"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: our own words and domain
        dangerouslySetInnerHTML={{ __html: missingHtml(language, domain) }}
      />
    </>
  )
}
