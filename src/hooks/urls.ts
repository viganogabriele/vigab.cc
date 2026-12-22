import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useEffect } from "react"
import { toast } from "sonner"
import { z } from "zod"
import {
  AnalyticsResult,
  PaginatedUrlsResponse,
  type UrlsQueryParams,
} from "@/lib/schemas"

async function fetchUrls(params: UrlsQueryParams) {
  const queryParams = new URLSearchParams()

  if (params.page) queryParams.set("page", params.page.toString())
  if (params.limit) queryParams.set("limit", params.limit.toString())
  if (params.search) queryParams.set("search", params.search)
  if (params.sortBy) queryParams.set("sortBy", params.sortBy)
  if (params.sortOrder) queryParams.set("sortOrder", params.sortOrder)
  if (params.customOnly) queryParams.set("customOnly", "true")
  if (params.brokenOnly) queryParams.set("brokenOnly", "true")
  if (params.bio) queryParams.set("bio", params.bio)
  if (params.tag) queryParams.set("tag", params.tag)

  const response = await fetch(`/api/urls?${queryParams.toString()}`)

  if (!response.ok) {
    throw new Error("Failed to fetch URLs")
  }

  return PaginatedUrlsResponse.parse(await response.json())
}

async function fetchTags(): Promise<string[]> {
  const response = await fetch("/api/tags")
  if (!response.ok) return []
  return z.array(z.string()).parse(await response.json())
}

export function useUrls(
  params: UrlsQueryParams = {},
  { keepPrevious = false, enabled = true } = {}
) {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ["urls", params],
    queryFn: () => fetchUrls(params),
    enabled,
    staleTime: 1000 * 60, // 1 minute
    // Keep the current rows on screen while the next page or filter loads.
    placeholderData: keepPrevious ? keepPreviousData : undefined,
  })

  useEffect(() => {
    if (
      !keepPrevious ||
      !query.data ||
      query.isPlaceholderData ||
      query.isFetching
    )
      return
    const { page, totalPages } = query.data.pagination
    const timer = setTimeout(() => {
      for (const next of new Set([page + 1, page - 1, totalPages, 1])) {
        if (next === page || next < 1 || next > totalPages) continue
        const options = { ...params, page: next }
        void client.prefetchQuery({
          queryKey: ["urls", options],
          queryFn: () => fetchUrls(options),
          staleTime: 60000,
          retry: false,
        })
      }
    }, 120)
    return () => clearTimeout(timer)
  }, [
    client,
    keepPrevious,
    params,
    query.data,
    query.isPlaceholderData,
    query.isFetching,
  ])

  const { error } = query
  useEffect(() => {
    if (error) toast.error("Failed to load your links")
  }, [error])

  return {
    urls: query.data?.urls ?? [],
    pagination: query.data?.pagination,
    loading: query.isLoading,
    updating: query.isPlaceholderData,
    error: query.error,
    refetch: query.refetch,
  }
}

async function fetchAnalytics(shortCode: string) {
  const response = await fetch(
    `/api/urls/${encodeURIComponent(shortCode)}/analytics`
  )
  if (!response.ok) throw new Error("Failed to fetch analytics")
  return AnalyticsResult.parse(await response.json())
}

/**
 * Detailed analytics for a short code. Disabled by default so the main
 * dashboard stays lightweight — pass `enabled` (e.g. when a detail dialog
 * opens) to lazily load it.
 */
export function useAnalytics(shortCode: string | undefined, enabled: boolean) {
  const query = useQuery({
    queryKey: ["analytics", shortCode],
    queryFn: () => fetchAnalytics(shortCode as string),
    enabled: enabled && !!shortCode,
    staleTime: 1000 * 30,
  })
  return {
    analytics: query.data,
    loading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  }
}

export function useAllTags() {
  const query = useQuery({
    queryKey: ["tags"],
    queryFn: fetchTags,
    staleTime: 1000 * 60 * 5, // 5 minutes
  })
  return {
    tags: query.data ?? [],
    loading: query.isLoading,
    refetch: query.refetch,
  }
}
