import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { register } from "./instrumentation"

const { initialize, retry, startDailyPurge, ...started } = vi.hoisted(() => ({
  initialize: vi.fn(async () => {}),
  retry: vi.fn(),
  startDailyPurge: vi.fn(),
  checkSettings: vi.fn(),
  startDailyJobs: vi.fn(),
  announceSetup: vi.fn(async () => {}),
  isLocalSignInEnabled: vi.fn(() => false),
}))
vi.mock("@/lib/startup", () => ({ checkSettings: started.checkSettings }))
vi.mock("@/lib/daily-jobs", () => ({ startDailyJobs: started.startDailyJobs }))
vi.mock("@/lib/webhook-service", () => ({ startWebhookTimer: vi.fn() }))
vi.mock("@/lib/auth", () => ({
  isLocalSignInEnabled: started.isLocalSignInEnabled,
}))
vi.mock("@/lib/local-account", () => ({
  localAccount: { announceSetup: started.announceSetup },
}))
vi.mock("@/lib/db", () => ({
  initializeDatabaseWithRetry: initialize,
  retryDatabaseInitialization: retry,
}))
vi.mock("@/lib/analytics-service", () => ({ startDailyPurge }))

beforeEach(() => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs")
  vi.stubEnv("VERCEL", undefined)
  vi.stubEnv("SKIP_ENV_VALIDATION", undefined)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

it("prepares the database and starts the daily purge on a server", async () => {
  await register()
  expect(initialize).toHaveBeenCalledTimes(1)
  expect(startDailyPurge).toHaveBeenCalledTimes(1)
  expect(started.startDailyJobs).toHaveBeenCalledTimes(1)
  expect(retry).not.toHaveBeenCalled()
  // Nothing about a setup on a site that signs in with a provider.
  expect(started.announceSetup).not.toHaveBeenCalled()
})

it("prints the setup code only where the password is in use", async () => {
  started.isLocalSignInEnabled.mockReturnValueOnce(true)
  await register()
  expect(started.announceSetup).toHaveBeenCalledTimes(1)
})

it("stops when the settings are not valid", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  const exit = vi.spyOn(process, "exit").mockImplementation(() => {
    throw new Error("stopped")
  })
  started.checkSettings.mockImplementationOnce(() => {
    throw new Error("DOMAIN: this is not a domain")
  })
  await expect(register()).rejects.toThrow("stopped")
  expect(exit).toHaveBeenCalledWith(1)
  expect(log.mock.calls.join()).toContain("DOMAIN: this is not a domain")
  expect(initialize).not.toHaveBeenCalled()
  exit.mockRestore()
  log.mockRestore()
})

it("starts anyway when the database is not ready, and keeps trying", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  const error = new Error("lock timeout")
  initialize.mockRejectedValueOnce(error)
  await register()
  expect(log).toHaveBeenCalledWith(
    expect.stringContaining("DATABASE NOT INITIALIZED"),
    error
  )
  expect(retry).toHaveBeenCalledTimes(1)
  expect(startDailyPurge).toHaveBeenCalledTimes(1)
  log.mockRestore()
})

it.each([
  ["on Vercel", "VERCEL", "1"],
  ["without a validated environment", "SKIP_ENV_VALIDATION", "true"],
  ["on the edge runtime", "NEXT_RUNTIME", "edge"],
])("does nothing %s", async (_, name, value) => {
  vi.stubEnv(name, value)
  await register()
  expect(initialize).not.toHaveBeenCalled()
  expect(startDailyPurge).not.toHaveBeenCalled()
})
