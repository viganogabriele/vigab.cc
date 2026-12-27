import type { Metadata } from "next"
import { connection } from "next/server"
import { env } from "@/env"
import { siteName, siteUrl } from "@/lib/site"
import { siteIcon } from "@/lib/site-url"
import "./globals.css"

// The settings are known only when the server runs, never during the build: a
// page prepared there would keep the wrong name and address.
export async function generateMetadata(): Promise<Metadata> {
  await connection()
  return {
    title: siteName(),
    description: env.SITE_DESCRIPTION ?? null,
    metadataBase: new URL(siteUrl()),
    openGraph: {
      type: "website",
      siteName: siteName(),
      images: siteIcon(180),
    },
    twitter: { card: "summary" },
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  await connection()
  return (
    <html lang="en" className="dark">
      <head>
        {env.SITE_LOGO ? (
          <link rel="icon" sizes="64x64" href={siteIcon(64)} />
        ) : (
          <link rel="icon" href="/favicon.ico" sizes="32x32 48x48 64x64" />
        )}
        <link rel="apple-touch-icon" sizes="180x180" href={siteIcon(180)} />
      </head>
      <body>{children}</body>
    </html>
  )
}
