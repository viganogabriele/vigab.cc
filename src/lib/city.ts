export function cityCoordinates(value: string) {
  const parts = value.split(",")
  if (
    parts.length !== 2 ||
    parts.some((v) => !/^[-+]?\d+(\.\d+)?$/.test(v.trim()))
  )
    return null
  const [lat, lon] = parts.map(Number)
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return [lat, lon].map((n) => Number(n.toFixed(1)))
}
export function validZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone })
    return true
  } catch {
    return false
  }
}
