# WordWise → Explain It — Manual QA Checklist

Run before Chrome Web Store submission. Work top to bottom — earlier
sections gate the later ones. Mark each item ✅ / ❌ / ⚠️ (worked with quirks).

**Before starting, record your test environment:**

- Machine model / year:
- RAM / CPU cores / GPU:
- Chrome version (chrome://version):
- OS version:
- Extension build: `npm run build` fresh, load the **`dist/`** folder via
  chrome://extensions → Load unpacked → Developer mode.

**Where to look when something fails:**

- Background logs: chrome://extensions → Explain It → "service worker" link
- Popup logs: right-click the toolbar icon → Inspect popup
- Page logs: the page's own DevTools console (look for `[WordWise Content]`)
- Storage state: DevTools → Application → Storage → chrome-extension://… → Cache Storage

---

## A. Fresh install & first run (Memory Opt ON, default)

- [ ] A1. Load `dist/`, open the popup: Service toggle ON, Memory Opt ON with hint
      "Unload after 30 minutes idle", AI Model = Fast 0.5B at 8 GB RAM or less, Balanced 1.5B above 8 GB.
      If detection fails, default is Fast. A manual selection takes priority.
- [ ] A2. With no model cached, opening the popup must not download model weights.
      The lightweight extension service worker may still run.
- [ ] A3. Go to any article page, select/hover a term → tooltip appears with
      "Loading local model…" then streams an explanation.
- [ ] A4. First-time download: model weights download (watch DevTools Network).
      Subsequent loads reuse the downloaded files while those files remain cached.
- [ ] A5. After the explanation completes, the worker exists in Task Manager and
      the GPU process grew by roughly 1–2 GB (integrated-GPU machines: browser
      process grows instead).
- [ ] A6. Wait 30 minutes after the last explanation finishes without opening the
      popup → model unloads; the worker can then idle out. No unload during generation.
- [ ] A7. With a downloaded model, restart Chrome → selected model preloads.
      Repeat after idle unload by opening the popup. No weight download should occur.
- [ ] A8. With Service OFF and Memory Opt ON, restarting Chrome or opening the
      popup must not preload. Status polling alone must not restart an unloaded model.

## B. Core explanation flows

- [ ] B1. Hover a term with no sentence context (single word) → explanation streams.
- [ ] B2. Hover a term inside a sentence (context matters, e.g. "bank" in
      "river bank") → explanation is context-correct.
- [ ] B3. Detail Level: generate fresh (uncached) explanations at Quick, Deep,
      ELI5 — lengths differ as expected, all readable in the tooltip.
- [ ] B4. Follow-up buttons in the tooltip: Simplify, Example, More detail — each
      produces a styled response.
- [ ] B5. Cancel: start a hover explanation, then immediately select a different
      term → old stream stops, new one starts.
- [ ] B6. Cached repeats: hover the same term in the same sentence twice → second
      time is instant and marked/behaves as cached.

## C. Model switching + delete-on-switch

- [ ] C1. Popup → switch AI Model to Fast → status "Loading…" → "✓ Ready"
      (one-time download of ~0.5 GB on first switch).
- [ ] C2. Hover the same term you explained under Balanced → it RE-GENERATES
      (cache miss), not the old model's wording.
- [ ] C3. Cache Storage check: only the Fast model's files remain (Balanced
      weights deleted). Service worker console shows
      "[WebLLM] Deleted cached weights of previous model".
- [ ] C4. Switch to Quality (~1.8 GB download) → hover works.
- [ ] C5. Switch back to Fast → re-downloads (expected with delete-on-switch),
      works after.
- [ ] C6. Switch models while the current one is still loading (open popup,
      switch, then immediately switch again) → extension stays functional;
      exactly one model ends up loaded.

## D. Memory Opt + sleep/wake

- [ ] D1. Memory Opt OFF → model loads immediately (popup: Loading → Ready
      without hovering anything).
- [ ] D2. Memory Opt OFF: wait 2+ minutes, hover → instant (no reload).
- [ ] D3. Memory Opt OFF: sleep the laptop 2 min, wake, hover immediately →
      explanation works. If it errors with "Device was lost" repeatedly across
      3 sleep cycles → STOP, note it (known gap; needs recovery logic).
- [ ] D4. Memory Opt ON: sleep 2 min, wake, wait 1 min, hover → reloads from
      disk cache (5–10 s) and works.
- [ ] D5. Memory Opt ON: sleep during the 30 s idle window, wake, hover within
      ~30 s → should still work (or at worst one failed attempt, then fine).

## E. Popup controls

- [ ] E1. Dark Mode: toggles, popup persists choice across reopen.
- [ ] E2. Text Size slider: tooltip text size changes on new tooltips.
- [ ] E3. Speech Speed slider: Read Aloud rate changes.
- [ ] E4. Sentence Context toggle OFF → explanations are term-only (no context
      influence), cache keys differ from context-ON entries.
- [ ] E5. "On This Site" row appears on a normal site, shows the hostname,
      toggle blocks/unblocks the extension on that site.
- [ ] E6. Clear Cache → cached-terms count drops to 0; explanations regenerate
      afterwards.
- [ ] E7. Popup stat cards update live: Cached Terms / Storage Used / Saved.

## F. Dictionary

- [ ] F1. Save a term from the tooltip → Saved count increments.
- [ ] F2. Open Dictionary → saved entry visible with explanation, context, URL.
- [ ] F3. Re-saving the same term+context toggles it OFF (no duplicates).
- [ ] F4. Same term in a different sentence → separate entry.
- [ ] F5. Export works (file downloads, contents valid).
- [ ] F6. Remove an entry from the Dictionary page → count updates everywhere.

## G. Edge cases

- [ ] G1. Hover on a `chrome://` page (e.g. chrome://settings) → no crash; no
      content script (expected).
- [ ] G2. Hover on a page open BEFORE the extension was loaded/reloaded → after
      refreshing that page, hover works.
- [ ] G3. SPA navigation (e.g. YouTube, Gmail) → selection still works after
      in-page navigation without reload.
- [ ] G4. Service toggle OFF in popup → hovers do nothing (no errors in page
      console); toggle back ON → works.
- [ ] G5. Blacklist + service interplay: block the current site → hovers stop.
- [ ] G6. Offline (after model cached): hover a cached term → works from cache;
      hover a NEW term → clean error in tooltip, no silent hang.
- [ ] G7. Kill network mid-model-download, then restore → next hover resumes or
      restarts the download; extension recovers.
- [ ] G8. Long selections, weird characters (emoji, CJK text) in the selected
      term → no crash.
- [ ] G9. Icons: toolbar icon renders correctly in light AND dark toolbar; 16px
      is legible.

## H. Cross-machine (if available — highest-value test)

- [ ] H1. On a Windows laptop (ideally integrated GPU, ≤ 8 GB RAM): verify the
      default is Fast 0.5B at 8 GB or less and manually selecting Balanced works.
      On a 16 GB machine, verify Balanced is the default and manually selecting Fast works.
- [ ] H2. Sleep/wake test D3 on that machine (discrete-GPU Windows machines are
      the most likely place for the device-lost issue).

---

## Reporting

For each ❌: screenshot + the relevant console output + which step number.
For ⚠️ quirks: describe what you saw vs expected. Machine specs from the top
matter most for D3/D4 and anything memory-related.
