import type { Metadata } from "next"
import { DomainProvider } from "@/components/domain-provider"
import { QueryProvider } from "@/components/query-provider"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { extraDomains } from "@/lib/domains"
import { siteUrl } from "@/lib/site"

export const metadata: Metadata = {
  manifest: "/admin/manifest.webmanifest",
  robots: { index: false },
}

export default function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <DomainProvider site={siteUrl()} extraDomains={extraDomains()}>
      <QueryProvider>
        <TooltipProvider>
          {children}
          <Toaster />
        </TooltipProvider>
      </QueryProvider>
    </DomainProvider>
  )
}
