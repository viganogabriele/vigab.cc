"use client"

import { createContext, type ReactNode, useContext } from "react"
import { hostOf, type SiteUrl } from "@/lib/site-url"

const SiteContext = createContext<SiteUrl | null>(null)
const ExtraDomainsContext = createContext<readonly string[]>([])

/**
 * Gives client components the address of the short links. Only the server knows
 * it, and only at runtime, so a server component must pass it in.
 */
export function DomainProvider({
  site,
  extraDomains = [],
  children,
}: {
  site: SiteUrl
  /** Other domains that open short links too. */
  extraDomains?: readonly string[]
  children: ReactNode
}) {
  return (
    <SiteContext value={site}>
      <ExtraDomainsContext value={extraDomains}>{children}</ExtraDomainsContext>
    </SiteContext>
  )
}

export const useExtraDomains = () => useContext(ExtraDomainsContext)

/** With the protocol, to build addresses: "https://links.example.com". */
export function useSiteUrl(): SiteUrl {
  const site = useContext(SiteContext)
  // Never guess: a wrong address ends up in copied links and printed QR codes.
  if (!site) throw new Error("useSiteUrl needs a DomainProvider with a site")
  return site
}

/** Only the host, for people to read. */
export const useDomain = () => hostOf(useSiteUrl())
