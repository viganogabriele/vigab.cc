const field = document.querySelector("#site")
chrome.storage.sync.get("site").then(({ site }) => {
  field.value = site ?? ""
})
document.querySelector("form").addEventListener("submit", async (event) => {
  event.preventDefault()
  await chrome.storage.sync.set({ site: new URL(field.value).origin })
  document.querySelector("output").textContent = "Saved."
})
