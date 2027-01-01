import { useQuery } from "@tanstack/react-query"
import { UserRound } from "lucide-react"
import Image from "next/image"
import { withMainPhoto } from "@/lib/bio-photo"
import { isAllowedImageUrl } from "@/lib/validations"
import { SwitchField } from "./fields"
import type { Doc } from "./model"
import { useSettings } from "./page-dialogs"
import { bioQuery } from "./query"

type Page = Doc["page"]

/** The photo of the main page, as the visitors of another page get it. */
export function useMainPhoto(slug: string | null, readUrls: boolean) {
  const other = slug !== null
  const main = useQuery({ ...bioQuery(readUrls), enabled: other })
  const settings = useSettings(null, other && !!main.data)
  const page = main.data?.page
  const loading = main.data === undefined || (!!page && !settings.data)
  const visible =
    page?.is_published && settings.data && !settings.data.has_password
      ? page
      : null
  return {
    photo: visible?.avatar_url ?? null,
    /** Why there is none to show. */
    problem: loading
      ? (main.error ?? settings.error)
        ? "The main page could not be loaded."
        : "Loading…"
      : !page?.is_published
        ? "The main page is not online, so visitors see no photo here."
        : !visible
          ? "The main page has a password, so visitors see no photo here."
          : !visible.avatar_url
            ? "The main page has no photo, so there is none here."
            : null,
    shownPage: (own: Page): Page => (other ? withMainPhoto(own, visible) : own),
  }
}

/** Chooses between the photo of the main page and the one of this page. */
export function MainPhotoField({
  on,
  main: { photo, problem },
  hasOwn,
  onChange,
}: {
  on: boolean
  main: Pick<ReturnType<typeof useMainPhoto>, "photo" | "problem">
  /** There is a photo of this page to go back to. */
  hasOwn: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <div className="space-y-3">
      <SwitchField
        label="Use the photo of the main page"
        hint="With its version without background and its description. It changes here when it changes there."
        checked={on}
        onChange={onChange}
      />
      {on && (
        <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
          <span className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-full bg-muted">
            {photo && isAllowedImageUrl(photo) ? (
              <Image
                src={photo}
                alt=""
                fill
                sizes="56px"
                className="object-cover"
              />
            ) : (
              <UserRound className="size-6 text-muted-foreground" />
            )}
          </span>
          <p className="min-w-0 text-sm">
            {problem ?? "To change it, open the main page."}
            {hasOwn && (
              <span className="block text-xs text-muted-foreground">
                The photo of this page is kept: turn this off to show it again.
              </span>
            )}
          </p>
        </div>
      )}
    </div>
  )
}
