"use client"

import { ArrowUp, Plus, Shuffle, X } from "lucide-react"
import { nanoid } from "nanoid"
import { useId, useState } from "react"
import { SYSTEMS, type System } from "@/lib/click-dimensions"
import {
  type LinkSettingsDraft,
  newTarget,
  type TargetDraft,
  targetProblem,
  toLocalInput,
  toTarget,
  toVariant,
  type VariantDraft,
  variantsProblem,
} from "@/lib/link-access-draft"
import { chooseDestination } from "@/lib/redirect-url"
import { displayUrl } from "@/lib/utils"
import { TARGET_DEVICES } from "@/lib/validations"
import { IconButton } from "./icon-button"
import { Button } from "./ui/button"
import { DateTimePicker } from "./ui/date-time-picker"
import { Disclosure } from "./ui/disclosure"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select"
import { Toggle } from "./ui/toggle"

type Props = {
  draft: LinkSettingsDraft
  onChange: (draft: LinkSettingsDraft) => void
}

/** Monday first, with the numbers that dates use. */
const DAYS = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [0, "Sun"],
] as const

const toggled = <T,>(order: readonly T[], list: readonly T[], item: T) =>
  order.filter((other) =>
    other === item ? !list.includes(item) : list.includes(other)
  )

function Choices<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly (readonly [T, string])[]
  value: readonly T[]
  onChange: (value: T[]) => void
}) {
  return (
    <fieldset className="flex flex-wrap gap-1">
      <legend className="sr-only">{label}</legend>
      {options.map(([option, name]) => (
        <Toggle
          key={option}
          size="sm"
          variant="outline"
          pressed={value.includes(option)}
          onPressedChange={() =>
            onChange(
              toggled(
                options.map(([item]) => item),
                value,
                option
              )
            )
          }
        >
          {name}
        </Toggle>
      ))}
    </fieldset>
  )
}

const same = <T extends string>(names: readonly T[]) =>
  names.map((name) => [name, name] as const)

const toDate = (typed: string) => (typed ? new Date(typed) : null)

const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
})

/** The dates and hours of a rule in a few words. */
function schedule({ days, hoursFrom, hoursTo, from, until }: TargetDraft) {
  return (
    [
      days.length &&
        DAYS.filter(([day]) => days.includes(day))
          .map(([, name]) => name)
          .join(" "),
      hoursFrom && hoursTo && `${hoursFrom}–${hoursTo}`,
      from && `from ${shortDate.format(from)}`,
      until && `until ${shortDate.format(until)}`,
    ]
      .filter(Boolean)
      .join(", ") || "Any time"
  )
}

function Rule({
  rule,
  number,
  first,
  patch,
  up,
  remove,
}: {
  rule: TargetDraft
  number: number
  first: boolean
  patch: (values: Partial<TargetDraft>) => void
  up: () => void
  remove: () => void
}) {
  const id = useId()
  const problem = targetProblem(rule)
  const text = (
    name: "countries" | "languages" | "sources",
    label: string,
    placeholder: string
  ) => (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={`${id}-${name}`} className="text-xs">
        {label}
      </Label>
      <Input
        id={`${id}-${name}`}
        autoCapitalize="none"
        autoComplete="off"
        placeholder={placeholder}
        value={rule[name]}
        onChange={(e) => patch({ [name]: e.target.value })}
      />
    </div>
  )
  return (
    <fieldset className="flex flex-col gap-2.5 rounded-md border p-3">
      <legend className="sr-only">Rule {number}</legend>
      <div className="flex items-center gap-1">
        <span className="mr-auto text-sm font-medium">Rule {number}</span>
        <IconButton
          label={`Move rule ${number} up`}
          disabled={first}
          onClick={up}
        >
          <ArrowUp />
        </IconButton>
        <IconButton label={`Remove rule ${number}`} onClick={remove}>
          <X />
        </IconButton>
      </div>
      <Choices
        label={`Devices of rule ${number}`}
        options={same(TARGET_DEVICES)}
        value={rule.devices}
        onChange={(devices) => patch({ devices })}
      />
      <Choices
        label={`Systems of rule ${number}`}
        options={same(SYSTEMS)}
        value={rule.systems}
        onChange={(systems) => patch({ systems })}
      />
      <div className="grid gap-2 sm:grid-cols-3">
        {text("countries", "Countries", "Any, or IT, CH")}
        {text("languages", "Languages", "Any, or it, en")}
        {text("sources", "Coming from", "Any, or instagram.com")}
      </div>
      <Disclosure title="Days and hours" summary={schedule(rule)}>
        <div className="flex flex-col gap-2.5">
          <Choices
            label={`Days of rule ${number}`}
            options={DAYS}
            value={rule.days}
            onChange={(days) => patch({ days })}
          />
          <div className="flex items-center gap-2 text-sm">
            <Input
              aria-label="From this hour"
              placeholder="09:00"
              maxLength={5}
              className="w-20 text-center"
              value={rule.hoursFrom}
              onChange={(e) => patch({ hoursFrom: e.target.value })}
            />
            to
            <Input
              aria-label="Until this hour"
              placeholder="18:00"
              maxLength={5}
              className="w-20 text-center"
              value={rule.hoursTo}
              onChange={(e) => patch({ hoursTo: e.target.value })}
            />
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              {rule.timeZone.replaceAll("_", " ")}
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor={`${id}-from`} className="text-xs">
                From this date
              </Label>
              <DateTimePicker
                id={`${id}-from`}
                value={toLocalInput(rule.from)}
                onChange={(from) => patch({ from: toDate(from) })}
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor={`${id}-until`} className="text-xs">
                Until this date
              </Label>
              <DateTimePicker
                id={`${id}-until`}
                defaultTime="23:59"
                value={toLocalInput(rule.until)}
                onChange={(until) => patch({ until: toDate(until) })}
              />
            </div>
          </div>
        </div>
      </Disclosure>
      <Input
        aria-label={`Destination of rule ${number}`}
        aria-describedby={problem ? `${id}-problem` : undefined}
        type="url"
        placeholder="They go to https://…"
        value={rule.url}
        onChange={(e) => patch({ url: e.target.value })}
      />
      {/* Keeps its line, so typing never moves the rules below. */}
      <p id={`${id}-problem`} className="min-h-4 text-xs text-muted-foreground">
        {problem}
      </p>
    </fieldset>
  )
}

/** Shows where a made-up visitor would go, before anything is saved. */
function Simulator({
  draft,
  destination,
}: {
  draft: LinkSettingsDraft
  destination: string
}) {
  const [device, setDevice] =
    useState<(typeof TARGET_DEVICES)[number]>("Mobile")
  const [system, setSystem] = useState<System>("iOS")
  const [country, setCountry] = useState("US")
  const [language, setLanguage] = useState("en")
  const [source, setSource] = useState("")
  const [when, setWhen] = useState("")
  const rules = draft.targets.filter((target) => !targetProblem(target))
  const variants = variantsProblem(draft.variants)
    ? []
    : draft.variants.map(toVariant)
  const { url, rule } = chooseDestination(
    { originalUrl: destination, targets: rules.map(toTarget) },
    {
      device,
      system,
      country: country.trim().toUpperCase(),
      languages: [language.trim().toLowerCase()],
      sources: [source.trim().toLowerCase()],
      now: toDate(when) ?? new Date(),
    },
    0
  )
  const number = rule === null ? null : draft.targets.indexOf(rules[rule]) + 1
  return (
    <div className="flex flex-col gap-2.5">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Select
          value={device}
          onValueChange={(value) => setDevice(value as typeof device)}
        >
          <SelectTrigger aria-label="Device" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TARGET_DEVICES.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={system}
          onValueChange={(value) => setSystem(value as System)}
        >
          <SelectTrigger aria-label="System" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SYSTEMS.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          aria-label="Country"
          placeholder="Country, like IT"
          maxLength={2}
          value={country}
          onChange={(e) => setCountry(e.target.value)}
        />
        <Input
          aria-label="Language"
          placeholder="Language, like it"
          maxLength={3}
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
        />
        <Input
          aria-label="Coming from"
          placeholder="Coming from…"
          value={source}
          onChange={(e) => setSource(e.target.value)}
        />
        <DateTimePicker
          aria-label="At this moment"
          placeholder="Now"
          value={when}
          onChange={setWhen}
        />
      </div>
      <output className="flex min-w-0 flex-col rounded-md bg-muted/60 px-3 py-2 text-sm">
        <span className="text-xs text-muted-foreground">
          {number
            ? `Rule ${number} decides`
            : variants.length
              ? "No rule matches: the split decides"
              : "No rule matches: the normal destination"}
        </span>
        <span className="truncate">
          {!number && variants.length
            ? variants.map(({ name }) => name).join(" or ")
            : displayUrl(url) || "Enter the destination first"}
        </span>
      </output>
    </div>
  )
}

/** Other destinations for some visitors, days or places. */
export function LinkTargetFields({
  draft,
  destination,
  onChange,
}: Props & { destination: string }) {
  const { targets } = draft
  const update = (next: TargetDraft[]) => onChange({ ...draft, targets: next })
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        Send some visitors elsewhere: by device, country, language, day, or
        where they come from. The first rule that matches wins.
      </p>
      {targets.map((rule, index) => (
        <Rule
          key={rule.key}
          rule={rule}
          number={index + 1}
          first={index === 0}
          patch={(values) =>
            update(
              targets.map((t) => (t.key === rule.key ? { ...t, ...values } : t))
            )
          }
          up={() => {
            const next = [...targets]
            next.splice(index - 1, 0, ...next.splice(index, 1))
            update(next)
          }}
          remove={() => update(targets.filter((t) => t.key !== rule.key))}
        />
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="self-start"
        disabled={targets.length >= 20}
        onClick={() => update([...targets, newTarget()])}
      >
        <Plus /> Add rule
      </Button>
      {targets.length > 0 && (
        <Disclosure title="Try it" summary="Where would someone go?">
          <Simulator draft={draft} destination={destination} />
        </Disclosure>
      )}
    </div>
  )
}

/** Several destinations that share the clicks. */
export function LinkVariantFields({
  draft,
  destination,
  onChange,
}: Props & { destination: string }) {
  const { variants } = draft
  const update = (next: VariantDraft[]) =>
    onChange({ ...draft, variants: next })
  const variant = (name: string, url = ""): VariantDraft => ({
    key: nanoid(),
    name,
    url,
    weight: "50",
  })
  const total = variants.reduce(
    (sum, { weight }) => sum + (Number(weight) || 0),
    0
  )
  if (!variants.length)
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-xs text-muted-foreground">
          Share the clicks between two or more destinations and compare the
          results. The same visitor gets the same one all day.
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => update([variant("A", destination), variant("B")])}
        >
          <Shuffle /> Split the clicks
        </Button>
      </div>
    )
  return (
    <div className="flex flex-col gap-2">
      {variants.map((item, index) => {
        const set = (values: Partial<VariantDraft>) =>
          update(
            variants.map((v) => (v.key === item.key ? { ...v, ...values } : v))
          )
        return (
          <div key={item.key} className="flex items-center gap-1.5">
            <Input
              aria-label={`Name of variant ${index + 1}`}
              className="w-20 shrink-0"
              maxLength={40}
              value={item.name}
              onChange={(e) => set({ name: e.target.value })}
            />
            <Input
              aria-label={`Destination of variant ${index + 1}`}
              type="url"
              placeholder="https://…"
              className="min-w-0 flex-1"
              value={item.url}
              onChange={(e) => set({ url: e.target.value })}
            />
            <Input
              aria-label={`Share of variant ${index + 1}`}
              inputMode="numeric"
              maxLength={3}
              className="w-14 shrink-0 text-right"
              value={item.weight}
              onChange={(e) => set({ weight: e.target.value })}
            />
            <span className="w-9 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {total ? Math.round((Number(item.weight) / total) * 100) || 0 : 0}
              %
            </span>
            <IconButton
              label={`Remove variant ${index + 1}`}
              onClick={() =>
                // One destination alone is not a split any more.
                update(
                  variants.length > 2
                    ? variants.filter((v) => v.key !== item.key)
                    : []
                )
              }
            >
              <X />
            </IconButton>
          </div>
        )
      })}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="self-start"
        disabled={variants.length >= 10}
        onClick={() =>
          update([
            ...variants,
            variant(String.fromCharCode(65 + variants.length)),
          ])
        }
      >
        <Plus /> Add variant
      </Button>
      <p className="min-h-4 text-xs text-muted-foreground">
        {variantsProblem(variants) ??
          "The normal destination is not used while the split is on."}
      </p>
    </div>
  )
}
