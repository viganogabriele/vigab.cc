"use client"

import { useEffect } from "react"
import { keepNewLink } from "@/lib/new-link"

/** On the login page, remembers the link someone wanted to shorten. */
export function KeepNewLink() {
  useEffect(keepNewLink, [])
  return null
}
