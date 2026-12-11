export const MODEL_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

// Count active operations so a long model load/generation cannot expire.
// The idle window starts again after the final operation completes.
export function createModelRetention({ keepAlive, stopKeepAlive, release,
  schedule = setTimeout, cancel = clearTimeout }) {
  let enabled = true;
  let timer = null;
  let active = 0;
  let used = false;

  function refresh() {
    if (timer !== null) cancel(timer);
    timer = null;
    if (enabled && !used && !active) { stopKeepAlive(); return; }
    keepAlive();
    if (!enabled || active) return;
    timer = schedule(() => {
      timer = null;
      used = false;
      stopKeepAlive();
      release();
    }, MODEL_IDLE_TIMEOUT_MS);
  }

  return {
    configure(value, hasModel = false) {
      enabled = value;
      used ||= hasModel;
      refresh();
    },
    touch() { used = true; refresh(); },
    begin() {
      active++;
      used = true;
      refresh();
      let completed = false;
      return () => {
        if (completed) return;
        completed = true;
        active--;
        refresh();
      };
    }
  };
}
