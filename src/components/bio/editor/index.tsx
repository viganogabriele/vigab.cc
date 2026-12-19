"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import { z } from "zod"
import type { DashboardProps } from "@/components/dashboard"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useUrls } from "@/hooks/urls"
import {
  type BioPagePutInput,
  BioPageWithBlocksResponse,
} from "@/lib/bio-contract"
import { BIO_ICON_KEYS } from "@/lib/bio-icon-keys"
import { URLRecord } from "@/lib/schemas"
import { bioPageSchema } from "@/lib/validations"
import {
  type Block,
  blockBody,
  emptyBlock,
  linkedIds,
  normalize,
  pageBody,
  reorder,
} from "./model"
import { Order } from "./order"
import { Preview } from "./preview"

async function request(path: string, method = "GET", body?: unknown) {
  const response = await fetch(`/api/${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (response.status === 404 && method === "GET" && path === "bio/page")
    return null
  const data = await response.json().catch(() => null)
  if (!response.ok)
    throw Error(
      data?.error ??
        data?.message ??
        data?.bodyErrors?.issues?.[0]?.message ??
        response.statusText
    )
  return data
}
function Picker({ select }: { select: (b: Partial<Block>) => void }) {
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const { urls, pagination } = useUrls({ search, page, limit: 10 })
  return (
    <div className="space-y-2">
      <Input
        aria-label="Search short links"
        placeholder="Search short links"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value)
          setPage(1)
        }}
      />
      {urls.map((u) => (
        <button
          type="button"
          className="block truncate w-full text-left hover:underline"
          key={u.id}
          onClick={() =>
            select({
              url_id: u.id,
              short_code: u.short_code,
              direct_url: null,
              opaque: false,
            })
          }
        >
          /{u.short_code} · {u.original_url}
        </button>
      ))}
      <Button disabled={page === 1} onClick={() => setPage(page - 1)}>
        Previous
      </Button>{" "}
      <Button
        disabled={page >= (pagination?.totalPages ?? 1)}
        onClick={() => setPage(page + 1)}
      >
        Next
      </Button>
    </div>
  )
}
function Counts({ blocks, ...props }: React.ComponentProps<typeof Order>) {
  const ids = linkedIds(blocks)
  const query = useQuery({
    queryKey: ["bio-clicks", ids],
    enabled: ids.length > 0,
    queryFn: async () =>
      z
        .record(z.string(), z.number())
        .parse(await request("bio/clicks", "POST", { ids })),
  })
  return (
    <>
      {query.error?.message}
      <Order {...props} blocks={blocks} counts={query.data} />
    </>
  )
}
const initial = bioPageSchema.parse({ display_name: "Your name" })
export function BioEditor(props: DashboardProps) {
  const query = useQuery({
    queryKey: ["bio", props.readUrls],
    queryFn: async () =>
      BioPageWithBlocksResponse.nullable().parse(await request("bio/page")),
  })
  if (query.error) return <p role="alert">{query.error.message}</p>
  if (query.data === undefined) return <p>Loading bio…</p>
  return (
    <Editor
      {...props}
      saved={query.data?.page}
      blocks={query.data?.blocks.map(normalize) ?? []}
    />
  )
}
function Editor({
  saved,
  blocks,
  readUrls,
  writeUrls,
  writeBio,
}: DashboardProps & { saved?: BioPagePutInput; blocks: Block[] }) {
  const client = useQueryClient()
  const [profile, setProfile] = useState<BioPagePutInput | null>(null)
  const page = profile ?? saved ?? initial
  const [decorative, setDecorative] = useState(
    Boolean(saved?.avatar_url && !saved.avatar_alt)
  )
  const [list, setList] = useState(false)
  const [draft, setDraft] = useState<Block | null>(null)
  const [mode, setMode] = useState("direct")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const update = (change: Partial<Block>) =>
    draft && setDraft({ ...draft, ...change })
  const change = (values: Partial<BioPagePutInput>) =>
    setProfile({ ...page, ...values })
  const edit = (b: Block) => {
    setDraft(b)
    setMode(b.opaque ? "private" : b.url_id ? "existing" : "direct")
    setError("")
  }
  async function save(action: () => Promise<unknown>) {
    if (busy || !writeBio) return
    setBusy(true)
    setError("")
    try {
      await action()
      await client.invalidateQueries({ queryKey: ["bio"] })
      if (list) setDraft(null)
      toast.success("Bio saved")
    } catch (e) {
      setError(
        e instanceof z.ZodError
          ? e.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(", ")
          : e instanceof Error
            ? e.message
            : "Save failed"
      )
    } finally {
      setBusy(false)
    }
  }
  async function saveBlock(b: Block) {
    let next = b
    if (mode === "new" && writeUrls) {
      const url = URLRecord.parse(
        await request("urls", "POST", { url: b.direct_url, tags: ["bio"] })
      )
      next = {
        ...b,
        url_id: url.id,
        short_code: url.short_code,
        direct_url: null,
        opaque: false,
      }
      setDraft(next)
      setMode("existing")
      void client.invalidateQueries({ queryKey: ["urls"] })
      void client.invalidateQueries({ queryKey: ["tags"] })
    }
    if (mode === "existing" && !next.url_id) throw Error("Choose a short link.")
    await request(
      next.id ? `bio/blocks/${next.id}` : "bio/blocks",
      next.id ? "PATCH" : "POST",
      blockBody(next)
    )
  }
  const Rows = readUrls ? Counts : Order
  const preview = draft
    ? draft.id
      ? blocks.map((b) => (b.id === draft.id ? draft : b))
      : [...blocks, draft]
    : blocks
  return (
    <div className="container mx-auto grid items-start gap-6 p-6 lg:grid-cols-[minmax(360px,2fr)_minmax(0,3fr)]">
      <section className="min-w-0 space-y-4 rounded-xl border p-4 text-sm">
        <div className="flex items-center gap-2">
          <Button
            variant={list ? "outline" : "default"}
            disabled={busy}
            onClick={() => setList(false)}
          >
            Profile & style
          </Button>
          <Button
            variant={list ? "default" : "outline"}
            disabled={!saved || busy}
            onClick={() => setList(true)}
          >
            Blocks
          </Button>
          {!writeBio && "Read-only"}
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <fieldset
          disabled={!writeBio || busy}
          className="min-w-0 space-y-4 [&_select]:block [&_select]:w-full [&_select]:rounded-md [&_select]:border [&_select]:bg-background [&_select]:p-2 [&_label]:block"
        >
          {!list ? (
            <>
              {(
                [
                  "display_name",
                  "bio",
                  "badge_text",
                  "lang",
                  "avatar_url",
                  "avatar_alt",
                ] as const
              ).map((key) => (
                <label htmlFor={key} key={key} className="capitalize">
                  {key.replace("_", " ")}
                  <Input
                    id={key}
                    disabled={key === "avatar_alt" && decorative}
                    value={page[key] ?? ""}
                    onChange={(e) =>
                      change({
                        [key]:
                          e.target.value ||
                          (["badge_text", "avatar_url"].includes(key)
                            ? null
                            : ""),
                      })
                    }
                  />
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={decorative}
                  onChange={(e) => {
                    setDecorative(e.target.checked)
                    if (e.target.checked) change({ avatar_alt: "" })
                  }}
                />{" "}
                Decorative avatar
              </label>
              <label>
                Layout
                <select
                  value={page.layout_mode}
                  onChange={(e) =>
                    change({
                      layout_mode: e.target
                        .value as BioPagePutInput["layout_mode"],
                    })
                  }
                >
                  <option>bento</option>
                  <option>list</option>
                </select>
              </label>
              <label>
                Theme
                <select
                  value={page.theme_preset}
                  onChange={(e) =>
                    change({
                      theme_preset: e.target
                        .value as BioPagePutInput["theme_preset"],
                    })
                  }
                >
                  <option>minimal-dark</option>
                  <option>warm-editorial</option>
                </select>
              </label>
              <label htmlFor="accent">
                Accent color
                <Input
                  id="accent"
                  placeholder="Theme default · #rrggbb"
                  value={page.accent_color ?? ""}
                  onChange={(e) =>
                    change({ accent_color: e.target.value || null })
                  }
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={page.is_published}
                  onChange={(e) => change({ is_published: e.target.checked })}
                />{" "}
                Published
              </label>
              <Button
                onClick={() =>
                  save(async () => {
                    await request("bio/page", "PUT", pageBody(page, decorative))
                    setProfile(null)
                  })
                }
              >
                Save profile
              </Button>
            </>
          ) : draft ? (
            <>
              <h2 className="font-semibold">
                {draft.id ? "Edit" : "New"} {draft.block_type}
              </h2>
              <label htmlFor="title">
                Title
                <Input
                  id="title"
                  value={draft.title}
                  onChange={(e) => update({ title: e.target.value })}
                />
              </label>
              <label htmlFor="subtitle">
                Subtitle
                <Input
                  id="subtitle"
                  value={draft.subtitle ?? ""}
                  onChange={(e) => update({ subtitle: e.target.value || null })}
                />
              </label>
              {draft.block_type === "text" && (
                <label>
                  Text
                  <textarea
                    className="w-full rounded-md border p-2"
                    value={draft.content ?? ""}
                    onChange={(e) => update({ content: e.target.value })}
                  />
                </label>
              )}
              {["link", "social"].includes(draft.block_type) && (
                <>
                  <label>
                    Destination
                    <select
                      value={mode}
                      onChange={(e) => {
                        setMode(e.target.value)
                        update({
                          opaque: false,
                          url_id: null,
                          short_code: null,
                          direct_url: null,
                        })
                      }}
                    >
                      {draft.opaque && (
                        <option value="private">
                          Private short link · keep unchanged
                        </option>
                      )}
                      <option value="direct">Direct link</option>
                      {readUrls && (
                        <option value="existing">Existing short link</option>
                      )}
                      {writeUrls && (
                        <option value="new">Create short link</option>
                      )}
                    </select>
                  </label>
                  {mode === "existing" && readUrls ? (
                    <>
                      <p>
                        {draft.short_code && `Selected /${draft.short_code}`}
                      </p>
                      <Picker select={update} />
                    </>
                  ) : (
                    mode !== "private" && (
                      <Input
                        aria-label="Destination URL"
                        placeholder="https://"
                        value={draft.direct_url ?? ""}
                        onChange={(e) =>
                          update({ direct_url: e.target.value || null })
                        }
                      />
                    )
                  )}
                </>
              )}
              <label>
                Icon
                <select
                  value={draft.icon_key ?? ""}
                  onChange={(e) => update({ icon_key: e.target.value || null })}
                >
                  <option value="">None</option>
                  {BIO_ICON_KEYS.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                Size
                <select
                  value={draft.bento_size}
                  onChange={(e) =>
                    update({
                      bento_size: e.target.value as Block["bento_size"],
                    })
                  }
                >
                  {["1x1", "2x1", "2x2"].map((s) => (
                    <option key={s} value={s}>
                      {s.replace("x", "×")}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={draft.is_active}
                  onChange={(e) => update({ is_active: e.target.checked })}
                />{" "}
                Active
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={draft.is_featured}
                  onChange={(e) => update({ is_featured: e.target.checked })}
                />{" "}
                Featured
              </label>
              <Button onClick={() => save(() => saveBlock(draft))}>
                Save block
              </Button>{" "}
              <Button
                variant="outline"
                onClick={() => {
                  setDraft(null)
                  setError("")
                }}
              >
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Rows
                blocks={blocks}
                disabled={!writeBio || busy}
                edit={edit}
                remove={(b) => {
                  if (confirm("Delete this block?"))
                    void save(() => request(`bio/blocks/${b.id}`, "DELETE"))
                }}
                move={(from, to) =>
                  save(() =>
                    request("bio/blocks/order", "PUT", {
                      ids: reorder(blocks, from, to).map((b) => b.id),
                    })
                  )
                }
              />
              <div className="flex flex-wrap gap-2">
                {(["link", "social", "text", "section"] as const).map(
                  (type) => (
                    <Button
                      key={type}
                      variant="outline"
                      onClick={() =>
                        edit({
                          ...emptyBlock,
                          block_type: type,
                          position: blocks.length + 1,
                        })
                      }
                    >
                      + {type}
                    </Button>
                  )
                )}
              </div>
            </>
          )}
        </fieldset>
      </section>
      <Preview page={page} blocks={preview} />
    </div>
  )
}
