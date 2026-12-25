import type { ReactNode } from "react"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { siteName } from "@/lib/site"
import { siteIcon } from "@/lib/site-url"

export function AuthCard({
  children,
  description,
  titleIcon,
}: {
  children: ReactNode
  description: ReactNode
  titleIcon?: ReactNode
}) {
  return (
    <main className="flex min-h-svh items-center justify-center p-4 sm:p-6">
      <Card className="min-w-0 w-full max-w-sm">
        <CardHeader className="min-w-0 justify-items-center text-center">
          {/* biome-ignore lint/performance/noImgElement: already the right size */}
          <img
            src={siteIcon(192)}
            alt=""
            className="size-16 justify-self-center rounded-xl"
          />
          <CardTitle className="flex min-w-0 max-w-full items-center justify-center gap-2 text-2xl">
            {titleIcon}
            <span className="min-w-0 break-words">{siteName()}</span>
          </CardTitle>
          <CardDescription className="w-full min-w-0 break-words">
            {description}
          </CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </main>
  )
}
