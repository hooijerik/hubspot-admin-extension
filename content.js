// Content script for HubSpot Admin Assistant
// This script runs on HubSpot pages and can interact with the page content

console.log('HubSpot Admin Assistant content script loaded');

// Listen for messages from the sidebar or background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.action) {
        case 'getPageInfo':
            // Extract information from the current HubSpot page
            const pageInfo = extractPageInfo();
            sendResponse(pageInfo);
            break;

        case 'injectData':
            // Inject data into the current page (for bulk operations)
            injectDataIntoPage(request.data);
            sendResponse({ success: true });
            break;

        case 'extractContacts':
            // Extract contact information from the current page
            const contacts = extractContactsFromPage();
            sendResponse({ contacts });
            break;

        default:
            sendResponse({ error: 'Unknown action' });
    }
});

// Extract useful information from the current HubSpot page
function extractPageInfo() {
    const pageInfo = {
        url: window.location.href,
        title: document.title,
        timestamp: new Date().toISOString(),
        pageType: detectPageType(),
        availableData: {}
    };

    // Detect what type of HubSpot page we're on
    if (window.location.pathname.includes('/contacts/')) {
        pageInfo.pageType = 'contact';
        pageInfo.availableData.contactId = extractContactId();
    } else if (window.location.pathname.includes('/companies/')) {
        pageInfo.pageType = 'company';
        pageInfo.availableData.companyId = extractCompanyId();
    } else if (window.location.pathname.includes('/deals/')) {
        pageInfo.pageType = 'deal';
        pageInfo.availableData.dealId = extractDealId();
    } else if (window.location.pathname.includes('/settings/')) {
        pageInfo.pageType = 'settings';
        pageInfo.availableData.settingsSection = extractSettingsSection();
    }

    return pageInfo;
}

// Detect the type of HubSpot page
function detectPageType() {
    const path = window.location.pathname;
    
    if (path.includes('/contacts/')) return 'contact';
    if (path.includes('/companies/')) return 'company';
    if (path.includes('/deals/')) return 'deal';
    if (path.includes('/tickets/')) return 'ticket';
    if (path.includes('/settings/')) return 'settings';
    if (path.includes('/automation/')) return 'automation';
    if (path.includes('/reports/')) return 'reports';
    
    return 'unknown';
}

// Extract contact ID from the page
function extractContactId() {
    // Try multiple selectors to find the contact ID
    const selectors = [
        '[data-contact-id]',
        '.contact-id',
        '#contactId',
        'input[name="contactId"]'
    ];

    for (const selector of selectors) {
        const element = document.querySelector(selector);
        if (element) {
            return element.getAttribute('data-contact-id') || element.value || element.textContent;
        }
    }

    // Try to extract from URL
    const urlMatch = window.location.pathname.match(/\/contacts\/(\d+)/);
    return urlMatch ? urlMatch[1] : null;
}

// Extract company ID from the page
function extractCompanyId() {
    const urlMatch = window.location.pathname.match(/\/companies\/(\d+)/);
    return urlMatch ? urlMatch[1] : null;
}

// Extract deal ID from the page
function extractDealId() {
    const urlMatch = window.location.pathname.match(/\/deals\/(\d+)/);
    return urlMatch ? urlMatch[1] : null;
}

// Extract settings section
function extractSettingsSection() {
    const path = window.location.pathname;
    const settingsMatch = path.match(/\/settings\/([^\/]+)/);
    return settingsMatch ? settingsMatch[1] : null;
}

// Extract contact information from the current page
function extractContactsFromPage() {
    const contacts = [];
    
    // Look for contact cards or lists on the page
    const contactElements = document.querySelectorAll('[data-contact], .contact-card, .contact-item');
    
    contactElements.forEach(element => {
        const contact = {
            id: element.getAttribute('data-contact-id') || element.getAttribute('data-id'),
            name: extractTextContent(element, '.contact-name, .name, h3, h4'),
            email: extractTextContent(element, '.contact-email, .email, [data-email]'),
            company: extractTextContent(element, '.contact-company, .company'),
            phone: extractTextContent(element, '.contact-phone, .phone'),
            created: extractTextContent(element, '.contact-created, .created-date')
        };
        
        if (contact.id || contact.email) {
            contacts.push(contact);
        }
    });

    return contacts;
}

// Helper function to extract text content from an element
function extractTextContent(element, selector) {
    const foundElement = element.querySelector(selector);
    return foundElement ? foundElement.textContent.trim() : null;
}

// Inject data into the current page (for bulk operations)
function injectDataIntoPage(data) {
    // This function can be used to programmatically fill forms or update fields
    // For example, bulk updating contact properties
    
    if (data.type === 'contact_update') {
        // Update contact form fields
        data.fields.forEach(field => {
            const input = document.querySelector(`[name="${field.name}"], [data-field="${field.name}"]`);
            if (input) {
                input.value = field.value;
                // Trigger change event
                input.dispatchEvent(new Event('change', { bubbles: true }));
            }
        });
    }
}

// Listen for page changes (for single-page applications)
let currentUrl = window.location.href;
const observer = new MutationObserver(() => {
    if (window.location.href !== currentUrl) {
        currentUrl = window.location.href;
        // Page changed, update any necessary state
        console.log('HubSpot page changed to:', currentUrl);
    }
});

observer.observe(document.body, {
    childList: true,
    subtree: true
});

// Add some helpful utilities to the page
window.hubspotAdminAssistant = {
    getPageInfo: extractPageInfo,
    extractContacts: extractContactsFromPage,
    injectData: injectDataIntoPage
};

// Optional: Add a small indicator when the extension is active
function addExtensionIndicator() {
    const indicator = document.createElement('div');
    indicator.id = 'hubspot-admin-indicator';
    indicator.style.cssText = `
        position: fixed;
        top: 10px;
        right: 10px;
        width: 20px;
        height: 20px;
        background: #ff7a59;
        border-radius: 50%;
        z-index: 10000;
        opacity: 0.7;
        cursor: pointer;
        transition: opacity 0.3s;
    `;
    indicator.title = 'HubSpot Admin Assistant Active';
    
    indicator.addEventListener('click', () => {
        chrome.runtime.sendMessage({ action: 'openSidePanel' });
    });
    
    indicator.addEventListener('mouseenter', () => {
        indicator.style.opacity = '1';
    });
    
    indicator.addEventListener('mouseleave', () => {
        indicator.style.opacity = '0.7';
    });
    
    document.body.appendChild(indicator);
}

// Add the indicator after a short delay to ensure the page is loaded
setTimeout(addExtensionIndicator, 2000);
