// Opportunistic loading must never initiate a first-time model download.
export function createCachedModelPreloader({ getSelection, hasModelInCache, load }) {
  let pending = null;
  return function preload() {
    if (pending) return pending;
    pending = (async () => {
      const selection = await getSelection();
      if (!selection.enabled || !await hasModelInCache(selection.modelId)) return false;
      // The user may disable the extension or switch models during the cache check.
      const current = await getSelection();
      if (!current.enabled || current.modelId !== selection.modelId) return false;
      await load();
      return true;
    })().finally(() => { pending = null; });
    return pending;
  };
}
