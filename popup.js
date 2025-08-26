// Popup script for HubSpot Admin Assistant

document.addEventListener('DOMContentLoaded', function() {
    const statusElement = document.getElementById('status');
    const openSidebarBtn = document.getElementById('openSidebar');
    const testConnectionBtn = document.getElementById('testConnection');

    // Check if we're on a HubSpot page
    chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
        const currentTab = tabs[0];
        const isHubSpot = currentTab.url.includes('hubspot.com');
        
        if (isHubSpot) {
            // Get portal ID from storage to display
            chrome.storage.sync.get(['portalId'], function(result) {
                const portalId = result.portalId || 'Unknown';
                statusElement.textContent = `Connected to HubSpot page (Portal ID: ${portalId})`;
            });
        } else {
            statusElement.textContent = 'Not on a HubSpot page';
            openSidebarBtn.disabled = true;
            openSidebarBtn.textContent = 'Go to HubSpot first';
        }
    });

    // Open sidebar button
    openSidebarBtn.addEventListener('click', function() {
        chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
            const currentTab = tabs[0];
            
            // Try to open the side panel
            chrome.sidePanel.open({windowId: currentTab.windowId}).then(() => {
                console.log('Side panel opened successfully');
            }).catch((error) => {
                console.log('Side panel failed, opening in new tab');
                // Fallback: open in new tab
                chrome.tabs.create({
                    url: chrome.runtime.getURL('sidebar.html')
                });
            });
        });
    });



    // Test connection button
    testConnectionBtn.addEventListener('click', function() {
        statusElement.textContent = 'Testing connection...';
        
        // Get stored API key and portal ID
        chrome.storage.sync.get(['apiKey', 'portalId'], function(result) {
            if (!result.apiKey || !result.portalId) {
                statusElement.textContent = 'Missing API Key or Portal ID';
                return;
            }
            
            // Test the connection
            chrome.runtime.sendMessage({
                action: 'testConnection',
                data: {
                    apiKey: result.apiKey,
                    portalId: result.portalId
                }
            }, function(response) {
                if (response && response.success) {
                    statusElement.textContent = 'Connection successful!';
                } else {
                    statusElement.textContent = 'Connection failed';
                }
            });
        });
    });
});
