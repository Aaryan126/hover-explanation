import { locateHighlight } from './native-highlight.js';

export function createSelectionLocator() {
  let baseline = null;
  let captureQueue = Promise.resolve();
  let lastCapture = 0;
  let viewport = null;

  function capture() {
    const operation = captureQueue.then(async () => {
      await new Promise(resolve => setTimeout(resolve, Math.max(0, 600 - (Date.now() - lastCapture))));
      if (document.hidden) return null;
      const ownTab = await chrome.tabs.getCurrent();
      const [active] = await chrome.tabs.query({ active: true, windowId: ownTab.windowId });
      if (active?.id !== ownTab.id) return null;
      lastCapture = Date.now();
      const dataUrl = await chrome.tabs.captureVisibleTab(ownTab.windowId, { format: 'png' });
      const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
      const canvas = new OffscreenCanvas(innerWidth, innerHeight);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(bitmap, 0, 0, innerWidth, innerHeight);
      bitmap.close();
      return context.getImageData(0, 0, innerWidth, innerHeight);
    });
    captureQueue = operation.catch(() => null);
    return operation;
  }

  return {
    setViewport(value) { viewport = value; },
    async remember() {
      try { baseline = await capture(); }
      catch (error) { console.debug('[Explain It] PDF position capture:', error.message); }
    },
    async locate() {
      await captureQueue;
      const image = await capture();
      if (!image) return null;
      const clip = { left: viewport ? innerWidth - viewport.viewportWidth : 0,
        top: viewport ? innerHeight - viewport.viewportHeight : 56,
        right: innerWidth - 14, bottom: innerHeight };
      const tooltip = document.getElementById('wordwise-tooltip');
      const ignore = tooltip?.getBoundingClientRect();
      const position = locateHighlight(image, baseline, clip, ignore);
      baseline = image;
      return position;
    }
  };
}
