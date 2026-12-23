"use client"

import { useQueryClient } from "@tanstack/react-query"
import { Save } from "lucide-react"
import { useId, useState } from "react"
import { toast } from "sonner"
import { usePresets } from "@/hooks/platform"
import { readUtm, UTM_FIELDS, writeUtm } from "@/lib/redirect-url"
import { utmPresetSchema } from "@/lib/validations"
import { request } from "./bio/editor/api"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select"

const PLACEHOLDERS = {
  source: "newsletter",
  medium: "email",
  campaign: "spring",
  term: "keyword",
  content: "header-button",
}

/** Fields that come back in every campaign, saved with a name. */
function Presets({
  url,
  onChange,
}: {
  url: string
  onChange: (url: string) => void
}) {
  const client = useQueryClient()
  const { data: presets = [] } = usePresets()
  const saved = presets.filter(({ kind }) => kind === "utm")
  const values = readUtm(url)
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const apply = (chosen: string) => {
    const preset = saved.find((item) => item.name === chosen)
    if (!preset) return
    const fields = utmPresetSchema.parse(preset.data)
    onChange(
      UTM_FIELDS.reduce(
        (next, field) => writeUtm(next, field, fields[field]),
        url
      )
    )
  }
  const save = async () => {
    setBusy(true)
    try {
      await request(
        `presets/utm/${encodeURIComponent(name.trim())}`,
        "PUT",
        values
      )
      await client.invalidateQueries({ queryKey: ["presets"] })
      toast.success("Preset saved")
      setName("")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "It did not work")
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap gap-2 border-t pt-3 sm:col-span-2">
      <Select value="" onValueChange={apply} disabled={!saved.length}>
        <SelectTrigger aria-label="Use a preset" className="w-full sm:w-40">
          <SelectValue
            placeholder={saved.length ? "Use a preset" : "No presets yet"}
          />
        </SelectTrigger>
        <SelectContent>
          {saved.map((preset) => (
            <SelectItem key={preset.name} value={preset.name}>
              {preset.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        aria-label="Name of the preset"
        placeholder="Save these as…"
        maxLength={60}
        className="min-w-0 flex-1"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Button
        type="button"
        variant="outline"
        disabled={
          busy || !name.trim() || !UTM_FIELDS.some((field) => values?.[field])
        }
        onClick={save}
      >
        <Save />
        Save
      </Button>
    </div>
  )
}

/** Edits the utm_* parameters inside a destination URL. */
export function UtmFields({
  url,
  onChange,
}: {
  url: string
  onChange: (url: string) => void
}) {
  const id = useId()
  const values = readUtm(url)
  if (!values)
    return (
      <p className="text-xs text-muted-foreground">
        Enter the destination first.
      </p>
    )
  return (
    <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
      {UTM_FIELDS.map((field) => (
        <div key={field} className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-${field}`} className="capitalize">
            {field}
          </Label>
          <Input
            id={`${id}-${field}`}
            value={values[field]}
            onChange={(e) => onChange(writeUtm(url, field, e.target.value))}
            placeholder={PLACEHOLDERS[field]}
          />
        </div>
      ))}
      <Presets url={url} onChange={onChange} />
    </div>
  )
}
