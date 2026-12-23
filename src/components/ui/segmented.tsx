"use client"

import type * as React from "react"
import { ToggleGroup } from "radix-ui"

import { cn } from "@/lib/utils"

/** The bar and its buttons; the tabs share them, so all switches look alike. */
const segmentedBar =
  "bg-muted text-muted-foreground inline-flex h-9 w-fit items-center gap-1 rounded-lg p-1"
const segmentedItem =
  "hover:text-foreground focus-visible:ring-ring/50 inline-flex h-full flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0"

/** One of a few options, all visible. Choosing never moves anything. */
function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
  iconOnly,
}: {
  label: string
  value: T
  options: readonly { value: T; label: string; icon?: React.ReactNode }[]
  onChange: (value: T) => void
  className?: string
  /** Shows only the icons, with the labels as their names. */
  iconOnly?: boolean
}) {
  return (
    <ToggleGroup.Root
      type="single"
      aria-label={label}
      value={value}
      // Pressing the chosen one again would clear it.
      onValueChange={(next) => next && onChange(next as T)}
      className={cn(segmentedBar, className)}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          aria-label={iconOnly ? option.label : undefined}
          title={iconOnly ? option.label : undefined}
          className={cn(
            segmentedItem,
            "data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm"
          )}
        >
          {option.icon}
          {!iconOnly && option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  )
}

export { Segmented, segmentedBar, segmentedItem }
