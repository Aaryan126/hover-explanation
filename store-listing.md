# Chrome Web Store Listing — Explain It

Everything below is copy-paste ready for the Developer Dashboard, plus the
review-notes section at the bottom (that part is for the "Why these
permissions" / reviewer notes fields, not public).

---

## Item name

```
Explain It: Instant Explanations for Text
```

## Summary (132 char limit — currently exactly 132)

```
Free instant explanations for any text you select. Runs locally in your browser — no accounts needed. Save words to your dictionary.
```

## Category

```
Productivity (alternate: Tools)
```

## Language

```
English (United States)
```

## Description

```
Explain It gives you instant, clear explanations for any text you select — powered by an AI model that runs entirely inside your browser. Free, private, and offline-friendly.

HOW IT WORKS
1. Select any word or phrase on any web page
2. A small tooltip appears with a clear explanation of that term, aware of the sentence it appeared in
3. Ask follow-ups: Simplify it, give an Example, or explain it in More detail
4. Save terms you care about to your personal dictionary, and export them anytime

CHOOSE YOUR MODEL
Explain It ships with three local AI models, selectable from the popup:
• Fast (0.5B) — lowest memory use, great on laptops
• Balanced (1.5B) — default above 8 GB RAM, good quality
• Quality (3B) — the most detailed answers

Explain It automatically selects Fast 0.5B on devices with 8 GB RAM or less, and Balanced 1.5B above 8 GB. If memory detection is unavailable, it selects Fast. Manual model choices take priority. Memory Opt unloads the model after 30 minutes of inactivity. Already downloaded models preload when Chrome starts or the extension popup opens, while the extension is enabled. Switching models cleans up the previous one automatically.

KEY FEATURES
• Works on any website — no account, no API key, no subscription
• Context-aware: understands the sentence around your selection
• Three explanation styles: Quick, Detailed, and ELI5
• Follow-up actions: Simplify, Example, More detail
• Saved Dictionary with search and export (.doc / .txt)
• Read Aloud with adjustable speed
• Dark mode and adjustable tooltip text size
• Per-site on/off switch
• Smart caching so repeated lookups are instant

PRIVACY
Your selected text is processed by an AI model running on YOUR device via WebGPU. It is never sent to any server. There is no analytics, no tracking, and no telemetry — the only network request Explain It ever makes is a one-time download of the AI model files from a public CDN (Hugging Face). Explanations, settings, and saved terms are stored only in your browser.

NOTE ON FIRST USE
On first use, Explain It downloads an AI model (0.5–1.8 GB depending on tier). This is a one-time download per model — after that, everything works offline.

Explain It is completely free.
```

---

## Privacy tab answers (Developer Dashboard)

- **Single purpose:** Explains text the user selects on a web page, using an AI
  model that runs locally in the browser.
- **Data usage disclosures:** Chrome asks whether the item collects/handles
  categories of user data. Tick **"Website content"** (the extension processes
  selected page text), then attest all three:
  - not sold to third parties,
  - not used for purposes unrelated to the single purpose,
  - not used for creditworthiness/lending.
  Everything else: "does not collect". Add note: *All processing, storage, and
  AI inference happens locally in the user's browser. No data is transmitted
  to the developer or any third party. The only network activity is a one-time
  AI model file download from a public CDN (Hugging Face), which contains no
  user data.*
- **Privacy policy URL:** ✅ hosted and live —
  **`https://aaryan126.github.io/hover-explanation/privacy-policy.html`**
  (GitHub Pages on this repo; the repo was made public to enable Pages.
  When you update `privacy-policy.html` and push to `master`, the page
  redeploys automatically.)

## Permission justifications (reviewer notes)

```
storage: Used only for local, on-device persistence: user settings, cached
explanations (auto-expire after 7 days), and dictionary entries the user
explicitly saves. No data is transmitted to any server.

system.memory: Reads total physical RAM locally to choose a suitable initial
AI model: Fast 0.5B at 8 GB or less, Balanced 1.5B above 8 GB. The capacity
is not stored persistently or transmitted. Manual choices take priority.

Host permissions / content script <all_urls>: The extension's single purpose
is explaining text selected on any web page the user is reading, so the
selection tooltip must be available everywhere. The content script only reads
the user's text selection; it never reports page contents anywhere. The
extension deliberately declares NO host_permissions — it cannot fetch from or
inject into arbitrary sites beyond the declared content script, and the only
network request it ever makes (the one-time AI model download) goes to
Hugging Face's public CDN, which permits cross-origin requests.

Remote code: The extension bundles all of its executable code. The WebLLM
runtime downloads AI model weight files (data, not code) from Hugging Face's
public CDN once per model tier.
```

---

## Assets in /store-assets

| File | Use |
|---|---|
| `screenshot-1-tooltip.png` | Screenshot 1 — extension in action |
| `screenshot-2-popup.png` | Screenshot 2 — popup & settings |
| `screenshot-3-dictionary.png` | Screenshot 3 — dictionary |
| `promo-tile-440x280.png` | Small promo tile |
| `../icons/icon128.png` | Store icon (128×128) |

All screenshots are 1280×800 (the store's required size). Regenerate after UI
changes with `node store-assets.tmp.mjs` (uses the QA profile; Fast model cached).
