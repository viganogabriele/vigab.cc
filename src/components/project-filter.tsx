"use client"

import { useProjects } from "@/hooks/platform"
import { cn } from "@/lib/utils"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select"

const ALL = "__all__"

export function ProjectFilter({
  value,
  onChange,
  className,
}: {
  value?: string
  onChange: (project?: string) => void
  className?: string
}) {
  const { data: projects = [] } = useProjects()
  return (
    <Select
      value={value ?? ALL}
      onValueChange={(next) => onChange(next === ALL ? undefined : next)}
      disabled={!projects.length && !value}
    >
      <SelectTrigger
        aria-label="Filter by project"
        className={cn("w-full", className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>All projects</SelectItem>
        {projects.map(({ name }) => (
          <SelectItem key={name} value={name}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
