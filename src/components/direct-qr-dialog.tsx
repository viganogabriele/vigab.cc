"use client"

import { useId, useState } from "react"
import { type QrContent, qrText } from "@/lib/qr-content"
import { QrStudio, useQrStyle } from "./qr-studio"
import { Checkbox } from "./ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select"
import { Textarea } from "./ui/textarea"

type Kind = Exclude<QrContent["kind"], "link">
type Fields = Record<string, string>

const KINDS: Record<
  Kind,
  {
    label: string
    fields: { name: string; label: string; hint?: string; long?: boolean }[]
  }
> = {
  wifi: {
    label: "Wi-Fi",
    fields: [
      { name: "ssid", label: "Name of the network" },
      { name: "password", label: "Password" },
    ],
  },
  contact: {
    label: "Contact",
    fields: [
      { name: "name", label: "Name" },
      { name: "phone", label: "Phone", hint: "+39 …" },
      { name: "email", label: "Email" },
      { name: "organization", label: "Organization" },
      { name: "title", label: "Role" },
      { name: "url", label: "Website", hint: "https://…" },
    ],
  },
  whatsapp: {
    label: "WhatsApp",
    fields: [
      { name: "phone", label: "Phone", hint: "+39 …" },
      { name: "message", label: "Message", long: true },
    ],
  },
  sms: {
    label: "SMS",
    fields: [
      { name: "phone", label: "Phone", hint: "+39 …" },
      { name: "message", label: "Message", long: true },
    ],
  },
  email: {
    label: "Email",
    fields: [
      { name: "to", label: "To" },
      { name: "subject", label: "Subject" },
      { name: "body", label: "Message", long: true },
    ],
  },
  place: {
    label: "Place on the map",
    fields: [
      { name: "latitude", label: "Latitude", hint: "45.4781" },
      { name: "longitude", label: "Longitude", hint: "9.2272" },
    ],
  },
  text: {
    label: "Text",
    fields: [{ name: "text", label: "Text", long: true }],
  },
}

function Content({
  kind,
  setKind,
  values,
  setValues,
}: {
  kind: Kind
  setKind: (kind: Kind) => void
  values: Fields
  setValues: (values: Fields) => void
}) {
  const id = useId()
  const set = (name: string, value: string) =>
    setValues({ ...values, [name]: value })
  return (
    <div className="flex flex-col gap-3">
      <Select value={kind} onValueChange={(value) => setKind(value as Kind)}>
        <SelectTrigger aria-label="What the code holds" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(KINDS).map(([value, { label }]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="grid gap-3 sm:grid-cols-2">
        {KINDS[kind].fields.map((field) => (
          <div
            key={field.name}
            className={
              field.long
                ? "flex flex-col gap-1.5 sm:col-span-2"
                : "flex flex-col gap-1.5"
            }
          >
            <Label htmlFor={`${id}-${field.name}`}>{field.label}</Label>
            {field.long ? (
              <Textarea
                id={`${id}-${field.name}`}
                maxLength={600}
                value={values[field.name] ?? ""}
                onChange={(e) => set(field.name, e.target.value)}
              />
            ) : (
              <Input
                id={`${id}-${field.name}`}
                autoComplete="off"
                maxLength={200}
                placeholder={field.hint}
                disabled={
                  field.name === "password" && values.security === "nopass"
                }
                value={values[field.name] ?? ""}
                onChange={(e) => set(field.name, e.target.value)}
              />
            )}
          </div>
        ))}
        {kind === "wifi" && (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-security`}>Protection</Label>
              <Select
                value={values.security ?? "WPA"}
                onValueChange={(value) => set("security", value)}
              >
                <SelectTrigger id={`${id}-security`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="WPA">WPA, WPA2 or WPA3</SelectItem>
                  <SelectItem value="WEP">WEP</SelectItem>
                  <SelectItem value="nopass">No password</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2 self-end pb-2">
              <Checkbox
                id={`${id}-hidden`}
                checked={values.hidden === "yes"}
                onCheckedChange={(checked) =>
                  set("hidden", checked === true ? "yes" : "")
                }
              />
              <Label htmlFor={`${id}-hidden`} className="font-normal">
                Hidden network
              </Label>
            </div>
          </>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        This content is inside the code itself: it works offline and nothing is
        sent or saved here, but it cannot be changed or counted after printing.
      </p>
    </div>
  )
}

/** Fills the fields nobody typed in, so the text is built from full records. */
function contentOf(kind: Kind, values: Fields): QrContent {
  const text = (name: string) => values[name] ?? ""
  const fields = Object.fromEntries(
    KINDS[kind].fields.map(({ name }) => [name, text(name)])
  )
  return {
    kind,
    ...fields,
    ...(kind === "wifi" && {
      security: values.security ?? "WPA",
      hidden: values.hidden === "yes",
    }),
  } as QrContent
}

/** Codes for things that are not links. */
export function DirectQrDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [style, setStyle] = useQrStyle()
  const [kind, setKind] = useState<Kind>("wifi")
  const [values, setValues] = useState<Fields>({})
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto md:max-w-4xl">
        <DialogHeader>
          <DialogTitle>QR code without a link</DialogTitle>
          <DialogDescription>
            Wi-Fi, contacts, messages and more, right inside the code.
          </DialogDescription>
        </DialogHeader>
        <QrStudio
          data={qrText(contentOf(kind, values))}
          name={kind}
          style={style}
          onStyle={setStyle}
          first={{
            label: "Content",
            start: true,
            panel: (
              <Content
                kind={kind}
                setKind={setKind}
                values={values}
                setValues={setValues}
              />
            ),
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
