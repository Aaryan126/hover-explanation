export function isPdfResponse(details) {
  if (details.tabId < 0 || details.statusCode < 200 || details.statusCode >= 300) return false;
  const header = name => details.responseHeaders?.find(item => item.name.toLowerCase() === name)?.value || '';
  return /^application\/pdf\b/i.test(header('content-type')) && !/^attachment\b/i.test(header('content-disposition'));
}

export function registerPdfNavigation(api = chrome) {
  async function open(tabId, url) {
    const settings = await api.storage.local.get(['serviceEnabled', 'blockedSites']);
    if (settings.serviceEnabled === false || settings.blockedSites?.includes(new URL(url).hostname)) return;
    const tab = await api.tabs.get(tabId);
    const current = [tab.pendingUrl, tab.url].find(value => value?.split('#')[0] === url.split('#')[0]);
    if (!current) return;
    await api.tabs.update(tabId, { url: api.runtime.getURL('pdf/native.html') + '#' + encodeURIComponent(current) });
  }
  const redirect = (id, url) => open(id, url).catch(error => console.debug('[Explain It] PDF tab closed:', error.message));
  api.webRequest.onHeadersReceived.addListener(details => {
    if (isPdfResponse(details)) redirect(details.tabId, details.url);
  }, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] }, ['responseHeaders']);
  api.webNavigation.onCommitted.addListener(details => {
    if (details.frameId === 0 && /^file:.*\.pdf(?:[?#]|$)/i.test(details.url)) redirect(details.tabId, details.url);
  }, { url: [{ schemes: ['file'] }] });
}
