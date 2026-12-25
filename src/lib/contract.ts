import { initContract } from "@ts-rest/core"
import z from "zod"
import { bioContract } from "./bio-contract"
import { codeParams, pathText, platformContract } from "./platform-contract"
import {
  AliasRecord,
  AnalyticsResult,
  ApiTokenRecord,
  GetUrlsQueryParams,
  ImportResult,
  PaginatedUrlsResponse,
  StatisticsExport,
  URLRecord,
} from "./schemas"
import {
  aliasSchema,
  createTokenSchema,
  createUrlSchema,
  destinationSchema,
  patchUrlSchema,
  periodDays,
  projectName,
  shortCodeValidator,
  tagSchema,
} from "./validations"

const c = initContract()

const APIError = z.object({ error: z.string() })

export const contract = c.router(
  {
    getAllUrls: {
      method: "GET",
      path: "/urls",
      query: GetUrlsQueryParams,
      responses: { 200: PaginatedUrlsResponse },
      summary: "Get all URLs with pagination and filters",
    },
    getUrl: {
      method: "GET",
      path: "/urls/:shortCode",
      pathParams: codeParams,
      responses: { 200: URLRecord, 404: APIError },
      summary: "Get URL by short code",
    },
    createUrl: {
      method: "POST",
      path: "/urls",
      body: createUrlSchema,
      responses: {
        413: APIError,
        201: URLRecord,
        400: APIError,
        500: APIError,
      },
      summary: "Create a new short URL",
    },
    updateUrl: {
      method: "PUT",
      path: "/urls/:shortCode",
      pathParams: codeParams,
      body: z.object({ url: destinationSchema }),
      responses: { 413: APIError, 200: URLRecord, 404: APIError },
      summary: "Update a short URL destination",
    },
    patchUrl: {
      method: "PATCH",
      path: "/urls/:shortCode",
      pathParams: codeParams,
      body: patchUrlSchema,
      responses: {
        413: APIError,
        200: URLRecord,
        400: APIError,
        404: APIError,
        500: APIError,
      },
      summary:
        "Update the star, project, notes, archive, access rules, page before the redirect, social preview, destination rules or variants",
    },
    deleteUrl: {
      method: "DELETE",
      path: "/urls/:shortCode",
      pathParams: codeParams,
      responses: { 204: z.void(), 404: APIError, 409: APIError },
      summary: "Delete a short URL",
    },
    getAllTags: {
      method: "GET",
      path: "/tags",
      responses: { 200: z.array(z.string()) },
      summary: "Get all distinct tags in use",
    },
    addTag: {
      method: "POST",
      path: "/urls/:shortCode/tags",
      pathParams: codeParams,
      body: tagSchema,
      responses: {
        413: APIError,
        201: z.void(),
        400: APIError,
        404: APIError,
        500: APIError,
      },
      summary: "Add a tag to a URL",
    },
    removeTag: {
      method: "DELETE",
      path: "/urls/:shortCode/tags/:tagName",
      pathParams: codeParams.extend({ tagName: pathText }),
      responses: { 204: z.void(), 404: APIError },
      summary: "Remove a tag from a URL",
    },
    addAlias: {
      method: "POST",
      path: "/urls/:shortCode/aliases",
      pathParams: codeParams,
      body: aliasSchema,
      responses: {
        413: APIError,
        201: AliasRecord,
        400: APIError,
        404: APIError,
        500: APIError,
      },
      summary: "Add an alias to a short URL",
    },
    removeAlias: {
      method: "DELETE",
      path: "/urls/:shortCode/aliases/:aliasCode",
      pathParams: codeParams.extend({ aliasCode: pathText }),
      responses: { 204: z.void(), 404: APIError },
      summary: "Remove an alias from a short URL",
    },
    promoteAlias: {
      method: "POST",
      path: "/urls/:shortCode/aliases/:aliasCode/promote",
      pathParams: codeParams.extend({ aliasCode: pathText }),
      body: z.object({}),
      responses: {
        413: APIError,
        200: URLRecord,
        400: APIError,
        404: APIError,
        500: APIError,
      },
      summary: "Promote an alias to be the primary short code",
    },
    getAnalytics: {
      method: "GET",
      path: "/urls/:shortCode/analytics",
      pathParams: codeParams,
      responses: { 200: AnalyticsResult, 404: APIError },
      summary: "Get privacy-preserving aggregated click analytics for a URL",
    },
    exportLinks: {
      method: "GET",
      path: "/export/links",
      responses: {
        200: c.otherResponse({ contentType: "text/csv", body: z.string() }),
      },
      summary: "Download all links as CSV",
    },
    exportAnalytics: {
      method: "GET",
      path: "/export/analytics",
      query: z.object({ shortCode: shortCodeValidator.optional() }),
      responses: {
        200: c.otherResponse({ contentType: "text/csv", body: z.string() }),
      },
      summary:
        "Download daily clicks and their breakdowns as CSV, for one or all links",
    },
    exportStatistics: {
      method: "GET",
      path: "/export/statistics",
      query: z.object({
        days: periodDays.default(30),
        project: projectName.optional(),
      }),
      responses: { 200: StatisticsExport },
      summary:
        "Download the statistics of every link and bio page as one JSON file, with notes that explain it to an AI",
    },
    importLinks: {
      method: "POST",
      path: "/import/links",
      body: z.object({ csv: z.string().max(1_000_000) }),
      responses: {
        413: APIError,
        200: ImportResult,
        400: APIError,
        500: APIError,
      },
      summary: "Create up to 500 links from a CSV; invalid rows are reported",
    },
    listTokens: {
      method: "GET",
      path: "/tokens",
      responses: { 200: z.array(ApiTokenRecord) },
      summary: "List API tokens (admins only, not with a token)",
    },
    createToken: {
      method: "POST",
      path: "/tokens",
      body: createTokenSchema,
      responses: {
        413: APIError,
        201: z.object({ token: z.string(), record: ApiTokenRecord }),
        400: APIError,
      },
      summary: "Create an API token; its value is returned only here",
    },
    revokeToken: {
      method: "DELETE",
      path: "/tokens/:id",
      pathParams: z.object({
        id: z.coerce.number().int().min(1).max(2147483647),
      }),
      responses: { 204: z.void(), 404: APIError },
      summary: "Revoke an API token",
    },
    platform: platformContract,
    bio: bioContract,
  },
  {
    commonResponses: {
      401: APIError,
      403: APIError,
    },
  }
)
