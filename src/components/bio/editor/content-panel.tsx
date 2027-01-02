import { useQuery } from "@tanstack/react-query"
import { ChevronRight, EyeOff, Plus, UserRound } from "lucide-react"
import Image from "next/image"
import { Button } from "@/components/ui/button"
import { Disclosure } from "@/components/ui/disclosure"
import { type BioPagePutInput, bioContract } from "@/lib/bio-contract"
import { cn } from "@/lib/utils"
import { isAllowedImageUrl } from "@/lib/validations"
import type { Placement } from "./add-dialog"
import { request } from "./api"
import { Extras } from "./extras"
import { BlockGlyph } from "./fields"
import { blockProblem } from "./model"
import { Order } from "./order"

/** Mirrors the page from top to bottom: you, your icons, then the cards. */
export function ContentPanel({
  slug,
  page,
  blocks,
  add,
  editProfile,
  update,
  ...order
}: Omit<React.ComponentProps<typeof Order>, "counts" | "id"> & {
  slug: string | null
  page: BioPagePutInput
  add: (placement: Placement) => void
  editProfile: () => void
  update: React.ComponentProps<typeof Extras>["update"]
}) {
  const clicks = useQuery({
    queryKey: ["bio-block-clicks"],
    queryFn: async () =>
      bioContract.blockClicks.responses[200].parse(
        await request("bio/block-clicks")
      ),
  })
  const icons = blocks.filter((b) => b.block_type === "social")
  const cards = blocks.filter((b) => b.block_type !== "social")
  const shown = cards.filter((b) => b.is_active)
  const hidden = cards.filter((b) => !b.is_active)

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-input/10">
        <button
          type="button"
          className="flex w-full items-center gap-3 rounded-lg p-3 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onClick={editProfile}
        >
          <span className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-full bg-muted">
            {page.avatar_url && isAllowedImageUrl(page.avatar_url) ? (
              <Image
                src={page.avatar_url}
                alt=""
                fill
                sizes="56px"
                className="object-cover"
              />
            ) : (
              <UserRound className="size-6 text-muted-foreground" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">
              {page.display_name || "Your name"}
            </span>
            <span className="block truncate text-sm text-muted-foreground">
              {page.bio || "Add a photo and a short bio"}
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
        </button>
        <div className="flex flex-wrap items-center gap-2 border-t p-3">
          {icons.map((b) => (
            <button
              key={b.key}
              type="button"
              aria-label={`Edit ${b.title || "icon"}${b.is_active ? "" : " (hidden)"}`}
              title={[
                b.title,
                !b.is_active && "Hidden",
                b.id &&
                  clicks.data?.[b.id] !== undefined &&
                  `${clicks.data[b.id]} clicks in 30 days`,
              ]
                .filter(Boolean)
                .join(", ")}
              className={cn(
                "relative grid size-9 place-items-center rounded-md bg-muted outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50",
                !b.is_active && "text-muted-foreground/60",
                blockProblem(b) && "ring-1 ring-amber-300"
              )}
              onClick={() => order.edit(b)}
            >
              {b.icon_key ? (
                <BlockGlyph name={b.icon_key} />
              ) : (
                <span className="text-xs">{b.title.slice(0, 2) || "?"}</span>
              )}
              {!b.is_active && (
                <span className="absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full border bg-card text-muted-foreground">
                  <EyeOff className="size-2.5" />
                </span>
              )}
            </button>
          ))}
          <Button
            type="button"
            variant="outline"
            size={icons.length ? "icon" : "default"}
            className="border-dashed"
            aria-label="Add an icon under your name"
            onClick={() => add("social")}
          >
            <Plus /> {!icons.length && "Social icons"}
          </Button>
        </div>
      </div>

      <Button type="button" className="w-full" onClick={() => add("link")}>
        <Plus /> Add to your page
      </Button>

      {shown.length > 0 && (
        <Order {...order} id="bio-blocks" blocks={shown} counts={clicks.data} />
      )}
      {hidden.length > 0 && (
        // Its header usually sticks out, which this scrolling list would cut.
        <div className="[&_summary]:mx-0">
          <Disclosure
            title={`Hidden from the page (${hidden.length})`}
            className="space-y-3"
          >
            <p className="text-xs text-muted-foreground">
              Visitors do not see these. Press the eye to put one back.
            </p>
            <Order
              {...order}
              id="bio-hidden"
              blocks={hidden}
              counts={clicks.data}
            />
          </Disclosure>
        </div>
      )}
      {!cards.length && (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          Your page has no cards yet. Press the button above and paste your
          first link: the icon and the title are filled in for you.
        </p>
      )}
      <div className="[&_summary]:mx-0">
        <Extras slug={slug} page={page} update={update} />
      </div>
      {clicks.error && (
        <p className="text-xs text-muted-foreground">
          Click counts are not available: {clicks.error.message}
        </p>
      )}
    </div>
  )
}
