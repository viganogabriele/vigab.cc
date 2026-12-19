import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import type { BioPagePutInput } from "@/lib/bio-contract"
import { selectVisibleBlocks } from "@/lib/bio-visibility"
import { BioPageView } from "../bio-page-view"
import type { Block } from "./model"

export function Preview({
  page,
  blocks,
}: {
  page: BioPagePutInput
  blocks: Block[]
}) {
  const [width, setWidth] = useState(390)
  const frame = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setScale(Math.min(1, entry.contentRect.width / width))
    )
    if (frame.current) observer.observe(frame.current)
    return () => observer.disconnect()
  }, [width])
  return (
    <section className="min-w-0 space-y-3 lg:sticky lg:top-4">
      <div className="flex items-center justify-center gap-2">
        {[390, 1280].map((w) => (
          <Button
            key={w}
            variant={width === w ? "default" : "outline"}
            aria-pressed={width === w}
            onClick={() => setWidth(w)}
          >
            {w === 390 ? "Mobile" : "Desktop"}
          </Button>
        ))}
      </div>
      <div
        ref={frame}
        className="max-h-[75vh] overflow-x-hidden overflow-y-auto rounded-xl bg-muted"
      >
        <div
          inert
          className="mx-auto origin-top-left"
          style={{ width, transform: `scale(${scale})` }}
        >
          <BioPageView
            page={page}
            blocks={selectVisibleBlocks(
              blocks.map((b) =>
                b.opaque ? { ...b, direct_url: "https://example.invalid" } : b
              ),
              new Date()
            )}
          />
        </div>
      </div>
    </section>
  )
}
