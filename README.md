# Explain It — Instant Explanations as You Read

**Explain It** is a Chrome Extension (Manifest V3) that provides instant explanations for any text you select on a webpage — words, phrases, or terms. All inference runs **locally in your browser** using [WebLLM](https://github.com/mlc-ai/web-llm) — no API keys, no servers, no costs, works offline.

---

## Features

- **Instant Explanations**: Select any technical term to get a concise 1-2 sentence explanation
- **100% Local AI**: Runs Qwen2.5 directly in the browser via WebGPU — nothing leaves your device
- **Streaming**: Explanations appear token-by-token as they generate
- **Detail Levels**: Choose Quick / Deep / ELI5 as your default explanation style
- **Follow-up Actions**: Simplify, Example, and More detail buttons right in the tooltip
- **Copy & Read Aloud**: One-click copy to clipboard, and text-to-speech with a speed control
- **Per-Site Toggle**: Disable Explain It on specific sites (Google Docs, Notion, Gmail, ...)
- **Adjustable Text Size**: Small / Medium / Large explanation text, right from the popup
- **Smart Caching**: Terms are cached locally for 7 days
- **Offline-Ready**: Works without an internet connection (after the one-time model download)
- **Privacy-Focused**: No network requests at all

---

## How It Works

```
┌────────────────────────────────────────────┐
│                USER WEBPAGE                │
│  content.js (injected)                     │
│  - Detects text selection                  │
│  - Shows tooltip, displays streamed text   │
└──────────────┬─────────────────────────────┘
               │ chrome.runtime.sendMessage()
┌──────────────▼─────────────────────────────┐
│  background-webllm.js (Service Worker)     │
│  1. Check chrome.storage.local cache       │
│  2. Cache hit → return instantly           │
│  3. Cache miss → webllm-service.js         │
│     streams explanation from local model   │
│  4. Cache result                           │
└────────────────────────────────────────────┘
```

**Default model**: Qwen2.5 0.5B at 8 GB RAM or less, Qwen2.5 1.5B above 8 GB. Total physical RAM is read locally using `system.memory`; unknown memory falls back to 0.5B. Manual choices always take priority. Model files are downloaded on first use and cached by the browser. See [AVAILABLE_MODELS.md](AVAILABLE_MODELS.md) for alternatives.

---

## Build & Install

Requirements: Node.js 18+

```bash
npm install
npm run build
```

Then load it in Chrome:

1. Open `chrome://extensions/`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select the `dist/` folder

> **Note:** The model (~1GB) downloads on first use. Open the extension popup to see loading progress. Once loaded, explanations are instant.

---

## Project Structure

| File | Purpose |
|---|---|
| `content.js` | Content script: text selection detection + tooltip UI |
| `tooltip-actions.js` | Content script: tooltip footer (follow-ups, copy, text-to-speech) |
| `explanation-styles.js` | Prompt variants for depth modes and follow-up actions |
| `tooltip.css` | Tooltip styling |
| `background-webllm.js` | Service worker: request queue, caching, keep-alive |
| `webllm-service.js` | WebLLM engine wrapper: init, streaming generation |
| `popup/` | Extension popup: status, cache management, settings |
| `build.js` | esbuild bundling script (bundles to `dist/`) |
| `manifest.json` | Extension manifest (MV3) |

---

## Troubleshooting

**Tooltip hangs on "Loading..." after reloading the extension**
After clicking reload on `chrome://extensions/`, you must **hard refresh** the webpage (Cmd+Shift+R / Ctrl+Shift+R). The old content script on the page can't talk to the new background script otherwise.

**"WebGPU not supported"**
WebLLM requires Chrome 113+ with WebGPU enabled. Check `chrome://gpu` and ensure WebGPU is listed as available.

**Model stuck downloading**
The model is cached in the browser's IndexedDB. If a download stalls, remove and re-add the extension, or clear the site data for the extension from `chrome://settings/siteData`.

---

## Privacy

Everything runs locally. Selected text never leaves your device — see [PRIVACY_POLICY.md](PRIVACY_POLICY.md).

---

## Technical Details

For a full breakdown of every optimization and feature (context-aware explanations, generation limits, caching, memory optimizations, keep-alive), see [IMPLEMENTATIONS.md](IMPLEMENTATIONS.md).
## PDFs in the browser

Open PDFs normally. Explain It automatically hosts Chrome's real PDF viewer in a full-window embed, preserving its toolbar, thumbnails, zoom, printing, and rendering. Highlight a word or phrase to display an explanation automatically; no right-click or popup action is needed.

The host uses Chrome's native PDF selection messaging bridge with a same-origin PDF blob. The address bar therefore shows an extension URL containing the original document URL. It does not use the custom PDF.js reader. Explanations appear beneath the highlight (or above it when there is insufficient space). Because Chrome returns text without selection coordinates, the host compares local tab screenshots to locate newly highlighted pixels. These images stay in memory and are never uploaded or saved. Captures are restricted to the active PDF host tab and throttled to Chrome's limit. Scanned PDFs need selectable text (OCR) first. This internal Chrome bridge may change in future browser releases.

After updating, run `npm run build`, reload the extension at `chrome://extensions`, accept site permissions if prompted, and reopen the original PDF. For local files, enable **Allow access to file URLs** once in the extension's details. Disabled service and blocked sites keep the standard PDF navigation. Explicit PDF downloads remain downloads. Links requiring a one-time response or POST body may not support the host's second request.

