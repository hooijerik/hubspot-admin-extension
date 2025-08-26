chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.action) {
        case 'callOpenAI':
            callCustomAgent(request.data)
                .then(response => sendResponse({ success: true, data: response }))
                .catch(error => sendResponse({ success: false, error: error.message }));
            return true;
    }
    sendResponse({ success: true, echo: request });
    return true;
});

async function callCustomAgent({ userMessage, hubspotMcp }) {
    const response = await fetch('http://localhost:8000/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userMessage, hubspotMcp, session_id: "default-session" })
    });
    const data = await response.json();
    return data.response;
}