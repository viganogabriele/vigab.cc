import { useQueryClient } from "@tanstack/react-query"
import { Copy, ExternalLink } from "lucide-react"
import { useDomain } from "@/components/domain-provider"
import { Button } from "@/components/ui/button"
import { useAction } from "@/hooks/use-action"
import { BioPageSettings } from "@/lib/bio-contract"
import { copyToClipboard } from "@/lib/clipboard"
import { request } from "./api"
import { SwitchField } from "./fields"
import type { Doc } from "./model"
import { settingsKey, useSettings } from "./page-dialogs"

/**
 * Whether the main page gives its photo without background to anyone. Like the
 * other settings it applies at once, so no draft or old version turns it on.
 */
export function PublicCutout({
  cutout,
  saved,
}: {
  /** The one in the editor, maybe not saved yet. */
  cutout: string | null
  saved: { doc: Doc; revision: string | null }
}) {
  const client = useQueryClient()
  const domain = useDomain()
  const exists = saved.revision !== null
  const { data: settings } = useSettings(null, exists)
  const [busy, run] = useAction()
  const on = !!settings?.cutout_public
  // Without a photo it can still be turned off, before another one is added.
  if (!cutout && !on) return null

  const address = `${domain}/avatar-png`
  const missing = !saved.doc.page.is_published
    ? "It works once the page is online."
    : settings?.has_password
      ? "It does not work while the page has a password."
      : !saved.doc.page.avatar_cutout_url
        ? "It works once a photo without background is saved."
        : saved.doc.page.avatar_cutout_url !== cutout
          ? "It gives the saved photo until you save this change."
          : null

  return (
    <div className="space-y-2">
      <SwitchField
        label="Let anyone download it"
        hint={
          exists
            ? "The photo without background gets a fixed public address, as a PNG. Applies at once."
            : "Save the page first."
        }
        checked={on}
        disabled={!settings || busy}
        onChange={(cutout_public) =>
          void run(
            async () => {
              client.setQueryData(
                settingsKey(null),
                BioPageSettings.parse(
                  await request("bio/settings", "PATCH", { cutout_public })
                )
              )
            },
            cutout_public
              ? "The address is open"
              : "The address closes within a few minutes"
          )
        }
      />
      {on && (
        <>
          <div className="flex items-center gap-2 rounded-md border bg-muted/40 py-1 pr-1 pl-3">
            <span className="min-w-0 flex-1 truncate text-sm" title={address}>
              {address}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Copy the address of the photo"
              title="Copy"
              onClick={() => copyToClipboard(`https://${address}`)}
            >
              <Copy />
            </Button>
            <Button variant="ghost" size="icon" asChild>
              <a
                href="/avatar-png"
                target="_blank"
                rel="noopener"
                aria-label="Open the photo"
                title="Open"
              >
                <ExternalLink />
              </a>
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {missing ?? "Add ?download to the address to save it as a file."}
          </p>
        </>
      )}
    </div>
  )
}
