"use client"

import * as React from "react"
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react"
import { DayPicker } from "react-day-picker"

import { parseTime, parseWhen } from "@/lib/parse-when"
import { cn } from "@/lib/utils"
import { Button, buttonVariants } from "./button"
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "./popover"

const pad = (value: number) => String(value).padStart(2, "0")
const HOURS = Array.from({ length: 24 }, (_, i) => pad(i))
const MINUTES = Array.from({ length: 60 }, (_, i) => pad(i))

const toDay = (date: Date) =>
  `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

const shown = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
})

/** "Europe/Rome" as "Rome": dates are always those of this device. */
const zone = Intl.DateTimeFormat()
  .resolvedOptions()
  .timeZone.split("/")
  .at(-1)
  ?.replaceAll("_", " ")

/** One scrolling column of the time, moved with the arrow keys. */
function TimeColumn({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: string[]
  value: string
  onChange: (value: string) => void
}) {
  const list = React.useRef<HTMLDivElement>(null)
  // Center the chosen one when the picker opens or a time is typed, without
  // moving the page.
  React.useLayoutEffect(() => {
    const box = list.current
    const item = box?.querySelector<HTMLElement>(`[data-value="${value}"]`)
    if (box && item && !box.contains(document.activeElement))
      box.scrollTop = item.offsetTop - (box.clientHeight - item.clientHeight) / 2
  }, [value])
  return (
    <div
      ref={list}
      role="radiogroup"
      aria-label={label}
      className="relative h-full flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none]"
      onKeyDown={(event) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
        if (!step) return
        event.preventDefault()
        const next =
          (options.indexOf(value) + step + options.length) % options.length
        onChange(options[next])
        list.current?.querySelectorAll<HTMLElement>("button")[next].focus()
      }}
    >
      {options.map((option) => (
        <button
          key={option}
          type="button"
          data-value={option}
          // biome-ignore lint/a11y/useSemanticElements: 60 inputs would be heavier for the same result
          role="radio"
          aria-checked={option === value}
          tabIndex={option === value ? 0 : -1}
          className="hover:bg-accent focus-visible:ring-ring/50 aria-checked:bg-primary aria-checked:text-primary-foreground block h-8 w-full rounded-md text-sm tabular-nums transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
          onClick={() => onChange(option)}
        >
          {option}
        </button>
      ))}
    </div>
  )
}

/** The time of the panel, typed: "18:30", "9.15" or "6pm". */
function TimeInput({
  value,
  onChange,
}: {
  value: string
  onChange: (value: string) => void
}) {
  const [typed, setTyped] = React.useState<string | null>(null)
  return (
    <input
      aria-label="Time"
      autoComplete="off"
      className="border-border dark:bg-input/30 focus-visible:border-ring focus-visible:ring-ring/50 h-8 w-full shrink-0 rounded-md border text-center text-sm tabular-nums outline-none focus-visible:ring-[3px] max-sm:text-base"
      value={typed ?? value}
      onFocus={(event) => event.target.select()}
      onChange={(event) => {
        setTyped(event.target.value)
        const time = /\d[:.]?\d\d|[ap]m$/i.test(event.target.value)
          ? parseTime(event.target.value)
          : null
        if (time) onChange(time.map(pad).join(":"))
      }}
      onBlur={() => setTyped(null)}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return
        event.preventDefault()
        const time = parseTime(event.currentTarget.value)
        if (time) onChange(time.map(pad).join(":"))
        setTyped(null)
      }}
    />
  )
}

/**
 * Local date and time, as `YYYY-MM-DDTHH:mm`; "" when nothing is chosen. It can
 * be typed ("18:30", "3 days", "26/12") or picked from the calendar.
 */
function DateTimePicker({
  id,
  value,
  onChange,
  placeholder = "Pick a date",
  defaultTime = "00:00",
  base,
  className,
  ...props
}: {
  id?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  /** Used when a day is chosen before a time. */
  defaultTime?: string
  /** Typed durations count from here; from now when it is missing or past. */
  base?: Date | null
  className?: string
  "aria-label"?: string
}) {
  const [open, setOpen] = React.useState(false)
  // What is being typed; the date follows as soon as it makes sense.
  const [typed, setTyped] = React.useState<string | null>(null)
  const [failed, setFailed] = React.useState(false)
  const hintId = React.useId()
  const selected = value ? new Date(value) : undefined
  const [day, time = defaultTime] = value.split("T")
  const [hour, minute] = time.split(":")
  const setTime = (next: string) =>
    onChange(`${day || toDay(new Date())}T${next}`)

  const read = (text: string) => {
    const now = new Date()
    const date = parseWhen(text, {
      now,
      base: base && base > now ? base : now,
      defaultTime,
    })
    return (
      date &&
      `${toDay(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`
    )
  }
  const finish = () => {
    if (typed === null) return
    setFailed(!!typed.trim() && !read(typed))
    setTyped(null)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className={cn("relative min-w-0", className)}>
          <input
            {...props}
            id={id}
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={failed || undefined}
            aria-describedby={failed ? hintId : undefined}
            placeholder={placeholder}
            className="border-border dark:bg-input/30 dark:hover:bg-input/50 placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive h-9 w-full rounded-md border pr-3 pl-9 text-sm shadow-xs tabular-nums transition-colors outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 max-sm:text-base"
            value={typed ?? (selected ? shown.format(selected) : "")}
            onFocus={(event) => event.target.select()}
            onChange={(event) => {
              const text = event.target.value
              setTyped(text)
              setFailed(false)
              const next = text.trim() ? read(text) : ""
              if (next !== null && next !== value) onChange(next)
            }}
            onBlur={finish}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || typed === null) return
              // Show the date first; the next Enter sends the form.
              event.preventDefault()
              finish()
            }}
          />
          <PopoverTrigger
            type="button"
            aria-label="Open the calendar"
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 absolute top-1/2 left-1 grid size-7 -translate-y-1/2 place-items-center rounded-sm outline-none after:absolute after:-inset-1.5 focus-visible:ring-[3px] disabled:pointer-events-none"
          >
            <CalendarDays className="size-4" />
          </PopoverTrigger>
          {selected && (
            <button
              type="button"
              aria-label="Clear the date"
              className="text-muted-foreground hover:text-foreground bg-background dark:bg-transparent focus-visible:ring-ring/50 absolute top-1/2 right-1 grid size-7 -translate-y-1/2 place-items-center rounded-sm outline-none focus-visible:ring-[3px] disabled:pointer-events-none"
              onClick={() => {
                setTyped(null)
                setFailed(false)
                onChange("")
              }}
            >
              <X className="size-3.5" />
            </button>
          )}
          {/* Over what follows, so a typo does not move the form. */}
          {failed && (
            <p
              id={hintId}
              role="alert"
              className="bg-popover text-popover-foreground absolute top-full left-0 z-10 mt-1 rounded-md border px-2 py-1 text-xs shadow-md"
            >
              Try 18:30, 3 days, fri 9:00 or 26/12.
            </p>
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent className="w-auto p-0" aria-label="Date and time">
        <div className="flex">
          <DayPicker
            mode="single"
            required
            // Always six weeks, so the panel keeps its height between months.
            fixedWeeks
            showOutsideDays
            weekStartsOn={1}
            defaultMonth={selected}
            selected={selected}
            onSelect={(date) => onChange(`${toDay(date)}T${time}`)}
            components={{
              Chevron: ({ orientation }) =>
                orientation === "left" ? (
                  <ChevronLeft className="size-4" />
                ) : (
                  <ChevronRight className="size-4" />
                ),
            }}
            classNames={{
              root: "p-3",
              months: "relative",
              month: "space-y-2",
              month_caption: "flex h-8 items-center px-1",
              caption_label: "text-sm font-semibold",
              nav: "absolute top-0 right-0 z-10 flex gap-1",
              button_previous: buttonVariants({
                variant: "ghost",
                size: "icon-sm",
              }),
              button_next: buttonVariants({
                variant: "ghost",
                size: "icon-sm",
              }),
              month_grid: "border-collapse",
              weekday:
                "text-muted-foreground size-8 text-xs font-normal max-sm:size-[30px]",
              day: "group size-8 p-0 text-center max-sm:size-[30px]",
              day_button:
                "hover:bg-accent focus-visible:ring-ring/50 group-data-[outside]:text-muted-foreground/50 group-data-[today]:text-blue-400 group-data-[today]:font-semibold group-data-[selected]:bg-primary group-data-[selected]:text-primary-foreground size-full rounded-md text-sm tabular-nums transition-colors outline-none focus-visible:ring-[3px]",
            }}
          />
          {/* Out of the flow, so the calendar alone decides the height. */}
          <div className="relative w-[7.25rem] border-l max-sm:w-24">
            <div className="absolute inset-0 flex flex-col gap-1 p-2">
              <TimeInput value={time} onChange={setTime} />
              <div className="flex min-h-0 flex-1 gap-1">
              <TimeColumn
                label="Hour"
                options={HOURS}
                value={hour}
                onChange={(next) => setTime(`${next}:${minute}`)}
              />
              <TimeColumn
                label="Minute"
                options={MINUTES}
                value={minute}
                onChange={(next) => setTime(`${hour}:${next}`)}
              />
              </div>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 border-t p-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!value}
            onClick={() => {
              onChange("")
              setOpen(false)
            }}
          >
            Clear
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              const now = new Date()
              onChange(
                `${toDay(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}`
              )
            }}
          >
            Now
          </Button>
          <Button
            type="button"
            size="sm"
            className="ml-auto"
            onClick={() => setOpen(false)}
          >
            Done
          </Button>
        </div>
        <p className="text-muted-foreground border-t px-3 py-1.5 text-xs">
          {zone} time
        </p>
      </PopoverContent>
    </Popover>
  )
}

export { DateTimePicker }
