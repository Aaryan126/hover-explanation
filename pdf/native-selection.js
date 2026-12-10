export const CHROME_PDF_ORIGIN = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai';

export function getNativeSelection(event) {
  if (event.origin !== CHROME_PDF_ORIGIN || event.data?.type !== 'getSelectedTextReply') return null;
  return typeof event.data.selectedText === 'string'
    ? event.data.selectedText.replace(/\s+/g, ' ').trim() : null;
}
