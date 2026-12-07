# WordWise — Implementation Reference

**Last Updated:** December 7, 2026

This document describes every optimization and feature currently implemented in WordWise, with the key files and settings for each.

---

## Architecture Overview

```
User selects text (content.js)
        │  term + sentence context + requestId
        ▼
background-webllm.js (service worker)
        │  1. Context-aware cache check (chrome.storage.local)
        │  2. Cache hit → return instantly
        │  3. Cache miss → webllm-service.js
        ▼
WebLLM engine (Qwen2.5-1.5B, runs locally via WebGPU)
        │  streams tokens back
        ▼
Tooltip renders streamed explanation (content.js)
```

**Key property:** 100% local inference. No servers, no API keys, no network requests (except the one-time model download from a public CDN).

---

## Current Model

| Setting | Value | File |
|---|---|---|
| Model ID | `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` | `webllm-service.js` |
| Size | ~1GB download, ~1.6GB VRAM | — |
| Context window | 4,096 tokens | WebLLM prebuilt config |
| Quantization | 4-bit weights / 16-bit activations (`q4f16`) | — |

See [AVAILABLE_MODELS.md](AVAILABLE_MODELS.md) for swap-in alternatives.

---

## Detail Levels (Depth Modes)

**Purpose:** Let users pick how thorough fresh explanations are.

| Depth | Prompt instruction | Max tokens | Storage key |
|---|---|---|---|
| Quick (default) | "in 1-2 clear sentences" | 150 | `explanationDepth: "quick"` |
| Deep | One paragraph of 4-6 sentences: what/how/why | 300 | `explanationDepth: "detailed"` |
| ELI5 | Simple words, short sentences, one everyday analogy | 220 | `explanationDepth: "eli5"` |

- **Where:** a segmented control in the popup (`popup/`); `content.js` reads the setting and sends it with every request.
- **Pipeline:** `explanation-styles.js` maps the depth to a prompt instruction + token cap; `webllm-service.js` splices the instruction into the user prompt.
- **Cache:** depth is part of the cache key variant (see Caching), so switching depth regenerates rather than reuses the wrong style.

## Follow-up Actions (Tooltip Footer)

**Purpose:** After an explanation completes, the tooltip footer shows three pill buttons — **Simplify**, **Example**, **More detail** — so a single lookup can turn into a conversation.

- **Where:** `tooltip-actions.js` (loaded before `content.js`; both share the content-script isolated world) builds the buttons; `content.js → handleFollowupClick()` re-runs the normal streaming pipeline with `followup: <id>`.
- **Self-contained prompts:** each follow-up is an independent prompt built from term + sentence context + its own instruction (e.g. Example = "explain in 1-2 sentences, then give one concrete everyday example"). This keeps them cacheable — no dependency on the previous reply's text.
- **Pipeline:** identical to depth modes; the variant key is `fu-<id>` (e.g. `fu-example`).

## Tooltip Footer Utilities

- **Copy** — copies the explanation as plain text (markdown stripped). Uses `navigator.clipboard` with an `execCommand` fallback for pages that restrict it; briefly swaps to a check icon on success.
- **Read aloud** — text-to-speech via the browser's built-in `speechSynthesis` (no network, no model cost). Click again to stop; speech auto-cancels when the tooltip hides. Speed (0.6x–1.6x) is chosen in the popup and stored as `ttsRate`.
- Both live in the actions row next to the Save button, in `tooltip-actions.js`.

## Per-Site Blacklist

**Purpose:** Disable WordWise on sites where selection tooltips are annoying (Google Docs, Notion, Gmail, ...).

- **Storage:** `chrome.storage.local → blockedSites` (array of hostnames).
- **Popup:** an "On This Site" toggle. The hostname is obtained by messaging the content script (`getSiteInfo`) — no extra permissions needed. The row hides on pages without a content script (e.g. `chrome://` pages).
- **Content script:** `handleTextSelection()` checks `location.hostname` against the list and silently ignores selections on blocked sites.

## Generation Limits

| Limit | Value | Where | Behavior |
|---|---|---|---|
| Max selection | 100 characters | `content.js` → `MAX_SELECTION_LENGTH` | Longer selections show "Selection too long" |
| Min selection | 3 characters | `content.js` → `MIN_WORD_LENGTH` | Shorter selections ignored |
| Max response | 150 tokens (~110–130 words) | `webllm-service.js` → `MAX_TOKENS` | Hard cap via `max_tokens` |
| Temperature | 0.7 | `webllm-service.js` → `TEMPERATURE` | — |
| Selection debounce | 300ms | `content.js` → `SELECTION_DELAY_MS` | Avoids firing on every selectionchange |

---

## Sentence Context (Context-Aware Explanations)

**Purpose:** Resolve pronouns and ambiguous terms using the surrounding sentence. Selecting "this" in *"qwen3 is a very good model, this model is good at coding"* now explains that "this" refers to Qwen3.

**How it works:**

1. **Extraction** (`content.js` → `getSentenceContext()`)
   - Uses the DOM selection's `Range` to find the text node containing the selection
   - Walks back/forward to sentence boundaries (`.`, `!`, `?`)
   - Capped at 300 characters (`MAX_CONTEXT_LENGTH`)
   - Sent with every request as `context`

2. **Prompting** (`webllm-service.js` → `buildUserPrompt()`)
   - With context: the sentence is given to the model *only for understanding* — the reply must be a **direct definition of the term itself**
   - A shared system prompt (`SYSTEM_PROMPT`) forbids meta-language: no "in this context", no "it refers to", no mentioning the sentence — so tooltips always read as a clean definition
   - Without context (empty sentence): falls back to a plain explanation prompt

3. **Context-aware caching** (`background-webllm.js`)
   - Cache key = `explanation:<term>|<hash(sentence)>` (djb2 hash)
   - The same term selected in different sentences gets its own correct cached explanation
   - Selections with no sentence context use the plain `explanation:<term>` key

**Known limitation:** sentence splitting is naive — abbreviations like "e.g." can cut the sentence short.

**Toggle:** the popup has a **Sentence Context** switch (stored as `contextEnabled`, default on). When off, `content.js` skips sentence extraction entirely — the prompt becomes a plain term definition, useful for general vocabulary lookups (e.g. learning English). Cached keys stay consistent: plain lookups use the plain `explanation:<term>` key.

---

## Aborting Stale Generations

**Purpose:** Stop wasted GPU work when the user selects new text mid-generation.

- When a new request arrives (or the abandon timeout fires), the old request is marked cancelled
- The generation loop in `webllm-service.js` detects this and calls **`engine.interruptGenerate()`** — WebLLM's built-in abort — then exits the stream loop immediately
- Previously the old generation ran to completion with its output silently discarded; now it stops the moment it's stale

---

## Request Queue & Timeouts

| Mechanism | Setting | File | Purpose |
|---|---|---|---|
| Single-slot queue | — | `background-webllm.js` → `requestQueue` | Only the latest request is kept; WebLLM generates one completion at a time |
| Abandon timeout | 2s (`ABANDON_TIMEOUT_MS`) | `background-webllm.js` | If a new request arrives while one is generating, the slow one is abandoned so the fresh one isn't stuck behind it |
| Request cancellation | — | `activeRequestId` / `requestTracker` | Outdated stream chunks are ignored by the content script; cancelled requests are never cached |

---

## Memory Optimizations

| Technique | Detail |
|---|---|
| 4-bit quantized model | `q4f16` keeps the model at ~1.6GB VRAM instead of ~3GB+ |
| Token cap | `MAX_TOKENS = 150` bounds KV-cache growth per request |
| Single shared engine | One engine instance is created and reused for all requests (no per-request load) |
| Interrupt on cancel | Stale generations are aborted mid-stream (see above) instead of finishing |
| Service worker lifecycle | The engine dies with the service worker, releasing WebGPU memory; keep-alive pings + auto re-init balance persistence vs. memory |

---

## Caching

| Setting | Value | Where |
|---|---|---|
| Storage | `chrome.storage.local` | `background-webllm.js` |
| Expiry | 7 days (`CACHE_EXPIRY_DAYS`) | Expired entries removed on read |
| Key format | `explanation:<term>[:<context-hash>]:<variant>` | `variant` = depth (`quick`/`detailed`/`eli5`) or follow-up (`fu-simplify`/...) |
| Bypass | Abandoned/cancelled requests are never cached | — |
| Management | Clear cache + view stats from the popup | `popup/` |

Note: keys from before the variant suffix existed are simply never matched again; they expire after 7 days or are removed by "Clear Cache".

---

## Keep-Alive Mechanisms

MV3 service workers sleep aggressively, which would force a full model reload. Two mechanisms prevent this:

1. **Timer pings** — every 20s the worker writes status to `chrome.storage.local` and re-initializes the engine if it was lost
2. **Port keep-alive** — content scripts hold a long-lived `chrome.runtime.connect` port (`keepalive`); the background pings it every 25s to keep the worker alive while a page is open

---

## Saved Terms ("Dictionary")

- **Save** — once an explanation completes, the tooltip shows a **bookmark Save button** (monochrome, fills when saved; click again to un-save). Saved entries store: term, explanation, sentence context, page URL + title (kept for reference), timestamp.
- **Storage** — `chrome.storage.local` under `savedTerms` (`saved-terms-service.js`). Entry ID = term + context hash, so the same term saved from different sentences coexists.
- **Dictionary page** — full page at `dictionary/dictionary.html` (opened from the popup card): search, per-entry delete, newest-first list. Page names/URLs are not displayed.
- **Export** — `.doc` (HTML-based, opens natively in Word/Pages/Google Docs) and `.txt`, via the header buttons. Exports contain term, explanation, source sentence, and date only.

## UI Features

- **Streaming display** — tokens appear live, throttled to 50ms updates (`STREAM_THROTTLE_MS`) for smooth rendering
- **Markdown rendering** — `**bold**`, `*italic*`, `` `code` `` with HTML escaping (XSS-safe)
- **Themes** — dark/light toggle via popup or `Alt+T`, persisted in storage
- **Text size** — slider from 11px to 19px (`tooltipFontSize`), applied to the tooltip inline so it overrides the stylesheet
- **Smart positioning** — tooltip re-centers on the selection and flips above/below to stay in the viewport
- **Click-safe footer** — clicks inside the tooltip are tracked via mousedown, so the selection changes they cause never hide the tooltip or re-trigger a lookup (keeps copy/speech/save from being interrupted)
