"use client"

import { Input } from "@/components/ui/input"
import { Choice, Field } from "./fields"
import type { Block } from "./model"

type Props = {
  block: Block
  update: (change: Partial<Block>, tag?: string) => void
}

const widgets = {
  contributions: ContributionsFields,
  location: LocationFields,
} satisfies Partial<Record<Block["block_type"], (props: Props) => unknown>>

/** The own fields of a block that gives title and subtitle another meaning. */
export const widgetFields = (type: Block["block_type"]) =>
  type in widgets ? widgets[type as keyof typeof widgets] : null

function ContributionsFields({ block, update }: Props) {
  return (
    <>
      <Field
        label="GitHub username"
        hint="The calendar of the last year, with public numbers only. It is read again every four hours."
      >
        {(id) => (
          <Input
            id={id}
            maxLength={39}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            placeholder="octocat"
            value={block.title}
            onChange={(e) =>
              update(
                { title: e.target.value.trim().replace(/^@/, "") },
                "title"
              )
            }
          />
        )}
      </Field>
      <Choice
        label="Show as"
        value={block.subtitle === "skyline" ? "skyline" : "flat"}
        options={[
          { value: "flat", label: "Calendar" },
          { value: "skyline", label: "Skyline in 3D" },
        ]}
        onChange={(subtitle) => update({ subtitle })}
      />
    </>
  )
}

function LocationFields({ block, update }: Props) {
  return (
    <>
      <Field label="City" count={[block.title.length, 80]}>
        {(id) => (
          <Input
            id={id}
            maxLength={80}
            autoComplete="off"
            placeholder="Milan"
            value={block.title}
            onChange={(e) => update({ title: e.target.value }, "title")}
          />
        )}
      </Field>
      <Field
        label="Latitude and longitude"
        hint="Copy them from a map. They are rounded to about 10 km, so they never tell your address."
      >
        {(id) => (
          <Input
            id={id}
            maxLength={60}
            autoComplete="off"
            spellCheck={false}
            placeholder="45.5, 9.2"
            value={block.subtitle ?? ""}
            onChange={(e) =>
              update({ subtitle: e.target.value || null }, "subtitle")
            }
          />
        )}
      </Field>
      <Field
        label="Time zone"
        hint="It sets the time on the card. New cards start with the one of this device."
      >
        {(id) => (
          <Input
            id={id}
            maxLength={80}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            placeholder="Europe/Rome"
            value={block.content ?? ""}
            onChange={(e) =>
              update({ content: e.target.value.trim() || null }, "content")
            }
          />
        )}
      </Field>
    </>
  )
}
