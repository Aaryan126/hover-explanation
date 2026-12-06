# WordWise — Implementation Reference

**Last Updated:** December 6, 2026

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
| Key format | `explanation:<term>` or `explanation:<term>|<context-hash>` | Context-aware (see above) |
| Bypass | Abandoned/cancelled requests are never cached | — |
| Management | Clear cache + view stats from the popup | `popup/` |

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
- **Smart positioning** — tooltip re-centers on the selection and flips above/below to stay in the viewport
