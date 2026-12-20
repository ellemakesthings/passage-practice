// Adds the right-click item and hands the selection to the side panel.
const MENU_ID = "make-practice";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: "Make practice questions",
    contexts: ["selection"],
  });
});

// Clicking the toolbar icon opens the panel too (it shows the empty state).
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || !info.selectionText) return;
  // open() must run inside the click handler (user gesture), so call it first.
  chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
  chrome.storage.session.set({
    pending: {
      text: info.selectionText,
      url: tab?.url ?? "",
      title: tab?.title ?? "",
      at: Date.now(),
    },
  });
});
