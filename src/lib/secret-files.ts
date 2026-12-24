import { readFileSync } from "node:fs"

/**
 * A secret from its variable, or from the file named by `<NAME>_FILE`, as
 * Docker and Kubernetes hand them over. Relative imports only: the command
 * line of `scripts/admin.ts` runs this file without a build.
 */
export function readSecret(
  name: string,
  env: Record<string, string | undefined> = process.env
): string | undefined {
  if (env[name]) return env[name]
  const file = env[`${name}_FILE`]
  if (!file) return undefined
  try {
    return readFileSync(file, "utf8").trim()
  } catch (error) {
    throw new Error(
      `${name}_FILE points to ${file}, which cannot be read (${(error as NodeJS.ErrnoException).code})`
    )
  }
}
