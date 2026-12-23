"use client"

import { X } from "lucide-react"
import { useState } from "react"
import { useProjects } from "@/hooks/platform"
import { IconButton } from "./icon-button"
import { Input } from "./ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select"

const NONE = "__none__"
const NEW = "__new__"

/** Picks a project, or makes one by typing its name in the same place. */
export function ProjectSelect({
  id,
  value,
  onChange,
}: {
  id?: string
  /** Empty without a project. */
  value: string
  onChange: (project: string) => void
}) {
  const { data: projects = [] } = useProjects()
  const [typing, setTyping] = useState(false)
  if (typing)
    return (
      <div className="relative">
        <Input
          id={id}
          aria-label="Name of the new project"
          placeholder="Name of the new project"
          autoFocus
          maxLength={50}
          className="pr-10"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <IconButton
          label="Choose an existing project"
          className="absolute top-1/2 right-1 size-7 -translate-y-1/2"
          onClick={() => {
            onChange("")
            setTyping(false)
          }}
        >
          <X />
        </IconButton>
      </div>
    )
  const names = projects.map(({ name }) => name)
  return (
    <Select
      value={value || NONE}
      onValueChange={(next) => {
        if (next !== NEW) return onChange(next === NONE ? "" : next)
        onChange("")
        setTyping(true)
      }}
    >
      <SelectTrigger id={id} aria-label="Project" className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>No project</SelectItem>
        {(value && !names.includes(value) ? [value, ...names] : names).map(
          (name) => (
            <SelectItem key={name} value={name}>
              {name}
            </SelectItem>
          )
        )}
        <SelectItem value={NEW}>New project…</SelectItem>
      </SelectContent>
    </Select>
  )
}
