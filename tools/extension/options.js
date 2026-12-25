const field = document.querySelector("#site")
chrome.storage.sync.get("site").then(({ site }) => {
  field.value = site ?? ""
})
document.querySelector("form").addEventListener("submit", async (event) => {
  event.preventDefault()
  const out = document.querySelector("output")
  let url
  try {
    url = new URL(field.value)
  } catch {
    out.textContent = "Enter an http:// or https:// address."
    return
  }
  if (!/^https?:$/.test(url.protocol)) {
    out.textContent = "Enter an http:// or https:// address."
    return
  }
  await chrome.storage.sync.set({ site: url.origin })
  out.textContent = "Saved."
})
