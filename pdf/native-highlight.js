// Locate newly painted selection pixels, ignoring the toolbar/sidebar and
// existing tooltip. Images are CSS-sized and stay in this tab's memory.
export function locateHighlight(image, before, clip, ignore) {
  const { width, height, data } = image;
  const comparable = before?.width === width && before?.height === height;
  let left = width, top = height, right = -1, bottom = -1, count = 0;
  for (let y = Math.max(0, Math.ceil(clip.top)); y < Math.min(height, clip.bottom); y++) {
    for (let x = Math.max(0, Math.ceil(clip.left)); x < Math.min(width, clip.right); x++) {
      if (ignore && x >= ignore.left && x <= ignore.right && y >= ignore.top && y <= ignore.bottom) continue;
      const i = (y * width + x) * 4;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      // Chromium's active text selection is blue (or the OS purple accent).
      if (b - r < 15 || b < 90 || Math.max(r, g, b) - Math.min(r, g, b) < 20) continue;
      if (comparable && Math.abs(r - before.data[i]) + Math.abs(g - before.data[i + 1]) + Math.abs(b - before.data[i + 2]) < 45) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y); count++;
    }
  }
  return count >= 8 ? { x: (left + right) / 2, y: bottom + 1, left, top, right, bottom } : null;
}
