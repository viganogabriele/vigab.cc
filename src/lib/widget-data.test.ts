import { expect, it } from "vitest"
import {
  repositoryName,
  validStats,
  validTech,
  validTerminal,
} from "./widget-data"

it("limits stats and public GitHub paths", () => {
  expect(validStats("Stars=stars:me/repo\nTotal=42")).toBe(true)
  expect(validStats("Total=42")).toBe(false)
  expect(validStats("One=1\nTwo=2\nThree=3\nFour=4\nFive=5")).toBe(false)
  expect(repositoryName.test("../private")).toBe(false)
  expect(repositoryName.test("github/.github")).toBe(true)
  expect(repositoryName.test("github/..")).toBe(false)
  expect(repositoryName.test("github/.")).toBe(false)
})
it("only accepts known logos and command names", () => {
  expect(validTerminal("eval=hi")).toBe(false)
  expect(validTerminal("cv=hello")).toBe(true)
  expect(validTech("React, Docker")).toBe(true)
  expect(validTech("")).toBe(false)
})
