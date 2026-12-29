// Holds no token: it opens the dashboard, where you are signed in already.
async function shorten(url) {
  const { site } = await chrome.storage.sync.get("site")
  if (!site) return chrome.runtime.openOptionsPage()
  if (!/^https?:/.test(url ?? "")) return
  await chrome.windows.create({
    url: `${site}/admin?new=${encodeURIComponent(url)}`,
    type: "popup",
    width: 620,
    height: 760,
  })
}

chrome.action.onClicked.addListener((tab) => shorten(tab.url))

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "link",
      title: "Shorten this link",
      contexts: ["link"],
    })
    chrome.contextMenus.create({
      id: "image",
      title: "Shorten the address of this image",
      contexts: ["image"],
    })
  })
})

chrome.contextMenus.onClicked.addListener((info) =>
  shorten(info.menuItemId === "link" ? info.linkUrl : info.srcUrl)
)
