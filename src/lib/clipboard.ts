import { toast } from "sonner"
import { copyText } from "./copy-text"

export const copyToClipboard = async (text: string) => {
  try {
    await copyText(text)
    toast.success("Copied to clipboard")
  } catch (error) {
    console.error("Error copying to clipboard:", error)
    toast.error("Failed to copy to clipboard")
  }
}
