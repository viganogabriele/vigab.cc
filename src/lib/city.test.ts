import { expect, it } from "vitest"
import { cityCoordinates, validZone } from "./city"

it("keeps city precision and rejects malformed locations", () => {
  expect(cityCoordinates("45.4642, 9.19")).toEqual([45.5, 9.2])
  for (const input of ["", ",", "91,0", "1,181", "0,NaN"])
    expect(cityCoordinates(input)).toBeNull()
  expect(validZone("Mars")).toBe(false)
})
