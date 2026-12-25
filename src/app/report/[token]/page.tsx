import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { OverviewView } from "@/components/overview"
import { insightsService } from "@/lib/insights-service"
import { siteHost, siteUrl } from "@/lib/site"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Report",
  robots: { index: false, follow: false },
  // The address is the key to this page: other sites must not receive it.
  referrer: "no-referrer",
}

/** Read-only numbers for people without an account. */
export default async function ReportPage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const opened = await insightsService.openReport((await params).token)
  if (!opened) notFound()
  const { report, overview } = opened
  return (
    <main className="container mx-auto flex flex-col gap-6 p-4 sm:p-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{report.name}</h1>
        <p className="text-sm text-muted-foreground">
          {report.project ?? `All links of ${siteHost()}`}, last {overview.days}{" "}
          days, until {overview.to}. Anonymous totals, without automated
          requests.
        </p>
      </header>
      <OverviewView overview={overview} site={siteUrl()} />
    </main>
  )
}
