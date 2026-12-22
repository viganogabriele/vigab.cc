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
