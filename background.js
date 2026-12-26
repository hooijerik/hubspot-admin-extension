// Clicking the toolbar icon opens the audit side panel.
chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) => console.error('Could not set side panel behavior:', error));
