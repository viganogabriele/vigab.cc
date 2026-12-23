import { describe, expect, it } from "vitest"
import { isInterrupted, mayReload } from "./page-recovery"

describe("isInterrupted", () => {
  it("knows what browsers say when a page stops halfway", () => {
    for (const message of [
      "Connection closed.",
      "network error",
      "Failed to fetch",
      "NetworkError when attempting to fetch resource.",
      "Error in input stream",
      "Load failed",
      "The network connection was lost.",
      "Failed to load chunk /_next/static/chunks/1.js from module 2",
    ])
      expect(isInterrupted(new Error(message)), message).toBe(true)
    const chunk = Object.assign(new Error("x"), { name: "ChunkLoadError" })
    expect(isInterrupted(chunk)).toBe(true)
  })

  it("does not take a bug, or an error of the server, for it", () => {
    expect(isInterrupted(new TypeError("a is not a function"))).toBe(false)
    expect(isInterrupted("Connection closed.")).toBe(false)
    const server = Object.assign(new Error("Failed to fetch"), { digest: "1" })
    expect(isInterrupted(server)).toBe(false)
  })
})

describe("mayReload", () => {
  const memory = () => {
    const items = new Map<string, string>()
    return {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    }
  }

  it("reloads once, then not again for a minute", () => {
    const storage = memory()
    const now = Date.UTC(2026, 11, 23)
    expect(mayReload(() => storage, now)).toBe(true)
    expect(mayReload(() => storage, now + 59_000)).toBe(false)
    expect(mayReload(() => storage, now + 60_000)).toBe(true)
  })

  it("never reloads when it cannot remember that it did", () => {
    const refuse = () => {
      throw new Error("denied")
    }
    expect(mayReload(refuse)).toBe(false)
    expect(mayReload(() => ({ ...memory(), setItem: refuse }))).toBe(false)
  })
})
