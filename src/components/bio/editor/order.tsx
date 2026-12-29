import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import {
  Briefcase,
  CalendarDays,
  ChartNoAxesColumn,
  CirclePlay,
  Clock,
  Copy,
  Cpu,
  Eraser,
  Eye,
  EyeOff,
  Grid3x3,
  GripVertical,
  Heading,
  ImageIcon,
  Images,
  Link2,
  ListOrdered,
  MapPin,
  MessageCircleQuestion,
  MoveHorizontal,
  Package,
  QrCode,
  Rotate3d,
  Rss,
  SquareSplitHorizontal,
  SquareTerminal,
  Star,
  Timer,
  TriangleAlert,
  Type,
} from "lucide-react"
import { StateDot } from "@/components/availability-field"
import { Button } from "@/components/ui/button"
import { useNow } from "@/hooks/use-now"
import { cn, displayCode } from "@/lib/utils"
import { blockNames } from "./block-panel"
import { BlockGlyph } from "./fields"
import { type BioLinks, blockAvailability, blockStatus } from "./links"
import { type Block, blockProblem } from "./model"

type Props = {
  blocks: Block[]
  disabled: boolean
  move: (from: string, to: string) => void
  edit: (b: Block) => void
  toggle: (b: Block) => void
  counts?: Record<string, number>
  links: BioLinks
}

const typeIcons = {
  link: Link2,
  social: Link2,
  section: Heading,
  text: Type,
  copy: Copy,
  image: ImageIcon,
  embed: CirclePlay,
  countdown: Timer,
  feed: Rss,
  contributions: Grid3x3,
  location: MapPin,
  stats: ChartNoAxesColumn,
  now: Clock,
  tech: Cpu,
  activity: Package,
  terminal: SquareTerminal,
  experience: Briefcase,
  event: CalendarDays,
  faq: MessageCircleQuestion,
  gallery: Images,
  list: ListOrdered,
  qr: QrCode,
  carousel: Rotate3d,
  compare: SquareSplitHorizontal,
  scratch: Eraser,
  marquee: MoveHorizontal,
}

/** Where a block leads, short enough for one line. */
function destination(b: Block, link?: { short_code: string }) {
  if (b.opaque) return "Private short link"
  const code = b.short_code ?? link?.short_code
  if (code) return displayCode(code)
  if (b.url_id) return "Short link"
  return b.direct_url
    ?.replace(/^(https?:\/\/(www\.)?|mailto:|tel:)/i, "")
    .replace(/\/$/, "")
}

function Row({
  block: b,
  disabled,
  edit,
  toggle,
  counts,
  links,
}: Omit<Props, "blocks" | "move"> & { block: Block }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: b.key, disabled })
  const name = b.title || b.subtitle || b.content || blockNames[b.block_type]
  const problem = blockProblem(b)
  const TypeIcon = typeIcons[b.block_type]
  const isHeading = b.block_type === "section"
  const link = b.url_id ? links.get(b.url_id) : undefined
  const { from, until } = blockAvailability(b)
  const now = useNow(from, until, link?.active_from, link?.expires_at)
  const status = blockStatus(b, link, now)
  const details = [
    b.block_type === "experience" &&
      [b.subtitle, b.period].filter(Boolean).join(", "),
    destination(b, link) ??
      (b.block_type !== "experience" && blockNames[b.block_type]),
    b.id &&
      (b.block_type !== "experience" || destination(b, link)) &&
      counts?.[b.id] !== undefined &&
      `${counts[b.id]} clicks in 30 days`,
  ].filter(Boolean)

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: transform
          ? `translate3d(${transform.x}px,${transform.y}px,0)`
          : undefined,
        transition,
      }}
      className={cn(
        "relative flex h-14 items-center gap-1 rounded-lg border bg-input/10 pr-2 pl-1",
        // Headings read as headings, so the list looks like the page.
        isHeading && "border-dashed bg-transparent",
        isDragging && "z-10 border-primary bg-card shadow-lg"
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="w-6 cursor-grab touch-none text-muted-foreground max-lg:h-13 max-lg:w-10"
        {...attributes}
        {...listeners}
        disabled={disabled}
        aria-label={`Move ${name}`}
      >
        <GripVertical />
      </Button>
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-1 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        disabled={disabled}
        onClick={() => edit(b)}
      >
        <span
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-md bg-muted",
            !b.is_active && "opacity-50"
          )}
          style={
            b.color ? { boxShadow: `inset 0 0 0 2px ${b.color}` } : undefined
          }
        >
          {b.icon_key ? (
            <BlockGlyph name={b.icon_key} />
          ) : (
            <TypeIcon className="size-4" />
          )}
        </span>
        <span className={cn("min-w-0 flex-1", !b.is_active && "opacity-60")}>
          <span
            className={cn(
              "flex items-center gap-1.5 text-sm font-medium",
              isHeading && "font-semibold"
            )}
          >
            <span className="truncate">{name}</span>
            {b.is_featured && (
              <Star
                aria-label="Featured"
                className="size-3 shrink-0 fill-current"
              />
            )}
          </span>
          {problem ? (
            <span className="flex items-center gap-1 text-xs text-amber-300">
              <TriangleAlert className="size-3 shrink-0" />
              <span className="truncate">{problem}</span>
            </span>
          ) : (
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              {status && (
                <span
                  className="flex shrink-0 items-center gap-1.5 text-foreground/90"
                  title={status.problem}
                >
                  <StateDot state={status.state} />
                  {status.label}
                </span>
              )}
              <span className="truncate">{details.join(", ")}</span>
            </span>
          )}
        </span>
      </button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground max-lg:size-11"
        aria-label={b.is_active ? `Hide ${name}` : `Show ${name}`}
        title={b.is_active ? "Hide from the page" : "Show on the page"}
        disabled={disabled}
        onClick={() => toggle(b)}
      >
        {b.is_active ? <Eye /> : <EyeOff />}
      </Button>
    </li>
  )
}

export function Order({ id, blocks, move, ...row }: Props & { id: string }) {
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
  const keys = blocks.map((b) => b.key)
  return (
    <DndContext
      id={id}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id)
          move(String(active.id), String(over.id))
      }}
    >
      <SortableContext items={keys} strategy={verticalListSortingStrategy}>
        <ol className="space-y-2">
          {blocks.map((block) => (
            <Row key={block.key} block={block} {...row} />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  )
}
