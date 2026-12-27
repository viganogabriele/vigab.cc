import {
  type BinaryLike,
  randomBytes,
  type ScryptOptions,
  scrypt,
  timingSafeEqual,
} from "node:crypto"
import { promisify } from "node:util"

const derive = promisify<BinaryLike, BinaryLike, number, Buffer>(scrypt)
const KEY_LENGTH = 32

/** Salted scrypt hash, stored as `salt$key` in hex. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await derive(password, salt, KEY_LENGTH)
  return `${salt.toString("hex")}$${key.toString("hex")}`
}

export async function verifyPassword(
  password: string,
  stored: string
): Promise<boolean> {
  const [salt, key] = stored.split("$").map((part) => Buffer.from(part, "hex"))
  if (!salt?.length || key?.length !== KEY_LENGTH) return false
  return timingSafeEqual(await derive(password, salt, KEY_LENGTH), key)
}

/** Cost of the hash of an account: scrypt as OWASP recommends it. */
const ACCOUNT_COST = { N: 2 ** 14, r: 8, p: 5 }

const deriveWithCost = promisify<
  BinaryLike,
  BinaryLike,
  number,
  ScryptOptions,
  Buffer
>(scrypt)

/**
 * Hash of the password of an account, stored with its cost as
 * `scrypt$N$r$p$salt$key`, so the cost can grow without breaking old hashes.
 */
export async function hashAccountPassword(password: string): Promise<string> {
  const { N, r, p } = ACCOUNT_COST
  const salt = randomBytes(16)
  const key = await deriveWithCost(password, salt, KEY_LENGTH, ACCOUNT_COST)
  return ["scrypt", N, r, p, salt.toString("hex"), key.toString("hex")].join(
    "$"
  )
}

export async function verifyAccountPassword(
  password: string,
  stored: string
): Promise<boolean> {
  const [kind, N, r, p, salt, hex] = stored.split("$")
  const key = Buffer.from(hex ?? "", "hex")
  if (kind !== "scrypt" || !salt || key.length !== KEY_LENGTH) return false
  const cost = { N: Number(N), r: Number(r), p: Number(p) }
  if (
    !Number.isSafeInteger(cost.N) ||
    cost.N < 2 ||
    !Number.isSafeInteger(cost.r) ||
    cost.r < 1 ||
    !Number.isSafeInteger(cost.p) ||
    cost.p < 1
  ) {
    return false
  }
  const maxmem = Math.max(32 * 1024 * 1024, 256 * cost.N * cost.r)
  return timingSafeEqual(
    await deriveWithCost(password, Buffer.from(salt, "hex"), KEY_LENGTH, {
      ...cost,
      maxmem,
    }),
    key
  )
}
