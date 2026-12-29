#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Shorten the copied link
# @raycast.mode compact

# Optional parameters:
# @raycast.icon 🔗
# @raycast.packageName Short links
# @raycast.argument1 { "type": "text", "placeholder": "code (optional)", "optional": true }

# Fill these in after copying the file into your folder of script commands.
export VIGAB_URL="https://links.example.com"
export VIGAB_TOKEN="vgb_…"
VIGAB="$HOME/vigab.mjs"

set -o pipefail
short=$(pbpaste | node "$VIGAB" -- - ${1:+"$1"}) || exit 1
printf '%s' "$short" | pbcopy
echo "Copied $short"
