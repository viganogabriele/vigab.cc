"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Clock,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  Loader2,
  Palette,
  Pencil,
  Plus,
  Redo2,
  RotateCcw,
  Rows3,
  Settings,
  Trash2,
  Undo2,
} from "lucide-react"
import { useEffect, useReducer, useRef, useState } from "react"
import { toast } from "sonner"
import { bioFontVariables } from "@/app/bio-fonts"
import type { DashboardProps } from "@/components/dashboard"
import { useDomain } from "@/components/domain-provider"
import { IconButton } from "@/components/icon-button"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Segmented } from "@/components/ui/segmented"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  type BioPagePutInput,
  type BioPageWithBlocksApiResponse,
  BioPageWithBlocksResponse,
  type StoredBioDocument,
} from "@/lib/bio-contract"
import { bioPath } from "@/lib/bio-seo"
import { copyToClipboard } from "@/lib/clipboard"
import { saveFile } from "@/lib/qr-files"
import { cn, makeAliasUrl } from "@/lib/utils"
import type { BioScreen } from "../bio-presentation"
import { AddDialog, type Placement } from "./add-dialog"
import { RequestError, request } from "./api"
import { BlockPanel, type BlockTab } from "./block-panel"
import { ContentPanel } from "./content-panel"
import { DesignPanel, type DesignSection } from "./design-panel"
import { useBioLinks } from "./links"
import { useMainPhoto } from "./main-photo"
import {
  applyCover,
  type Block,
  blockProblem,
  type Doc,
  documentBody,
  fingerprint,
  fromDocument,
  historyReducer,
  moveBlock,
  newBlock,
  normalize,
  pageBody,
  pageProblem,
  startHistory,
  withIds,
  withLook,
  withScreen,
} from "./model"
import { useSettings, WaitingDraft } from "./page-dialogs"
import { type PageStep, Pages } from "./pages"
import { keepPlace, readPlace } from "./place"
import { Preview } from "./preview"
import { ProfilePanel } from "./profile-panel"
import { bioQuery, loadBio, on } from "./query"
import { BioEditorSkeleton, editorColumns, editorFrame } from "./skeleton"
import { Stats } from "./stats"
import { exportDocument } from "./templates"
import { useDrill } from "./use-drill"

type Saved = { doc: Doc; revision: string | null }
type Tab = "content" | "design"
/** A short link whose block should be opened. */
export type BioTarget = { urlId: number; page: string | null }
/** Selected in place of a block: the photo, name and bio. */
const PROFILE = "profile"

function toSaved(data: BioPageWithBlocksApiResponse | null): Saved {
  return {
    revision: data?.page.updated_at.toISOString() ?? null,
    doc: {
      page: pageBody(data?.page ?? { display_name: "Your name" }),
      blocks: data?.blocks.map(normalize) ?? [],
    },
  }
}

export function BioEditor(
  props: DashboardProps & { target?: BioTarget; targetDone: () => void }
) {
  const [slug, setSlug] = useState(() => readPlace()?.slug ?? null)
  const unsaved = useRef(false)
  const { target, targetDone } = props
  useEffect(() => {
    if (!target || target.page === slug) return
    if (unsaved.current) {
      toast.error("Save or discard your changes to this page first.")
      targetDone()
    } else setSlug(target.page)
  }, [target, targetDone, slug])
  const query = useQuery(bioQuery(props.readUrls, slug))
  // The page open before a reload can be gone.
  const missing =
    slug !== null &&
    query.data === undefined &&
    query.error instanceof RequestError &&
    query.error.status === 404
  useEffect(() => {
    if (!missing) return
    // Or the link that led here would open it again.
    if (target?.page === slug) targetDone()
    setSlug(null)
  }, [missing, target, targetDone, slug])
  if (query.data === undefined) {
    if (!query.error || missing) return <BioEditorSkeleton />
    return (
      <p role="alert" className={cn(editorFrame, "block text-sm")}>
        The bio could not be loaded: {query.error.message}{" "}
        <Button
          variant="outline"
          size="sm"
          onClick={() => void query.refetch()}
        >
          Try again
        </Button>
      </p>
    )
  }
  return (
    <Editor
      key={slug}
      {...props}
      slug={slug}
      go={setSlug}
      unsaved={unsaved}
      initial={toSaved(query.data)}
    />
  )
}

function Editor({
  initial,
  readUrls,
  writeUrls,
  writeBio,
  slug,
  go,
  unsaved,
  target,
  targetDone,
}: DashboardProps & {
  /** Tells the parent whether leaving this page would lose changes. */
  unsaved: React.RefObject<boolean>
  target?: BioTarget
  targetDone: () => void
  initial: Saved
  slug: string | null
  go: (slug: string | null) => void
}) {
  const client = useQueryClient()
  const [saved, setSaved] = useState(initial)
  const [history, dispatch] = useReducer(
    historyReducer,
    initial.doc,
    startHistory
  )
  const [before] = useState(() => {
    const place = readPlace()
    return place?.slug === slug ? place : null
  })
  const [tab, setTab] = useState<Tab>(before?.tab ?? "content")
  // Both stay as they are while going from one card to the next.
  const [blockTab, setBlockTab] = useState<BlockTab>(
    before?.blockTab ?? "content"
  )
  const [section, setSection] = useState<DesignSection>(
    before?.section ?? "theme"
  )
  const scroller = useRef<HTMLDivElement>(null)
  const drill = useDrill(PROFILE, scroller, before?.path)
  const { selected } = drill
  // The tab to go back to, when a card was opened from another one.
  const cameFrom = useRef<Tab | null>(null)
  // Which screens the look of a card is being changed for.
  const [screen, setScreen] = useState<BioScreen>(before?.screen ?? "desktop")
  const [device, setDevice] = useState<BioScreen>(before?.device ?? "phone")
  // Where the next thing goes, while the "Add" dialog is open.
  const [adding, setAdding] = useState<Placement | null>(null)
  const [lastPlacement, setLastPlacement] = useState<Placement>("link")
  // Small screens show either the fields or the preview.
  const [showPreview, setShowPreview] = useState(false)
  const [step, setStep] = useState<PageStep | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const domain = useDomain()
  const { data: settings } = useSettings(slug, saved.revision !== null)

  // Publishing is an action of its own, never a pending change of the draft.
  const online = saved.doc.page.is_published
  const draft: Doc = {
    ...history.present,
    page: { ...history.present.page, is_published: online },
  }
  const { page, blocks } = draft
  const mainPhoto = useMainPhoto(slug, readUrls)
  /** What visitors see; `page` keeps the photo of its own that is saved. */
  const shown = mainPhoto.shownPage(page)
  const block = blocks.find((b) => b.key === selected)
  const dirty = fingerprint(draft) !== fingerprint(saved.doc)

  const change = (doc: (doc: Doc) => Doc, tag?: string) =>
    dispatch({ type: "change", doc, tag, at: Date.now() })
  /** Back to what is saved, as one more step that can be undone. */
  const discard = () => {
    change(() => saved.doc)
    toast("Back to the saved version", {
      action: { label: "Undo", onClick: () => change(() => history.present) },
    })
  }
  const load = (document: StoredBioDocument) => {
    // A card that is open closes by itself when the document has none like it.
    change((doc) => fromDocument(document, { ...saved.doc, page: doc.page }))
  }
  const exportPage = () => {
    const file = new Blob(
      [
        JSON.stringify(
          exportDocument(draft, ({ url_id, short_code }) => {
            const code = short_code ?? links.get(url_id ?? 0)?.short_code
            return code ? makeAliasUrl(domain, code) : null
          }),
          null,
          2
        ),
      ],
      { type: "application/json" }
    )
    saveFile(file, `${slug ?? "bio"}.json`)
  }
  const updatePage = (values: Partial<BioPagePutInput>, tag?: string) =>
    change((doc) => ({ ...doc, page: { ...doc.page, ...values } }), tag)
  const updateBlock = (key: string, values: Partial<Block>, tag?: string) =>
    change(
      (doc) => ({
        ...doc,
        blocks: doc.blocks.map((b) =>
          b.key === key ? { ...b, ...values } : b
        ),
      }),
      tag && `${key}:${tag}`
    )
  const insert = (added: Block, index: number) =>
    change((doc) =>
      doc.blocks.some((b) => b.key === added.key)
        ? doc
        : { ...doc, blocks: doc.blocks.toSpliced(index, 0, added) }
    )
  const remove = (removed: Block) => {
    const index = blocks.findIndex((b) => b.key === removed.key)
    change((doc) => ({
      ...doc,
      blocks: doc.blocks.filter((b) => b.key !== removed.key),
    }))
    // An icon leaves to the profile, where the others are.
    if (removed.block_type === "social") drill.open(PROFILE)
    else drill.back()
    toast("Block deleted", {
      action: { label: "Undo", onClick: () => insert(removed, index) },
    })
  }
  const open = (key: string | null, part?: BlockTab) => {
    // Who comes from the design of the page wants the design of the card.
    if (part || tab === "design") setBlockTab(part ?? "look")
    if (tab === "design") cameFrom.current = "design"
    drill.open(key ?? PROFILE)
    setTab("content")
    setShowPreview(false)
  }
  const startAdding = (placement: Placement) => {
    setLastPlacement(placement)
    setAdding(placement)
  }
  const add = (added: Block, openIt: boolean) => {
    insert(added, blocks.length)
    setAdding(null)
    if (openIt) open(added.key, "content")
    else
      toast.success(`${added.title || "Link"} added`, {
        action: { label: "Edit", onClick: () => open(added.key, "content") },
      })
  }
  const links = useBioLinks(blocks, readUrls)
  const listActions = {
    links,
    disabled: !writeBio,
    edit: (b: Block) => drill.open(b.key),
    toggle: (b: Block) => {
      const is_active = !b.is_active
      updateBlock(b.key, { is_active })
      const name = b.title || "Block"
      toast(is_active ? `${name} is back on the page` : `${name} is hidden`, {
        description: "Save to update your page.",
      })
    },
    move: (from: string, to: string) =>
      change((doc) => ({ ...doc, blocks: moveBlock(doc.blocks, from, to) })),
  }

  const reload = useMutation({
    mutationFn: () => loadBio(slug),
    onSuccess: (data) => {
      const fresh = toSaved(data)
      client.setQueryData(bioQuery(readUrls, slug).queryKey, data)
      setSaved(fresh)
      dispatch({ type: "reset", doc: fresh.doc })
    },
    onError: (error) => toast.error(error.message),
  })

  const saving = useMutation({
    mutationFn: async (doc: Doc) =>
      BioPageWithBlocksResponse.parse(
        await request(
          `bio/document${on(slug)}`,
          "PUT",
          documentBody(doc, saved.doc, saved.revision)
        )
      ),
    onSuccess: (result, doc) => {
      // Blocks come back in the order they were sent.
      const ids = new Map(
        doc.blocks.map((b, index) => [b.key, result.blocks[index].id])
      )
      dispatch({ type: "saved", ids })
      setSaved({
        doc: withIds(doc, ids),
        revision: result.page.updated_at.toISOString(),
      })
      client.setQueryData(bioQuery(readUrls, slug).queryKey, result)
      void client.invalidateQueries({ queryKey: ["bio-pages"] })
      void client.invalidateQueries({ queryKey: ["bio-block-clicks"] })
      // Saving replaces a draft that was waiting.
      void client.invalidateQueries({ queryKey: ["bio-settings", slug] })
      // The short links can be filtered by whether the bio uses them.
      void client.invalidateQueries({ queryKey: ["urls"] })
      toast.success(
        doc.page.is_published
          ? online
            ? "Saved. Your page is updated."
            : "Your page is online."
          : online
            ? "Your page is a draft again. Only you can see it."
            : "Draft saved."
      )
    },
    onError: (error) =>
      toast.error(error.message, {
        action:
          error instanceof RequestError && error.status === 409
            ? {
                label: "Discard mine and reload",
                onClick: () => reload.mutate(),
              }
            : undefined,
      }),
  })

  // The first data can come from the cache. Take over the background refresh,
  // or the first save would be refused as stale; never replace a draft.
  useEffect(() => {
    if (dirty || saving.isPending) return
    if ((initial.revision ?? "") <= (saved.revision ?? "")) return
    setSaved(initial)
    dispatch({ type: "reset", doc: initial.doc })
  }, [initial, saved.revision, dirty, saving.isPending])

  useEffect(() => {
    unsaved.current = dirty
  }, [dirty, unsaved])

  useEffect(() => {
    // A block saved in this visit has another key after a reload.
    const path = drill.path.map((key) => {
      const id = blocks.find((b) => b.key === key)?.id
      return id ? `saved-${id}` : key
    })
    keepPlace({ slug, tab, section, blockTab, screen, device, path })
  }, [slug, tab, section, blockTab, screen, device, drill.path, blocks])

  // Coming from the short links: open the block of that link, once.
  useEffect(() => {
    if (!target || target.page !== slug) return
    const block =
      blocks.find((b) => b.url_id === target.urlId && b.is_active) ??
      blocks.find((b) => b.url_id === target.urlId)
    if (block) {
      drill.open(block.key)
      setTab("content")
      setShowPreview(false)
    }
    targetDone()
  }, [target, targetDone, slug, blocks, drill.open])

  // Undo can take away the card that is open.
  const gone = !!selected && selected !== PROFILE && !block
  useEffect(() => {
    if (gone) drill.back()
  }, [gone, drill.back])

  useEffect(() => {
    if (selected || !cameFrom.current) return
    setTab(cameFrom.current)
    cameFrom.current = null
  }, [selected])

  /** Opens and explains what stops this page from being saved. */
  const hasProblem = () => {
    const pageError = pageProblem(page)
    const broken = blocks.find(blockProblem)
    if (pageError || broken) {
      open(
        pageError ? null : (broken?.key ?? null),
        // Only the dates are somewhere else.
        broken && blockProblem({ ...broken, starts_at: null })
          ? "content"
          : "visibility"
      )
      toast.error(pageError ?? (broken && blockProblem(broken)))
      return true
    }
    return false
  }
  const save = (is_published = online) => {
    if (!writeBio || saving.isPending) return
    if ((!dirty && is_published === online) || hasProblem()) return
    saving.mutate({ ...draft, page: { ...page, is_published } })
  }

  const shortcuts = useRef({ save, writeBio })
  shortcuts.current = { save, writeBio }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // The editor stays mounted while the short links are shown.
      if (!root.current?.offsetParent) return
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      const key = event.key.toLowerCase()
      const target = event.target instanceof Element ? event.target : null
      const inModal = !!target?.closest(
        "[data-slot=dialog-content], [data-slot=alert-dialog-content], [role=alertdialog]"
      )
      if (key === "s") {
        event.preventDefault()
        if (!inModal) shortcuts.current.save()
        return
      }
      if (inModal) return
      const inInput =
        (target instanceof HTMLInputElement &&
          (target.type === "search" || !!target.closest("[role=dialog]"))) ||
        (target instanceof HTMLTextAreaElement &&
          !!target.closest("[role=dialog]"))
      if (
        (key === "z" || key === "y") &&
        !inInput &&
        shortcuts.current.writeBio
      ) {
        event.preventDefault()
        dispatch({ type: key === "y" || event.shiftKey ? "redo" : "undo" })
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  const historyButtons = writeBio && (
    <div className="flex gap-1 text-muted-foreground">
      <IconButton
        size="icon"
        label="Undo (Ctrl/⌘ Z)"
        disabled={!history.past.length}
        onClick={() => dispatch({ type: "undo" })}
      >
        <Undo2 />
      </IconButton>
      <IconButton
        size="icon"
        label="Redo (Ctrl/⌘ Shift Z)"
        disabled={!history.future.length}
        onClick={() => dispatch({ type: "redo" })}
      >
        <Redo2 />
      </IconButton>
    </div>
  )
  const saveButtons = (
    <>
      {writeBio && (
        <Button
          variant="ghost"
          className="text-muted-foreground max-sm:hidden"
          title="Back to the saved version"
          disabled={!dirty || saving.isPending}
          onClick={discard}
        >
          Discard
        </Button>
      )}
      {writeBio && !online && (
        <Button
          variant="outline"
          disabled={!dirty || saving.isPending}
          onClick={() => save()}
        >
          Save draft
        </Button>
      )}
      {writeBio && (
        <Button
          className="w-20"
          aria-label={online ? "Save" : "Publish"}
          aria-busy={saving.isPending}
          title={online ? "Save (Ctrl/⌘ S)" : "Put this page online"}
          disabled={saving.isPending || (online && !dirty)}
          onClick={() => save(true)}
        >
          {saving.isPending ? (
            <Loader2 className="animate-spin" />
          ) : online ? (
            "Save"
          ) : (
            "Publish"
          )}
        </Button>
      )}
    </>
  )

  return (
    <div ref={root} className={cn(editorFrame, bioFontVariables)}>
      <div className="flex flex-wrap items-center gap-2">
        <Pages
          slug={slug}
          dirty={dirty}
          writeBio={writeBio}
          writeUrls={writeUrls}
          step={step}
          setStep={setStep}
          go={go}
          doc={draft}
          saved={saved.doc}
          links={links}
          shownPage={mainPhoto.shownPage}
          load={load}
          reset={() => dispatch({ type: "reset", doc: saved.doc })}
        />
        <output className="flex items-center gap-2 text-xs text-muted-foreground sm:ml-1">
          <span
            className={cn(
              "size-1.5 rounded-full",
              dirty
                ? "bg-amber-400"
                : online
                  ? "bg-emerald-500"
                  : "bg-muted-foreground"
            )}
          />
          {!writeBio
            ? "Read-only"
            : dirty
              ? "Unsaved changes"
              : !online
                ? "Draft"
                : settings?.takeover
                  ? "Leads elsewhere"
                  : settings?.has_password
                    ? "Online, with a password"
                    : settings?.visibility === "unlisted"
                      ? "Online, unlisted"
                      : "Online"}
        </output>
        <div className="ml-auto flex items-center gap-2">
          <div className="hidden gap-2 lg:flex">{historyButtons}</div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton
                size="icon"
                className="text-muted-foreground"
                label="Page options"
              >
                <Ellipsis />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem disabled={!online} asChild={online}>
                {online ? (
                  <a href={bioPath(slug)} target="_blank" rel="noopener">
                    <ExternalLink /> View page
                  </a>
                ) : (
                  <>
                    <ExternalLink /> View page
                  </>
                )}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!online}
                onSelect={() =>
                  copyToClipboard(`${window.location.origin}/${slug ?? ""}`)
                }
              >
                <Copy /> Copy link
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={exportPage}>
                <Download /> Export as a file
              </DropdownMenuItem>
              {writeBio && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="sm:hidden"
                    disabled={!dirty || saving.isPending}
                    onSelect={discard}
                  >
                    <RotateCcw /> Discard changes
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!saved.revision || (online && !dirty)}
                    onSelect={() => !hasProblem() && setStep("keep")}
                  >
                    <Clock /> Keep for later or schedule
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!saved.revision}
                    onSelect={() => setStep("versions")}
                  >
                    <History /> Earlier versions
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!saved.revision}
                    onSelect={() => setStep("settings")}
                  >
                    <Settings /> Page settings
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={dirty || !saved.revision}
                    onSelect={() => setStep("create")}
                  >
                    <Plus /> New page
                  </DropdownMenuItem>
                  {slug && (
                    <DropdownMenuItem
                      disabled={dirty}
                      onSelect={() => setStep("rename")}
                    >
                      <Pencil /> Change address
                    </DropdownMenuItem>
                  )}
                  {online && (
                    <DropdownMenuItem
                      disabled={dirty}
                      onSelect={() => save(false)}
                    >
                      <EyeOff /> Take offline
                    </DropdownMenuItem>
                  )}
                  {slug && (
                    <DropdownMenuItem onSelect={() => setStep("delete")}>
                      <Trash2 /> Delete page
                    </DropdownMenuItem>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="hidden gap-2 lg:flex">{saveButtons}</div>
        </div>
      </div>

      {settings?.has_draft && (
        <WaitingDraft
          slug={slug}
          settings={settings}
          canWrite={writeBio}
          load={load}
        />
      )}

      {/* On large screens the preview is always there, beside the two tabs. */}
      <Segmented
        label="What to show"
        className="w-full lg:hidden"
        value={showPreview ? "preview" : tab}
        options={[
          { value: "content", label: "Content", icon: <Rows3 /> },
          { value: "design", label: "Design", icon: <Palette /> },
          { value: "preview", label: "Preview", icon: <Eye /> },
        ]}
        onChange={(value) => {
          setShowPreview(value === "preview")
          if (value !== "preview") setTab(value)
        }}
      />

      <div className={editorColumns}>
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as Tab)}
          className={cn(
            "min-h-0 min-w-0 gap-4",
            showPreview && "max-lg:hidden"
          )}
        >
          <TabsList className="w-full shrink-0 max-lg:hidden">
            <TabsTrigger value="content">
              <Rows3 /> Content
            </TabsTrigger>
            <TabsTrigger value="design">
              <Palette /> Design
            </TabsTrigger>
          </TabsList>
          {/* The scrollbar has its own lane, so the fields end exactly where
              the tabs above do. The lane on the left is for focus rings. */}
          <div
            ref={scroller}
            className="relative min-h-0 min-w-0 flex-1 lg:-mr-4 lg:-ml-1 lg:overflow-y-auto lg:pr-1.5 lg:pb-1 lg:pl-1 lg:[scrollbar-gutter:stable]"
          >
            <TabsContent value="content">
              <fieldset disabled={!writeBio} className="min-w-0">
                {block ? (
                  <BlockPanel
                    key={block.key}
                    block={block}
                    slug={slug}
                    onCover={(url) =>
                      change((doc) => applyCover(doc, block, url))
                    }
                    tab={blockTab}
                    setTab={setBlockTab}
                    screen={screen}
                    setScreen={(value) => {
                      setScreen(value)
                      // What is being changed is what the preview shows.
                      setDevice(value)
                    }}
                    page={shown}
                    links={links}
                    readUrls={readUrls}
                    writeUrls={writeUrls}
                    update={(values, tag) =>
                      updateBlock(block.key, values, tag)
                    }
                    close={drill.back}
                    duplicate={() => {
                      const copy = newBlock(block)
                      insert(copy, blocks.indexOf(block) + 1)
                      drill.open(copy.key)
                    }}
                    remove={() => remove(block)}
                  />
                ) : selected === PROFILE ? (
                  <ProfilePanel
                    {...listActions}
                    slug={slug}
                    page={page}
                    mainPhoto={mainPhoto}
                    saved={saved}
                    update={updatePage}
                    close={drill.back}
                    addIcon={() => startAdding("social")}
                    blocks={blocks.filter((b) => b.block_type === "social")}
                  />
                ) : (
                  <ContentPanel
                    {...listActions}
                    slug={slug}
                    page={shown}
                    blocks={blocks}
                    add={startAdding}
                    update={updatePage}
                    editProfile={() => drill.open(PROFILE)}
                  />
                )}
              </fieldset>
            </TabsContent>
            <TabsContent value="design">
              <DesignPanel
                page={shown}
                blocks={blocks}
                disabled={!writeBio}
                section={section}
                setSection={setSection}
                update={updatePage}
                addPhoto={() => open(null)}
                sameCards={() =>
                  change((doc) => ({
                    ...doc,
                    blocks: doc.blocks.map((b) => {
                      const plain = { cards: "auto", corners: "auto" } as const
                      let look = withLook(b, plain)
                      for (const screen of ["phone", "tablet"] as const)
                        if (look?.[screen])
                          look = withScreen({ ...b, look }, screen, plain)
                      return { ...b, look }
                    }),
                  }))
                }
              />
            </TabsContent>
          </div>
        </Tabs>
        <section
          aria-label="Preview"
          className={cn(
            "min-h-0 min-w-0 max-lg:h-[calc(100dvh-6rem)] lg:border-l lg:pl-6",
            !showPreview && "max-lg:hidden"
          )}
        >
          <Preview
            slug={slug}
            doc={{ ...draft, page: shown }}
            links={links}
            selected={tab === "content" ? selected : null}
            select={(key) => open(key)}
            arrange={
              writeBio
                ? (update) =>
                    change((doc) => ({ ...doc, blocks: update(doc.blocks) }))
                : undefined
            }
            setScheme={
              writeBio
                ? (scheme) => updatePage({ style: { ...page.style, scheme } })
                : undefined
            }
            device={device}
            setDevice={setDevice}
          >
            <Stats slug={slug} />
          </Preview>
        </section>
      </div>
      {writeBio && (
        <div className="sticky bottom-0 z-20 -mx-3 -mb-3 flex items-center gap-2 rounded-b-xl border-t bg-card px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-6 sm:-mb-6 sm:px-6 lg:hidden">
          {historyButtons}
          <div className="ml-auto flex gap-2">{saveButtons}</div>
        </div>
      )}
      <AddDialog
        open={adding !== null}
        close={() => setAdding(null)}
        placement={lastPlacement}
        readUrls={readUrls}
        add={add}
      />
    </div>
  )
}
