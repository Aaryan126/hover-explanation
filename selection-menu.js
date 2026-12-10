export const SELECTION_MENU_ID = 'explain-selected-text';

export function registerSelectionMenu(api = chrome) {
  api.runtime.onInstalled.addListener(() => {
    api.contextMenus.removeAll(() => {
      api.contextMenus.create({
        id: SELECTION_MENU_ID,
        title: 'Explain selected text',
        contexts: ['selection']
      });
    });
  });

  // Native PDF selections are available through contextMenus even though
  // Chrome does not allow our content script inside its PDF viewer.
  api.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== SELECTION_MENU_ID || !info.selectionText?.trim()) return;
    const payload = {
      term: info.selectionText.trim(),
      url: info.frameUrl || info.pageUrl || tab?.url || '',
      title: tab?.title || 'PDF selection'
    };
    const url = api.runtime.getURL('selection/selection.html') +
      '#' + encodeURIComponent(JSON.stringify(payload));
    api.windows.create({ url, type: 'popup', width: 480, height: 620 });
  });
}
