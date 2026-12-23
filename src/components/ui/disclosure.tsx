import type * as React from "react"
import { ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"

/** Settings most people never need, one click away. */
function Disclosure({
  title,
  summary,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"details">, "title"> & {
  title: string
  /** What is set inside, readable while it is closed. */
  summary?: React.ReactNode
}) {
  return (
    <details data-slot="disclosure" {...props}>
      <summary className="hover:bg-accent focus-visible:ring-ring/50 -mx-2 flex h-9 cursor-pointer list-none items-center gap-2 rounded-md px-2 text-sm font-medium transition-colors outline-none select-none focus-visible:ring-[3px] [&::-webkit-details-marker]:hidden">
        <span className="shrink-0">{title}</span>
        <span className="text-muted-foreground ml-auto flex min-w-0 items-center gap-1.5 truncate text-xs font-normal">
          {summary}
        </span>
        <ChevronDown className="text-muted-foreground size-4 shrink-0 transition-transform [[open]>summary>&]:rotate-180" />
      </summary>
      <div className={cn("pt-2 pb-1", className)}>{children}</div>
    </details>
  )
}

export { Disclosure }
