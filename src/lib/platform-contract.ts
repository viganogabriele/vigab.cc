import { initContract } from "@ts-rest/core"
import z from "zod"
import {
  FileRecord,
  LinkChange,
  MissingCode,
  Overview,
  Preset,
  Project,
  QrCodeRecord,
  SharedReport,
  URLRecord,
  WebhookRecord,
} from "./schemas"
import {
  bulkEditSchema,
  createReportSchema,
  createWebhookSchema,
  destinationSchema,
  PRESET_KINDS,
  periodDays,
  presetName,
  projectName,
  qrCodeSchema,
  shortCodeValidator,
} from "./validations"

const c = initContract()
const APIError = z.object({ error: z.string() })
const failures = { 400: APIError, 404: APIError, 500: APIError }
const id = z.object({ id: z.coerce.number().int().min(1).max(2147483647) })

/** ts-rest passes path parameters still percent-encoded. */
export const pathText = z.string().transform((text) => {
  try {
    return decodeURIComponent(text)
  } catch {
    // A malformed "%" is not the name of anything, and this never is either.
    return "\ufffd"
  }
})
export const codeParams = z.object({ shortCode: pathText })

/** Everything around the links: projects, history, codes, numbers, webhooks. */
export const platformContract = c.router({
  listProjects: {
    method: "GET",
    path: "/projects",
    responses: { 200: z.array(Project) },
    summary: "List projects with how many links and bio pages they hold",
  },
  renameProject: {
    method: "POST",
    path: "/projects/rename",
    body: z
      .object({
        from: projectName,
        to: projectName.nullable(),
        merge: z
          .boolean()
          .default(true)
          .describe("False refuses a name that is already in use, with a 409"),
      })
      .strict(),
    responses: { 413: APIError, 204: z.void(), ...failures, 409: APIError },
    summary:
      "Rename a project or merge it into another; null takes its links out",
  },
  findDuplicates: {
    method: "GET",
    path: "/duplicates",
    query: z.object({ url: destinationSchema }),
    responses: { 200: z.array(URLRecord) },
    summary: "Find links that already lead to an address",
  },
  bulkEdit: {
    method: "POST",
    path: "/bulk",
    body: bulkEditSchema,
    responses: {
      413: APIError,
      200: z.object({ changed: z.number().int() }),
      ...failures,
    },
    summary:
      "Change tags, project, archive or part of the address of many links, or delete them",
  },
  listChanges: {
    method: "GET",
    path: "/history",
    query: z.object({
      shortCode: shortCodeValidator.optional(),
      before: z.coerce
        .number()
        .int()
        .positive()
        .optional()
        .describe("Id of the last change already seen"),
    }),
    responses: { 200: z.array(LinkChange) },
    summary: "List changes and deletions of links, newest first",
  },
  undoChange: {
    method: "POST",
    path: "/history/:id/undo",
    pathParams: id,
    body: z.object({}),
    responses: { 413: APIError, 200: URLRecord, ...failures },
    summary: "Take back a change, or bring back a deleted link",
  },
  listMissing: {
    method: "GET",
    path: "/missing-codes",
    responses: { 200: z.array(MissingCode) },
    summary: "List addresses people asked for that lead nowhere",
  },
  dismissMissing: {
    method: "DELETE",
    path: "/missing-codes/:code",
    pathParams: z.object({ code: pathText }),
    responses: { 204: z.void(), 404: APIError },
    summary: "Forget an address that leads nowhere",
  },
  listQrCodes: {
    method: "GET",
    path: "/urls/:shortCode/qr-codes",
    pathParams: codeParams,
    responses: { 200: z.array(QrCodeRecord), 404: APIError },
    summary: "List the QR codes of a link, one for each place, with scans",
  },
  addQrCode: {
    method: "POST",
    path: "/urls/:shortCode/qr-codes",
    pathParams: codeParams,
    body: qrCodeSchema,
    responses: { 413: APIError, 201: QrCodeRecord, ...failures },
    summary: "Add a QR code for one place, counted on its own",
  },
  changeQrCode: {
    method: "PATCH",
    path: "/qr-codes/:id",
    pathParams: id,
    body: qrCodeSchema,
    responses: { 413: APIError, 204: z.void(), ...failures },
    summary: "Change the name or the look of a QR code; its address stays",
  },
  removeQrCode: {
    method: "DELETE",
    path: "/qr-codes/:id",
    pathParams: id,
    responses: { 204: z.void(), 404: APIError },
    summary:
      "Stop counting a QR code on its own; printed copies keep opening the link",
  },
  listPresets: {
    method: "GET",
    path: "/presets",
    responses: { 200: z.array(Preset) },
    summary: "List saved campaign fields, QR styles and bio looks",
  },
  savePreset: {
    method: "PUT",
    path: "/presets/:kind/:name",
    pathParams: z.object({
      kind: z.enum(PRESET_KINDS),
      name: pathText.pipe(presetName),
    }),
    body: z.record(z.unknown()),
    responses: { 413: APIError, 204: z.void(), ...failures },
    summary: "Save or replace a preset",
  },
  removePreset: {
    method: "DELETE",
    path: "/presets/:kind/:name",
    pathParams: z.object({ kind: z.enum(PRESET_KINDS), name: pathText }),
    responses: { 204: z.void(), 404: APIError },
    summary: "Delete a preset",
  },
  listFiles: {
    method: "GET",
    path: "/files",
    responses: { 200: z.array(FileRecord) },
    summary: "List stored PDF files",
  },
  createFile: {
    method: "POST",
    path: "/files",
    body: z.union([
      z
        .object({
          filename: z.string().min(1).max(200),
          /** Base64. */
          data: z.string().max(4_200_000),
        })
        .strict(),
      z.object({ from_url: destinationSchema }).strict(),
    ]),
    responses: {
      413: APIError,
      201: z.object({ url: z.string() }),
      ...failures,
    },
    summary: "Store a PDF of up to 3 MB, sent in base64 or copied from a URL",
  },
  removeFile: {
    method: "DELETE",
    path: "/files/:name",
    responses: { 204: z.void(), 404: APIError },
    summary: "Delete a stored PDF; its address stops working",
  },
  getOverview: {
    method: "GET",
    path: "/overview",
    query: z.object({
      days: periodDays.default(30),
      project: projectName.optional(),
      bots: z.enum(["true", "false"]).default("false"),
    }),
    responses: { 200: Overview },
    summary:
      "Get clicks, scans, conversions and top links of all links or a project, next to the period before",
  },
  recordConversion: {
    method: "POST",
    path: "/conversions",
    body: z
      .object({
        ref: z
          .string()
          .min(1)
          .max(220)
          .describe("Value of ?vgb= that the destination received"),
        event: z
          .string()
          .trim()
          .regex(/^[\w-]{1,40}$/, "Use a short name like signup"),
      })
      .strict(),
    responses: { 413: APIError, 204: z.void(), 400: APIError, 404: APIError },
    summary: "Report that a click led to something, such as a signup",
  },
  listReports: {
    method: "GET",
    path: "/reports",
    responses: { 200: z.array(SharedReport) },
    summary: "List the read-only reports that can be opened without an account",
  },
  createReport: {
    method: "POST",
    path: "/reports",
    body: createReportSchema,
    responses: {
      413: APIError,
      201: z.object({ url: z.string(), record: SharedReport }),
      ...failures,
    },
    summary: "Create a read-only report; its address is returned only here",
  },
  removeReport: {
    method: "DELETE",
    path: "/reports/:id",
    pathParams: id,
    responses: { 204: z.void(), 404: APIError },
    summary: "Close a read-only report",
  },
  listWebhooks: {
    method: "GET",
    path: "/webhooks",
    responses: { 200: z.array(WebhookRecord) },
    summary: "List webhooks (admins only, not with a token)",
  },
  createWebhook: {
    method: "POST",
    path: "/webhooks",
    body: createWebhookSchema,
    responses: {
      413: APIError,
      201: z.object({ secret: z.string(), record: WebhookRecord }),
      ...failures,
    },
    summary: "Create a webhook; its secret is returned only here",
  },
  testWebhook: {
    method: "POST",
    path: "/webhooks/:id/test",
    pathParams: id,
    body: z.object({}),
    responses: {
      413: APIError,
      200: z.object({
        ok: z.boolean(),
        status: z.number().nullable(),
        error: z.string().nullable(),
      }),
      404: APIError,
    },
    summary: "Send a test message to a webhook",
  },
  removeWebhook: {
    method: "DELETE",
    path: "/webhooks/:id",
    pathParams: id,
    responses: { 204: z.void(), 404: APIError },
    summary: "Delete a webhook",
  },
})
