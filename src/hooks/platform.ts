"use client"

import { type QueryClient, useQuery } from "@tanstack/react-query"
import { z } from "zod"
import { request } from "@/components/bio/editor/api"
import {
  FileRecord,
  LinkChange,
  MissingCode,
  Overview,
  Preset,
  Project,
  QrCodeRecord,
  SharedReport,
  URLRecords,
  WebhookRecord,
} from "@/lib/schemas"
import type { PeriodDays } from "@/lib/validations"

const MINUTE = 60_000
const at = encodeURIComponent

/** Path of the API with its query; empty values are left out. */
export function apiPath(
  path: string,
  query: Record<string, string | number | boolean | undefined | null>
) {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(query))
    if (value !== undefined && value !== null && value !== "")
      params.set(name, String(value))
  return params.size ? `${path}?${params}` : path
}

const list = <T extends z.ZodTypeAny>(
  schema: T,
  queryKey: unknown[],
  path: string,
  staleTime = MINUTE
) => ({
  queryKey,
  queryFn: async (): Promise<z.output<T>> => schema.parse(await request(path)),
  staleTime,
})

export const useProjects = () =>
  useQuery(list(z.array(Project), ["projects"], "projects"))
export const usePresets = (enabled = true) =>
  useQuery({ ...list(z.array(Preset), ["presets"], "presets"), enabled })
export const useFiles = (enabled: boolean) =>
  useQuery({ ...list(z.array(FileRecord), ["files"], "files"), enabled })
export const useReports = (enabled: boolean) =>
  useQuery({ ...list(z.array(SharedReport), ["reports"], "reports"), enabled })
export const useWebhooks = (enabled: boolean) =>
  useQuery({
    ...list(z.array(WebhookRecord), ["webhooks"], "webhooks", 0),
    enabled,
  })
export const useQrCodes = (shortCode: string) =>
  useQuery(
    list(
      z.array(QrCodeRecord),
      ["qr-codes", shortCode],
      `urls/${at(shortCode)}/qr-codes`
    )
  )
export const useMissingCodes = (enabled: boolean) =>
  useQuery({
    ...list(z.array(MissingCode), ["missing-codes"], "missing-codes", 0),
    enabled,
  })
export const useHistory = (enabled: boolean, shortCode?: string) =>
  useQuery({
    ...list(
      z.array(LinkChange),
      ["history", shortCode ?? null],
      apiPath("history", { shortCode }),
      0
    ),
    enabled,
  })
export const useDuplicates = (url: string | null) =>
  useQuery({
    ...list(URLRecords, ["duplicates", url], apiPath("duplicates", { url })),
    enabled: !!url,
    retry: false,
  })
export const useOverview = (query: {
  days: PeriodDays
  project?: string
  bots: boolean
}) =>
  useQuery({
    ...list(Overview, ["overview", query], apiPath("overview", query)),
    placeholderData: (previous: Overview | undefined) => previous,
  })

/**
 * Everything that a change of links can make old. "bio" too: merging two links
 * moves the blocks that use them.
 */
export function refreshLinks(client: QueryClient) {
  for (const key of [
    "urls",
    "tags",
    "analytics",
    "bio",
    "projects",
    "history",
    "missing-codes",
    "duplicates",
    "overview",
  ])
    void client.invalidateQueries({ queryKey: [key] })
}
