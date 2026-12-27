# Tools

Ways to make a short link without opening the dashboard first. They work with
any installation of this project: write the address of yours where they ask.

The command line, Raycast and the iPhone shortcut need an API token with the
permission `urls:write` (dashboard → Settings → API tokens). Give each of them
its own, so you can revoke one alone.

## Command line

[`shorten.mjs`](shorten.mjs) is a single file without dependencies, for Node 20 or
newer.

```bash
export SHORTENER_URL=https://links.example.com
export SHORTENER_TOKEN=lnk_…
node shorten.mjs https://example.com/a/long/page promo --tag work --expires 7d
node shorten.mjs stats promo
node shorten.mjs qr promo Poster in the hall
```

Run it without arguments for the other commands. `--json` prints what the API
answered.

## Browser extension

For Chrome, Edge, Brave and the others made from Chromium. It holds no token:
it opens the dashboard with the address of the page already written.

1. Open `chrome://extensions` and switch on “Developer mode”.
2. Press “Load unpacked” and choose the folder [`extension`](extension).
3. Write the address of your site in its options.

The button, `Alt+Shift+S`, or a right click on a link or an image then opens
the form.

## Raycast

Copy [`raycast/shorten.sh`](raycast/shorten.sh) into your folder of script
commands, and `shorten.mjs` into your home folder. Fill in the address and the
token in the script. It shortens the copied link and copies the short one.

## iPhone, iPad and Mac

In the Shortcuts app make a new shortcut, then:

1. In its details switch on “Show in Share Sheet”, and accept only URLs.
2. Add **Get Contents of URL** with `https://links.example.com/api/urls`.
   Choose the method `POST`; add the header `Authorization` with
   `Bearer lnk_…`; as JSON body add a text `url` with the value
   **Shortcut Input**.
3. Add **Get Dictionary Value** for `short_code`.
4. Add **Text** with `https://links.example.com/` followed by **Dictionary
   Value**, then **Copy to Clipboard** and **Show Notification**.

It is then among the actions of the share sheet in every app.

## Android

Open the dashboard in Chrome and choose “Add to Home screen”: it then appears
among the apps you can share a page to.
