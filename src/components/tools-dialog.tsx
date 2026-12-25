"use client"

import { Bookmark, Copy } from "lucide-react"
import { useCallback } from "react"
import { copyToClipboard } from "@/lib/clipboard"
import { PROJECT } from "@/lib/project"
import { useDomain, useSiteUrl } from "./domain-provider"
import { IconButton } from "./icon-button"
import { Button } from "./ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"

const TOOLS = `${PROJECT.repository}/tree/main/tools`

function Snippet({ code, label }: { code: string; label: string }) {
  return (
    <div className="flex items-start gap-2 rounded-md bg-muted/60 p-2">
      <pre className="min-w-0 flex-1 overflow-x-auto py-1 font-mono text-xs">
        {code}
      </pre>
      <IconButton label={label} onClick={() => copyToClipboard(code)}>
        <Copy />
      </IconButton>
    </div>
  )
}

/** Ways to make a link without opening the dashboard first. */
export function ToolsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const domain = useDomain()
  const site = useSiteUrl()
  const bookmarklet = `javascript:(()=>{open("${site}/admin?new="+encodeURIComponent(location.href),"_blank","width=620,height=760")})()`
  // React refuses to write such an address itself; here it is the point.
  const link = useCallback(
    (element: HTMLAnchorElement | null) => {
      if (!element) return
      element.setAttribute("href", bookmarklet)
      element.onclick = (event) => event.preventDefault()
    },
    [bookmarklet]
  )
  const curl = `curl ${site}/api/urls \\
  -H "Authorization: Bearer lnk_…" \\
  -H "Content-Type: application/json" \\
  -d '{"url":"https://example.com","shortCode":"promo"}'`
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Shorten from anywhere</DialogTitle>
          <DialogDescription>
            Make a link from the page you are reading, your phone or a terminal.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-col gap-5 text-sm">
          <section className="flex flex-col gap-2">
            <h3 className="font-medium">In any browser</h3>
            <p className="text-muted-foreground">
              Drag this button to the bookmarks bar. Press it on a page to
              shorten that page.
            </p>
            <Button
              asChild
              variant="outline"
              className="cursor-grab self-start"
            >
              <a ref={link} draggable href="#bookmark">
                <Bookmark />
                Shorten with {domain}
              </a>
            </Button>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="font-medium">On your phone</h3>
            <p className="text-muted-foreground">
              Android: open this dashboard in Chrome, choose “Add to Home
              screen”, and it appears among the apps you can share to. iPhone:
              the folder below explains the Shortcut that does the same.
            </p>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="font-medium">From scripts</h3>
            <p className="text-muted-foreground">
              Create a token under “API tokens” first.
            </p>
            <Snippet code={curl} label="Copy the command" />
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="font-medium">Extension, Raycast and command line</h3>
            <p className="text-muted-foreground">
              All of them are in the{" "}
              <a
                href={TOOLS}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                tools folder of the repository
              </a>
              , ready to install.
            </p>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="font-medium">In a README</h3>
            <p className="text-muted-foreground">
              A badge that shows the short address and opens it.
            </p>
            <Snippet
              code={`[![link](${site}/badge/promo)](${site}/promo)`}
              label="Copy the badge"
            />
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
