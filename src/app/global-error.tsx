"use client"

import { PageCrash } from "@/components/page-crash"
import "./globals.css"

/** For what `error.tsx` cannot catch: the root layout and the page's head. */
export default function GlobalError({ error }: { error: Error }) {
  return (
    <html lang="en" className="dark">
      <head>
        <title>This page did not load</title>
      </head>
      <body>
        <PageCrash error={error} />
      </body>
    </html>
  )
}
