import { expect, it } from "vitest"
import { Optional } from "./optional"

it("takes away only the part that crashed", () => {
  expect(Optional.getDerivedStateFromError(new TypeError("x is null"))).toEqual(
    { failed: true }
  )
  const part = new Optional({ children: "globe", fallback: "Milano" })
  expect(part.render()).toBe("globe")
  part.state = { failed: true }
  expect(part.render()).toBe("Milano")
})

it("leaves a page that did not arrive whole to the page", () => {
  const cut = new Error("Connection closed.")
  expect(() => Optional.getDerivedStateFromError(cut)).toThrow(cut)
})
