"use client"

import { createContext, type ReactNode, useContext } from "react"

const DomainContext = createContext<string | null>(null)
const ExtraDomainsContext = createContext<readonly string[]>([])

/**
 * Gives client components the domain of the short links. Only the server knows
 * it, and only at runtime, so a server component must pass it in.
 */
export function DomainProvider({
  domain,
  extraDomains = [],
  children,
}: {
  domain: string
  /** Other domains that open short links too. */
  extraDomains?: readonly string[]
  children: ReactNode
}) {
  return (
    <DomainContext value={domain}>
      <ExtraDomainsContext value={extraDomains}>{children}</ExtraDomainsContext>
    </DomainContext>
  )
}

export const useExtraDomains = () => useContext(ExtraDomainsContext)

export function useDomain(): string {
  const domain = useContext(DomainContext)
  // Never guess: a wrong domain ends up in copied links and printed QR codes.
  if (!domain) throw new Error("useDomain needs a DomainProvider with a domain")
  return domain
}
