const field = document.querySelector("#site")
const output = document.querySelector("output")
chrome.storage.sync.get("site").then(({ site }) => {
  field.value = site ?? ""
})
document.querySelector("form").addEventListener("submit", async (event) => {
  event.preventDefault()
  let parsed
  try {
    parsed = new URL(field.value.trim())
  } catch {
    output.textContent = "Enter a valid http(s) URL."
    return
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    output.textContent = "Use an http:// or https:// URL."
    return
  }
  await chrome.storage.sync.set({ site: parsed.origin })
  output.textContent = "Saved."
})
