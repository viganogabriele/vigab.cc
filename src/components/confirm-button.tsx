"use client"

import type { ReactNode } from "react"
import { Button } from "./ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover"

/** Asks once more, next to the button, before something is lost. */
export function ConfirmButton({
  title,
  detail,
  action,
  disabled,
  onConfirm,
  children,
}: {
  title: string
  detail: string
  action: string
  disabled?: boolean
  onConfirm: () => void
  /** The button that opens the question. */
  children: ReactNode
}) {
  return (
    <Popover>
      <PopoverTrigger asChild disabled={disabled}>
        {children}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 space-y-3" aria-label={title}>
        <p className="text-sm">
          <span className="font-medium break-words">{title}</span>
          <span className="mt-1 block text-xs text-muted-foreground">
            {detail}
          </span>
        </p>
        <Button
          variant="destructive"
          size="sm"
          className="w-full"
          disabled={disabled}
          onClick={onConfirm}
        >
          {action}
        </Button>
      </PopoverContent>
    </Popover>
  )
}
