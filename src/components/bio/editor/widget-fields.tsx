"use client"

import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { toolsList } from "@/lib/widget-data"
import { Choice, Field, SwitchField } from "./fields"
import { type Block, withLook } from "./model"

type Props = {
  block: Block
  update: (change: Partial<Block>, tag?: string) => void
  /** Whether this user may see, and so publish, clicks of short links. */
  readUrls: boolean
}

const widgets = {
  contributions: ContributionsFields,
  location: LocationFields,
  stats: StatsFields,
  now: NowFields,
  tech: TechFields,
  activity: ActivityFields,
  terminal: TerminalFields,
  marquee: MarqueeFields,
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
            placeholder="Europe/London"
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

function TitleField({
  block,
  update,
  placeholder,
}: Pick<Props, "block" | "update"> & { placeholder?: string }) {
  return (
    <Field label="Title (optional)" count={[block.title.length, 80]}>
      {(id) => (
        <Input
          id={id}
          maxLength={80}
          placeholder={placeholder}
          value={block.title}
          onChange={(e) => update({ title: e.target.value }, "title")}
        />
      )}
    </Field>
  )
}

function ContentField({
  block,
  update,
  label,
  hint,
  placeholder,
  code,
}: Pick<Props, "block" | "update"> & {
  label: string
  hint?: string
  placeholder: string
  /** Lines with a syntax, rather than prose. */
  code?: boolean
}) {
  return (
    <Field label={label} hint={hint} count={[block.content?.length ?? 0, 1000]}>
      {(id) => (
        <Textarea
          id={id}
          maxLength={1000}
          rows={4}
          spellCheck={!code}
          className={cn(code && "font-mono")}
          placeholder={placeholder}
          value={block.content ?? ""}
          onChange={(e) =>
            update({ content: e.target.value || null }, "content")
          }
        />
      )}
    </Field>
  )
}

function StatsFields({ block, update, readUrls }: Props) {
  return (
    <>
      <TitleField block={block} update={update} />
      <ContentField
        block={block}
        update={update}
        code
        label="Two to four numbers, one per line"
        hint="Write a name, = and a number. For live ones use stars:owner/repo, repos:username or clicks."
        placeholder={"Talks=12\nStars=stars:owner/repo"}
      />
      {readUrls && (
        <SwitchField
          label="Publish the clicks of all links"
          hint="Needed by “clicks”: everyone will see the total."
          checked={!!block.look?.publish_clicks}
          onChange={(on) =>
            update({
              look: withLook(block, { publish_clicks: on || undefined }),
            })
          }
        />
      )}
    </>
  )
}

function NowFields({ block, update }: Props) {
  return (
    <>
      <TitleField block={block} update={update} placeholder="Now" />
      <ContentField
        block={block}
        update={update}
        label="What you are up to"
        hint="The card shows the day of its last change."
        placeholder="Writing my thesis…"
      />
    </>
  )
}

function TechFields({ block, update }: Props) {
  const chosen = (block.content ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean)
  return (
    <fieldset className="min-w-0 space-y-1.5">
      <legend className="text-sm text-muted-foreground">
        Logos, in the order you choose them
      </legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {toolsList.map((name) => {
          const on = chosen.includes(name)
          return (
            <button
              key={name}
              type="button"
              aria-pressed={on}
              className="h-9 truncate rounded-md border bg-input/10 px-2 text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:border-primary aria-pressed:bg-primary/15"
              onClick={() =>
                update({
                  content:
                    (on
                      ? chosen.filter((other) => other !== name)
                      : [...chosen, name]
                    ).join(", ") || null,
                })
              }
            >
              {name}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

function ActivityFields({ block, update }: Props) {
  return (
    <>
      <Field
        label="GitHub repository"
        hint="Public ones only. The card shows the last three releases."
      >
        {(id) => (
          <Input
            id={id}
            maxLength={140}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            placeholder="owner/repository"
            value={block.content ?? ""}
            onChange={(e) =>
              update(
                {
                  content:
                    e.target.value
                      .trim()
                      .replace(/^https:\/\/github\.com\//, "") || null,
                },
                "content"
              )
            }
          />
        )}
      </Field>
      <TitleField
        block={block}
        update={update}
        placeholder={block.content ?? undefined}
      />
    </>
  )
}

function TerminalFields({ block, update }: Props) {
  return (
    <ContentField
      block={block}
      update={update}
      code
      label="Answers, one command per line"
      hint="The commands are help, projects, cv and contact. Without your own help, it lists the others."
      placeholder={"projects=A URL shortener\ncontact=me@example.com"}
    />
  )
}

function MarqueeFields({ block, update }: Props) {
  return (
    <>
      <TitleField block={block} update={update} />
      <ContentField
        block={block}
        update={update}
        label="Phrases, one per line"
        hint="The line stops while the pointer is on it. The thin sizes make it a strip."
        placeholder={"Open to work\nMilan\nSay hello"}
      />
      <Choice
        label="It runs to the"
        value={block.subtitle === "right" ? "right" : "left"}
        options={[
          { value: "left", label: "Left" },
          { value: "right", label: "Right" },
        ]}
        onChange={(side) =>
          update({ subtitle: side === "right" ? side : null })
        }
      />
    </>
  )
}
