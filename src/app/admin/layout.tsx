import type { Metadata } from "next"
import { DomainProvider } from "@/components/domain-provider"
import { QueryProvider } from "@/components/query-provider"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { env } from "@/env"
import { extraDomains } from "@/lib/domains"

export const metadata: Metadata = {
  manifest: "/admin/manifest.webmanifest",
  robots: { index: false },
}

export default function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <DomainProvider domain={env.DOMAIN} extraDomains={extraDomains()}>
      <QueryProvider>
        <TooltipProvider>
          {children}
          <Toaster />
        </TooltipProvider>
      </QueryProvider>
    </DomainProvider>
  )
}
