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
import { GripVertical, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { Block } from "./model"

type Props = {
  blocks: Block[]
  disabled: boolean
  move: (from: number, to: number) => void
  edit: (b: Block) => void
  remove: (b: Block) => void
  counts?: Record<string, number>
}
function Row({
  blocks,
  index,
  disabled,
  move,
  edit,
  remove,
  counts,
}: Props & { index: number }) {
  const b = blocks[index]
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id: b.id, disabled })
  const name = b.title || b.block_type
  return (
    <li
      ref={setNodeRef}
      style={{
        transform: transform
          ? `translate3d(${transform.x}px,${transform.y}px,0)`
          : undefined,
        transition,
      }}
      className="flex items-center gap-1 rounded-lg border p-2 bg-card"
    >
      <Button
        variant="ghost"
        size="icon"
        className="touch-none"
        {...attributes}
        {...listeners}
        disabled={disabled}
        aria-label={`Drag ${name}`}
      >
        <GripVertical />
      </Button>
      <button
        type="button"
        className="min-w-0 flex-1 text-left"
        disabled={disabled || ["copy", "image"].includes(b.block_type)}
        onClick={() => edit(b)}
      >
        <strong className="block truncate">{name}</strong>
        <span className="text-xs text-muted-foreground">
          {b.bento_size} · {b.is_active ? "Active" : "Inactive"}{" "}
          {b.opaque
            ? "· Private short link"
            : b.short_code && `· /${b.short_code}`}{" "}
          {counts && b.url_id ? `· ${counts[b.url_id] ?? 0} clicks (30d)` : ""}
        </span>
      </button>
      {[-1, 1].map((d) => (
        <Button
          key={d}
          variant="outline"
          size="icon"
          disabled={disabled || !blocks[index + d]}
          aria-label={`Move ${name} ${d < 0 ? "up" : "down"}`}
          onClick={() => move(index, index + d)}
        >
          {d < 0 ? "↑" : "↓"}
        </Button>
      ))}
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Delete ${name}`}
        disabled={disabled}
        onClick={() => remove(b)}
      >
        <Trash2 />
      </Button>
    </li>
  )
}
export function Order(props: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
  const ids = props.blocks.map((b) => b.id)
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id)
          props.move(
            ids.indexOf(Number(active.id)),
            ids.indexOf(Number(over.id))
          )
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ol className="space-y-2">
          {ids.map((id, index) => (
            <Row key={id} {...props} index={index} />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  )
}
