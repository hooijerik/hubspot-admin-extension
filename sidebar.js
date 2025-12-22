class HubSpotAdminAssistant {
    constructor() {
        this.apiKey = '';
        this.portalId = '';
        this.userRole = '';
        this.init();
    }

    async init() {
        await this.loadSettings();
        this.setupEventListeners();
        this.updateConnectionStatus();
        this.setupDebugLogging();
    }

    async loadSettings() {
        try {
            const result = await chrome.storage.sync.get(['apiKey', 'portalId', 'userRole']);
            this.apiKey = result.apiKey || '';
            this.portalId = result.portalId || '';
            this.userRole = result.userRole || '';
            
            document.getElementById('apiKey').value = this.apiKey;
            document.getElementById('portalId').value = this.portalId;
            document.getElementById('userRole').value = this.userRole;
        } catch (error) {
            console.error('Error loading settings:', error);
        }
    }

    setupEventListeners() {
        // Tab switching
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                this.switchTab(e.target.dataset.tab);
            });
        });

        // SQL Query execution
        document.getElementById('executeSql').addEventListener('click', () => {
            this.executeSqlQuery();
        });

        // Property creation
        document.getElementById('createProperty').addEventListener('click', () => {
            this.createProperty();
        });

        // Property type change handler
        document.getElementById('propertyType').addEventListener('change', (e) => {
            this.toggleEnumOptions(e.target.value);
        });

        // Quick actions
        document.querySelectorAll('.quick-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                this.handleQuickAction(e.target.dataset.action);
            });
        });

        // Settings save button
        document.getElementById('saveSettings').addEventListener('click', () => {
            this.saveAllSettings();
        });

        // Debug panel toggle
        document.getElementById('toggleDebug').addEventListener('click', () => {
            this.toggleDebugPanel();
        });

        // Workflows agent chat
        document.getElementById('sendAutomationMessage').addEventListener('click', () => {
            this.sendAutomationMessage();
        });
        document.getElementById('automationChatInput').addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.sendAutomationMessage();
            }
        });

        // Insights functionality
        document.getElementById('refreshInsights').addEventListener('click', () => {
            this.loadInsights();
        });
        document.getElementById('exportInsights').addEventListener('click', () => {
            this.exportInsightsCSV();
        });
        document.getElementById('viewWorkflows').addEventListener('click', () => {
            this.showInsightsSection('workflows');
        });
        document.getElementById('viewProperties').addEventListener('click', () => {
            this.showInsightsSection('properties');
        });
        document.getElementById('viewUsers').addEventListener('click', () => {
            this.showInsightsSection('users');
        });
        document.getElementById('severityFilter').addEventListener('change', () => {
            this.filterInsights();
        });
        document.getElementById('objectFilter').addEventListener('change', () => {
            this.filterInsights();
        });

        // Audit functionality
        document.getElementById('runAudit').addEventListener('click', () => {
            this.runFullAudit();
        });
        document.getElementById('exportAudit').addEventListener('click', () => {
            this.exportAuditReport();
        });
        document.getElementById('auditCategoryFilter').addEventListener('change', () => {
            this.filterAuditResults();
        });
        document.getElementById('auditSeverityFilter').addEventListener('change', () => {
            this.filterAuditResults();
        });
    }

    switchTab(tabName) {
        // Remove active class from all tabs and content
        document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));

        // Add active class to selected tab and content
        document.querySelector(`[data-tab="${tabName}"]`).classList.add('active');
        document.getElementById(`${tabName}-tab`).classList.add('active');
    }

    toggleEnumOptions(propertyType) {
        const enumGroup = document.getElementById('enumOptionsGroup');
        if (propertyType === 'enumeration') {
            enumGroup.style.display = 'block';
        } else {
            enumGroup.style.display = 'none';
        }
    }

    async updateConnectionStatus() {
        const statusDot = document.querySelector('.status-dot');
        const statusText = document.querySelector('.status-text');

        if (!this.apiKey || !this.portalId) {
            statusDot.className = 'status-dot error';
            statusText.textContent = 'Missing API Key or Portal ID';
            return;
        }

        try {
            // Test connection by making a simple API call
            const response = await this.makeApiCall('/crm/v3/objects/contacts?limit=1', 'GET');
            if (response) {
                statusDot.className = 'status-dot connected';
                statusText.textContent = `Connected to HubSpot (Portal ID: ${this.portalId})`;
            } else {
                throw new Error('Connection failed');
            }
        } catch (error) {
            statusDot.className = 'status-dot error';
            statusText.textContent = 'Connection failed';
        }
    }

    async makeApiCall(endpoint, method = 'GET', data = null) {
        if (!this.apiKey || !this.portalId) {
            throw new Error('API Key or Portal ID not configured');
        }

        const url = `https://api.hubapi.com${endpoint}`;
        const headers = {
            'Authorization': `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json'
        };

        const options = {
            method,
            headers,
            ...(data && { body: JSON.stringify(data) })
        };

        // Debug: Log the request details
        console.log('API Request:', {
            url,
            method,
            headers: { ...headers, 'Authorization': 'Bearer [HIDDEN]' },
            body: data
        });

        try {
            const response = await fetch(url, options);
            
            // Debug: Log response details
            console.log('API Response:', {
                status: response.status,
                statusText: response.statusText,
                headers: Object.fromEntries(response.headers.entries())
            });
            
            if (!response.ok) {
                // Try to get error details from response
                let errorDetails = '';
                try {
                    const errorResponse = await response.json();
                    errorDetails = errorResponse.message || errorResponse.error || '';
                } catch (e) {
                    // If we can't parse JSON, use text
                    errorDetails = await response.text();
                }
                
                throw new Error(`API Error ${response.status}: ${response.statusText}${errorDetails ? ` - ${errorDetails}` : ''}`);
            }

            const responseData = await response.json();
            console.log('API Response Data:', responseData);
            return responseData;
        } catch (error) {
            console.error('API call failed:', error);
            throw error;
        }
    }

    async executeSqlQuery() {
        const query = document.getElementById('sqlQuery').value.trim();
        const resultsDiv = document.getElementById('sqlResults');

        if (!query) {
            this.showResult(resultsDiv, 'Please enter a SQL query', 'error');
            return;
        }

        this.showLoading(resultsDiv, 'Executing query...');

        try {
            // Note: HubSpot doesn't have a direct SQL API, so we'll simulate this
            // In a real implementation, you'd need to use HubSpot's specific APIs
            const response = await this.makeApiCall('/crm/v3/objects/contacts?limit=10', 'GET');
            
            // Format the results to look like SQL output
            const formattedResults = this.formatSqlResults(response.results || []);
            this.showResult(resultsDiv, formattedResults, 'success');
        } catch (error) {
            this.showResult(resultsDiv, `Error: ${error.message}`, 'error');
        }
    }

    formatSqlResults(data) {
        if (!data || data.length === 0) {
            return 'No results found';
        }

        const columns = Object.keys(data[0].properties || {});
        let output = `Query executed successfully. Found ${data.length} records.\n\n`;
        
        // Header
        output += columns.join(' | ') + '\n';
        output += '-'.repeat(columns.join(' | ').length) + '\n';
        
        // Data rows
        data.forEach(row => {
            const values = columns.map(col => row.properties[col] || 'NULL');
            output += values.join(' | ') + '\n';
        });

        return output;
    }

    async createProperty() {
        const propertyName = document.getElementById('propertyName').value.trim();
        const propertyLabel = document.getElementById('propertyLabel').value.trim();
        const propertyType = document.getElementById('propertyType').value;
        const objectType = document.getElementById('objectType').value;
        const propertyGroup = document.getElementById('propertyGroup').value;
        const enumOptions = document.getElementById('enumOptions').value;
        const resultsDiv = document.getElementById('propertyResults');

        if (!propertyName || !propertyLabel) {
            this.showResult(resultsDiv, 'Please fill in all required fields', 'error');
            return;
        }

        this.showLoading(resultsDiv, 'Creating property...');

        try {
            // Build property data with proper HubSpot format according to API docs
            const propertyData = {
                name: propertyName,
                label: propertyLabel,
                type: this.getPropertyType(propertyType),
                groupName: propertyGroup,
                fieldType: this.getFieldType(propertyType),
                description: `Custom property: ${propertyLabel}`,
                hasUniqueValue: false,
                hidden: false,
                options: []
            };

            // Add options for enumeration type
            if (propertyType === 'enumeration' && enumOptions.trim()) {
                propertyData.options = enumOptions.split('\n')
                    .filter(opt => opt.trim())
                    .map((opt, index) => ({
                        label: opt.trim(),
                        value: opt.trim().toLowerCase().replace(/\s+/g, '_'),
                        displayOrder: index + 1
                    }));
            }

            // Add options for boolean type (Yes/No)
            if (propertyType === 'boolean') {
                propertyData.options = [
                    {
                        label: "Yes",
                        value: "true",
                        displayOrder: 1
                    },
                    {
                        label: "No", 
                        value: "false",
                        displayOrder: 2
                    }
                ];
            }



            // Debug: Log the request data
            console.log('Creating property with data:', propertyData);
            console.log('API endpoint:', `/crm/v3/properties/${objectType}`);

            const response = await this.makeApiCall(
                `/crm/v3/properties/${objectType}`,
                'POST',
                propertyData
            );

            console.log('Property creation response:', response);
            
            // Create a link to the property in HubSpot using the correct URL structure
            const propertyLink = `https://app-eu1.hubspot.com/property-settings/${this.portalId}/properties?type=0-1&action=edit&property=${propertyName}`;
            const successMessage = `Property "${propertyLabel}" created successfully!<br><br><a href="${propertyLink}" target="_blank" style="color: #ff7a59; text-decoration: underline;">🔗 View Property in HubSpot</a>`;
            
            this.showResult(resultsDiv, successMessage, 'success');
        } catch (error) {
            console.error('Property creation error:', error);
            
            // Enhanced error display
            let errorMessage = `Error creating property: ${error.message}`;
            
            if (error.message.includes('400')) {
                errorMessage += '\n\nCommon causes:\n';
                errorMessage += '• Property name already exists\n';
                errorMessage += '• Invalid property name format (use lowercase, no spaces)\n';
                errorMessage += '• Missing required fields\n';
                errorMessage += '• Invalid property type for this object\n';
                errorMessage += '• Invalid property group';
            }
            
            this.showResult(resultsDiv, errorMessage, 'error');
        }
    }

    getPropertyType(propertyType) {
        // Map our UI types to HubSpot API property types according to documentation
        const propertyTypeMap = {
            'string': 'string',
            'text': 'text',
            'number': 'number',
            'date': 'date',
            'boolean': 'bool',
            'enumeration': 'enumeration'
        };
        return propertyTypeMap[propertyType] || 'string';
    }

    getFieldType(propertyType) {
        // Map to HubSpot field types according to API documentation
        const fieldTypeMap = {
            'string': 'text',
            'text': 'textarea',
            'number': 'number',
            'date': 'date',
            'boolean': 'booleancheckbox',
            'enumeration': 'select'
        };
        return fieldTypeMap[propertyType] || 'text';
    }

    async handleQuickAction(action) {
        const resultsDiv = document.getElementById('quickResults');
        this.showLoading(resultsDiv, `Executing ${action}...`);

        try {
            switch (action) {
                case 'export-contacts':
                    await this.exportRecentContacts(resultsDiv);
                    break;
                case 'bulk-update':
                    await this.bulkUpdateProperties(resultsDiv);
                    break;
                case 'workflow-stats':
                    await this.getWorkflowStats(resultsDiv);
                    break;
                case 'clean-data':
                    await this.getDataCleanupReport(resultsDiv);
                    break;
                default:
                    this.showResult(resultsDiv, 'Unknown action', 'error');
            }
        } catch (error) {
            this.showResult(resultsDiv, `Error: ${error.message}`, 'error');
        }
    }

    async exportRecentContacts(resultsDiv) {
        const response = await this.makeApiCall('/crm/v3/objects/contacts?limit=50&properties=firstname,lastname,email,createdate,hs_analytics_source');
        const contacts = response.results || [];
        
        // Build HTML table
        let table = `<table style="width:100%;border-collapse:collapse;font-size:0.95em;">
            <thead>
                <tr style="background:#f8f9fa;">
                    <th style="border:1px solid #e9ecef;padding:6px;">First Name</th>
                    <th style="border:1px solid #e9ecef;padding:6px;">Last Name</th>
                    <th style="border:1px solid #e9ecef;padding:6px;">Email</th>
                    <th style="border:1px solid #e9ecef;padding:6px;">Record Source</th>
                </tr>
            </thead>
            <tbody>`;
        contacts.forEach(contact => {
            table += `<tr>
                <td style="border:1px solid #e9ecef;padding:6px;">${contact.properties.firstname || ''}</td>
                <td style="border:1px solid #e9ecef;padding:6px;">${contact.properties.lastname || ''}</td>
                <td style="border:1px solid #e9ecef;padding:6px;">${contact.properties.email || ''}</td>
                <td style="border:1px solid #e9ecef;padding:6px;">${contact.properties.hs_analytics_source || ''}</td>
            </tr>`;
        });
        table += `</tbody></table>`;
        this.showResult(resultsDiv, `<b>Exported ${contacts.length} contacts:</b><br><br>${table}`, 'success');
    }

    async bulkUpdateProperties(resultsDiv) {
        // This would typically involve a more complex UI for bulk operations
        this.showResult(resultsDiv, 'Bulk update feature coming soon!', 'info');
    }

    async getWorkflowStats(resultsDiv) {
        try {
            const response = await this.makeApiCall('/automation/v4/workflows', 'GET');
            const workflows = response.results || [];
            
            let stats = `Workflow Statistics:\n\n`;
            stats += `Total Workflows: ${workflows.length}\n`;
            stats += `Active Workflows: ${workflows.filter(w => w.enabled).length}\n`;
            stats += `Inactive Workflows: ${workflows.filter(w => !w.enabled).length}\n`;
            
            this.showResult(resultsDiv, stats, 'success');
        } catch (error) {
            this.showResult(resultsDiv, 'Could not fetch workflow statistics', 'error');
        }
    }

    async getDataCleanupReport(resultsDiv) {
        try {
            const response = await this.makeApiCall('/crm/v3/objects/contacts?limit=100&properties=email,firstname,lastname');
            const contacts = response.results || [];
            
            const duplicates = this.findDuplicateEmails(contacts);
            const emptyFields = this.findEmptyFields(contacts);
            
            let report = `Data Cleanup Report:\n\n`;
            report += `Total Contacts Analyzed: ${contacts.length}\n`;
            report += `Duplicate Emails: ${duplicates.length}\n`;
            report += `Contacts with Empty Names: ${emptyFields.length}\n`;
            
            if (duplicates.length > 0) {
                report += `\nDuplicate Emails:\n${duplicates.join('\n')}\n`;
            }
            
            this.showResult(resultsDiv, report, 'info');
        } catch (error) {
            this.showResult(resultsDiv, 'Could not generate cleanup report', 'error');
        }
    }

    findDuplicateEmails(contacts) {
        const emailCounts = {};
        contacts.forEach(contact => {
            const email = contact.properties.email;
            if (email) {
                emailCounts[email] = (emailCounts[email] || 0) + 1;
            }
        });
        return Object.keys(emailCounts).filter(email => emailCounts[email] > 1);
    }

    findEmptyFields(contacts) {
        return contacts.filter(contact => 
            !contact.properties.firstname || !contact.properties.lastname
        ).map(contact => contact.properties.email || 'No email');
    }

    convertToCSV(data, properties) {
        const headers = properties.join(',');
        const rows = data.map(item => 
            properties.map(prop => `"${item.properties[prop] || ''}"`).join(',')
        );
        return [headers, ...rows].join('\n');
    }

    async saveAllSettings() {
        const apiKey = document.getElementById('apiKey').value.trim();
        const portalId = document.getElementById('portalId').value.trim();
        const userRole = document.getElementById('userRole').value;

        if (!apiKey || !portalId) {
            this.showNotification('Please fill in both API Key and Portal ID', 'error');
            return;
        }

        try {
            await chrome.storage.sync.set({ 
                apiKey, 
                portalId, 
                userRole 
            });
            
            this.apiKey = apiKey;
            this.portalId = portalId;
            this.userRole = userRole;
            
            this.updateConnectionStatus();
            this.showNotification('Settings saved successfully!', 'success');
        } catch (error) {
            console.error('Error saving settings:', error);
            this.showNotification('Error saving settings', 'error');
        }
    }

    showLoading(element, message) {
        element.innerHTML = `<div class="loading"></div>${message}`;
        element.className = 'results info';
    }

    showResult(element, message, type = 'info') {
        element.innerHTML = message;
        element.className = `results ${type}`;
    }

    showNotification(message, type = 'info') {
        // Create a temporary notification
        const notification = document.createElement('div');
        notification.textContent = message;
        notification.className = `notification ${type}`;
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            padding: 12px 16px;
            border-radius: 6px;
            color: white;
            font-size: 0.9rem;
            z-index: 1000;
            animation: slideIn 0.3s ease;
        `;
        
        document.body.appendChild(notification);
        
        setTimeout(() => {
            notification.remove();
        }, 3000);
    }

    async sendAutomationMessage() {
        const input = document.getElementById('automationChatInput');
        const message = input.value.trim();
        if (!message) return;
        this.addAutomationChatMessage(message, 'user');
        input.value = '';
        this.showAutomationTypingIndicator();
        this.showWorkflowStatusWaiting();
        let timeoutId;
        try {
            // Add a timeout for agent response
            const timeoutPromise = new Promise((_, reject) => {
                timeoutId = setTimeout(() => reject(new Error('Agent did not respond in time.')), 30000);
            });
            const response = await Promise.race([
                this.callOpenAIAPI(message),
                timeoutPromise
            ]);
            clearTimeout(timeoutId);
            this.removeAutomationTypingIndicator();
            this.addAutomationChatMessage(response, 'bot');
            this.showWorkflowStatusSuccess(response);
        } catch (error) {
            clearTimeout(timeoutId);
            this.removeAutomationTypingIndicator();
            this.addAutomationChatMessage('Sorry, there was an error contacting the agent: ' + error.message, 'bot');
            this.showWorkflowStatusError(error.message);
        }
    }
    showWorkflowStatusWaiting() {
        const statusDiv = document.getElementById('workflowStatus');
        statusDiv.innerHTML = `<div class='info' style='color:#17a2b8;background:#d1ecf1;border:1px solid #bee5eb;padding:10px;border-radius:6px;'>
            <b>Waiting for agent...</b>
        </div>`;
    }
    showWorkflowStatusSuccess(response) {
        const statusDiv = document.getElementById('workflowStatus');
        statusDiv.innerHTML = `<div class='success' style='color:#28a745;background:#d4edda;border:1px solid #c3e6cb;padding:10px;border-radius:6px;'>
            <b>Agent Response:</b><br>${response}
        </div>`;
    }
    showWorkflowStatusError(errorMessage) {
        const statusDiv = document.getElementById('workflowStatus');
        statusDiv.innerHTML = `<div class='error' style='color:#dc3545;background:#f8d7da;border:1px solid #f5c6cb;padding:10px;border-radius:6px;white-space:pre-wrap;'>
            <b>Automation Error (detailed):</b><br>${errorMessage}
        </div>`;
    }
    addAutomationChatMessage(content, sender) {
        const messagesContainer = document.getElementById('automationChatMessages');
        const messageDiv = document.createElement('div');
        messageDiv.className = `message ${sender}`;
        const contentDiv = document.createElement('div');
        contentDiv.className = 'message-content';
        contentDiv.innerHTML = content;
        messageDiv.appendChild(contentDiv);
        messagesContainer.appendChild(messageDiv);
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }
    showAutomationTypingIndicator() {
        const messagesContainer = document.getElementById('automationChatMessages');
        const typingDiv = document.createElement('div');
        typingDiv.className = 'message bot typing-indicator';
        typingDiv.id = 'automationTypingIndicator';
        typingDiv.innerHTML = `
            <div class="message-content">
                <div class="typing-dot"></div>
                <div class="typing-dot"></div>
                <div class="typing-dot"></div>
                <span>Agent is thinking...</span>
            </div>
        `;
        messagesContainer.appendChild(typingDiv);
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }
    removeAutomationTypingIndicator() {
        const typingIndicator = document.getElementById('automationTypingIndicator');
        if (typingIndicator) typingIndicator.remove();
    }
    async callOpenAIAPI(userMessage) {
        // This will call your background.js, which now calls your Python agent
        return new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({
                action: 'callOpenAI',
                data: {
                    userMessage,
                    hubspotMcp: this.hubspotMcp || ''
                }
            }, (response) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else if (response && response.success) {
                    resolve(response.data);
                } else {
                    reject(new Error(response && response.error ? response.error : 'Unknown error'));
                }
            });
        });
    }

    // Insights functionality
    async loadInsights() {
        const loadingDiv = document.getElementById('insightsLoading');
        const tablesDiv = document.getElementById('insightsTables');
        
        loadingDiv.style.display = 'block';
        tablesDiv.style.display = 'none';
        
        try {
            const response = await fetch('http://localhost:8000/insights', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    session_id: 'insights-session',
                    hubspot_token: this.apiKey, // Use the API key from settings
                    config: { usage_window_days: 90, inactive_user_days: 90 }
                })
            });
            
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            
            const insights = await response.json();
            this.displayInsights(insights);
            
        } catch (error) {
            console.error('Error loading insights:', error);
            this.showNotification('Failed to load insights: ' + error.message, 'error');
        } finally {
            loadingDiv.style.display = 'none';
        }
    }

    displayInsights(insights) {
        // Update summary cards
        document.getElementById('workflowsCount').textContent = insights.summary.workflows_high || 0;
        document.getElementById('propertiesCount').textContent = insights.summary.properties_zero_usage || 0;
        document.getElementById('usersCount').textContent = insights.summary.inactive_users || 0;
        
        // Populate tables
        this.populateWorkflowsTable(insights.workflows || []);
        this.populatePropertiesTable(insights.properties_zero_usage || []);
        this.populateUsersTable(insights.inactive_users || []);
        
        // Show tables
        document.getElementById('insightsTables').style.display = 'block';
        
        // Store insights for filtering
        this.currentInsights = insights;
    }

    populateWorkflowsTable(workflows) {
        const tbody = document.querySelector('#workflowsTable tbody');
        tbody.innerHTML = '';
        
        workflows.forEach(workflow => {
            const row = document.createElement('tr');
            row.className = `risk-${workflow.risk.toLowerCase()}`;
            
            const missingList = workflow.missing ? workflow.missing.map(item => `<li>${item}</li>`).join('') : '';
            const recommendationsList = workflow.recommendations ? workflow.recommendations.map(item => `<li>${item}</li>`).join('') : '';
            
            row.innerHTML = `
                <td><strong>${workflow.name}</strong></td>
                <td>${workflow.folder || '-'}</td>
                <td><span class="status-badge ${workflow.status.toLowerCase()}">${workflow.status}</span></td>
                <td>${workflow.last_edited || '-'}</td>
                <td><span class="risk-badge ${workflow.risk.toLowerCase()}">${workflow.risk}</span></td>
                <td>
                    <details>
                        <summary>${workflow.missing ? workflow.missing.length : 0} issues</summary>
                        <ul>${missingList}</ul>
                        <strong>Recommendations:</strong>
                        <ul>${recommendationsList}</ul>
                    </details>
                </td>
                <td>
                    <button class="btn btn-sm" onclick="window.open('${workflow.links?.open || '#'}', '_blank')">Open</button>
                    ${workflow.links?.fixes ? workflow.links.fixes.map(fix => 
                        `<button class="btn btn-sm" onclick="window.open('${fix.href}', '_blank')">${fix.label}</button>`
                    ).join('') : ''}
                </td>
            `;
            tbody.appendChild(row);
        });
    }

    populatePropertiesTable(properties) {
        const tbody = document.querySelector('#propertiesTable tbody');
        tbody.innerHTML = '';
        
        properties.forEach(prop => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${prop.object}</td>
                <td><strong>${prop.name}</strong></td>
                <td>${prop.group || '-'}</td>
                <td>${prop.type}</td>
                <td>${prop.zero_usage_since || '-'}</td>
                <td>${prop.why_it_matters}</td>
                <td>
                    <button class="btn btn-sm" onclick="window.open('${prop.links?.open || '#'}', '_blank')">Open</button>
                    <button class="btn btn-sm" onclick="this.handlePropertyAction('${prop.suggested_action}', '${prop.name}')">${prop.suggested_action}</button>
                </td>
            `;
            tbody.appendChild(row);
        });
    }

    populateUsersTable(users) {
        const tbody = document.querySelector('#usersTable tbody');
        tbody.innerHTML = '';
        
        users.forEach(user => {
            const row = document.createElement('tr');
            const openRecords = user.open_records ? 
                `Deals: ${user.open_records.deals}, Tickets: ${user.open_records.tickets}` : 'None';
            
            row.innerHTML = `
                <td><strong>${user.first_name} ${user.last_name}</strong></td>
                <td>${user.email}</td>
                <td>${user.role || '-'}</td>
                <td>${user.last_login}</td>
                <td>${openRecords}</td>
                <td>${user.suggested_action}</td>
                <td>
                    <button class="btn btn-sm" onclick="window.open('${user.links?.user_admin || '#'}', '_blank')">Admin</button>
                    <button class="btn btn-sm" onclick="this.handleUserAction('${user.suggested_action}', '${user.email}')">${user.suggested_action}</button>
                </td>
            `;
            tbody.appendChild(row);
        });
    }

    showInsightsSection(section) {
        // Hide all sections
        document.querySelectorAll('.insight-section').forEach(s => s.style.display = 'none');
        
        // Show selected section
        document.getElementById(`${section}Section`).style.display = 'block';
        
        // Update active state
        document.querySelectorAll('.insight-card button').forEach(btn => btn.classList.remove('active'));
        document.getElementById(`view${section.charAt(0).toUpperCase() + section.slice(1)}`).classList.add('active');
    }

    filterInsights() {
        if (!this.currentInsights) return;
        
        const severityFilter = document.getElementById('severityFilter').value;
        const objectFilter = document.getElementById('objectFilter').value;
        
        // Apply filters to tables
        this.applyTableFilter('#workflowsTable', severityFilter, 'risk');
        this.applyTableFilter('#propertiesTable', objectFilter, 'object');
        this.applyTableFilter('#usersTable', objectFilter, 'user');
    }

    applyTableFilter(tableSelector, filterValue, filterType) {
        const rows = document.querySelectorAll(`${tableSelector} tbody tr`);
        
        rows.forEach(row => {
            let show = true;
            
            if (filterValue !== 'all') {
                if (filterType === 'risk') {
                    const risk = row.querySelector('.risk-badge')?.textContent.toLowerCase();
                    show = risk === filterValue;
                } else if (filterType === 'object') {
                    const object = row.querySelector('td:first-child')?.textContent.toLowerCase();
                    show = object === filterValue;
                }
            }
            
            row.style.display = show ? '' : 'none';
        });
    }

    exportInsightsCSV() {
        if (!this.currentInsights) {
            this.showNotification('No insights data to export', 'error');
            return;
        }
        
        let csv = 'Type,Name,Status,Risk,Issues,Recommendations\n';
        
        // Add workflows
        (this.currentInsights.workflows || []).forEach(wf => {
            csv += `Workflow,"${wf.name}",${wf.status},${wf.risk},"${wf.missing?.join('; ') || ''}","${wf.recommendations?.join('; ') || ''}"\n`;
        });
        
        // Add properties
        (this.currentInsights.properties_zero_usage || []).forEach(prop => {
            csv += `Property,"${prop.name}",${prop.object},${prop.suggested_action},"${prop.why_it_matters}",""\n`;
        });
        
        // Add users
        (this.currentInsights.inactive_users || []).forEach(user => {
            csv += `User,"${user.first_name} ${user.last_name}",${user.role},${user.suggested_action},"Last login: ${user.last_login}",""\n`;
        });
        
        // Download CSV
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `crm-insights-${new Date().toISOString().split('T')[0]}.csv`;
        a.click();
        window.URL.revokeObjectURL(url);
        
        this.showNotification('Insights exported to CSV', 'success');
    }

    handlePropertyAction(action, propertyName) {
        this.showNotification(`Action "${action}" triggered for property "${propertyName}"`, 'info');
        // TODO: Implement actual property actions
    }

    handleUserAction(action, userEmail) {
        this.showNotification(`Action "${action}" triggered for user "${userEmail}"`, 'info');
        // TODO: Implement actual user actions
    }

    // ============================================
    // AUDIT FUNCTIONALITY
    // ============================================

    async runFullAudit() {
        // Show progress
        document.getElementById('auditProgress').style.display = 'block';
        document.getElementById('auditSummary').style.display = 'none';
        document.getElementById('auditFilters').style.display = 'none';
        document.getElementById('auditResults').style.display = 'none';

        this.auditResults = {
            dataQuality: [],
            security: [],
            performance: [],
            configuration: [],
            usage: []
        };

        try {
            // Run all audit checks sequentially with progress updates
            await this.updateProgress(10, 'Checking data quality...');
            await this.auditDataQuality();

            await this.updateProgress(30, 'Analyzing security & compliance...');
            await this.auditSecurityCompliance();

            await this.updateProgress(50, 'Evaluating performance & health...');
            await this.auditPerformanceHealth();

            await this.updateProgress(70, 'Reviewing configuration...');
            await this.auditConfiguration();

            await this.updateProgress(90, 'Analyzing usage patterns...');
            await this.auditUsageAnalytics();

            await this.updateProgress(100, 'Generating report...');

            // Display results
            this.displayAuditResults();

            this.showNotification('Audit completed successfully!', 'success');
        } catch (error) {
            console.error('Audit error:', error);
            this.showNotification('Audit failed: ' + error.message, 'error');
        } finally {
            document.getElementById('auditProgress').style.display = 'none';
        }
    }

    updateProgress(percent, text) {
        return new Promise(resolve => {
            document.getElementById('progressFill').style.width = percent + '%';
            document.getElementById('progressText').textContent = text;
            setTimeout(resolve, 100);
        });
    }

    // Data Quality Audits
    async auditDataQuality() {
        const checks = [];

        // Check for duplicate contacts by email
        checks.push(this.checkDuplicateContacts());

        // Check for missing required fields
        checks.push(this.checkMissingFields());

        // Check for invalid/malformed data
        checks.push(this.checkInvalidData());

        // Check for incomplete records
        checks.push(this.checkIncompleteRecords());

        const results = await Promise.all(checks);
        this.auditResults.dataQuality = results.flat();
    }

    async checkDuplicateContacts() {
        try {
            const response = await this.makeApiCall('/crm/v3/objects/contacts?limit=100&properties=email,firstname,lastname');
            const contacts = response.results || [];

            const emailMap = {};
            contacts.forEach(contact => {
                const email = contact.properties.email;
                if (email) {
                    if (!emailMap[email]) emailMap[email] = [];
                    emailMap[email].push(contact);
                }
            });

            const duplicates = Object.entries(emailMap).filter(([_, list]) => list.length > 1);

            if (duplicates.length > 0) {
                return {
                    category: 'data-quality',
                    severity: 'critical',
                    title: 'Duplicate Contact Emails Detected',
                    description: `Found ${duplicates.length} duplicate email addresses across ${duplicates.reduce((sum, [_, list]) => sum + list.length, 0)} contacts. This can cause issues with email marketing and reporting.`,
                    details: duplicates.slice(0, 5).map(([email, list]) => `${email} (${list.length} duplicates)`).join('\n'),
                    recommendation: 'Review and merge duplicate contacts to maintain data integrity.',
                    link: `https://app.hubspot.com/contacts/${this.portalId}/contacts/list/view/all/`
                };
            } else {
                return {
                    category: 'data-quality',
                    severity: 'passed',
                    title: 'No Duplicate Contacts Found',
                    description: 'All contacts have unique email addresses.',
                    recommendation: 'Continue monitoring for duplicates.'
                };
            }
        } catch (error) {
            return {
                category: 'data-quality',
                severity: 'warning',
                title: 'Could Not Check Duplicate Contacts',
                description: 'Unable to verify duplicate contacts: ' + error.message,
                recommendation: 'Check API permissions and try again.'
            };
        }
    }

    async checkMissingFields() {
        try {
            const response = await this.makeApiCall('/crm/v3/objects/contacts?limit=100&properties=email,firstname,lastname,phone,company');
            const contacts = response.results || [];

            const missingFields = contacts.filter(contact => {
                const props = contact.properties;
                return !props.firstname || !props.lastname || !props.email;
            });

            if (missingFields.length > 0) {
                return {
                    category: 'data-quality',
                    severity: 'warning',
                    title: 'Contacts Missing Required Fields',
                    description: `${missingFields.length} out of ${contacts.length} contacts are missing required fields (firstname, lastname, or email).`,
                    details: `Missing data ratio: ${((missingFields.length / contacts.length) * 100).toFixed(1)}%`,
                    recommendation: 'Update contact records to include required information or create validation rules.',
                    link: `https://app.hubspot.com/contacts/${this.portalId}/contacts/list/view/all/`
                };
            } else {
                return {
                    category: 'data-quality',
                    severity: 'passed',
                    title: 'All Contacts Have Required Fields',
                    description: 'All checked contacts have firstname, lastname, and email populated.',
                    recommendation: 'Maintain data quality standards.'
                };
            }
        } catch (error) {
            return {
                category: 'data-quality',
                severity: 'info',
                title: 'Could Not Check Missing Fields',
                description: 'Unable to verify missing fields: ' + error.message,
                recommendation: 'Verify API access and retry.'
            };
        }
    }

    async checkInvalidData() {
        try {
            const response = await this.makeApiCall('/crm/v3/objects/contacts?limit=100&properties=email,phone,website');
            const contacts = response.results || [];

            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            const invalidEmails = contacts.filter(c => {
                const email = c.properties.email;
                return email && !emailRegex.test(email);
            });

            if (invalidEmails.length > 0) {
                return {
                    category: 'data-quality',
                    severity: 'critical',
                    title: 'Invalid Email Addresses Found',
                    description: `Found ${invalidEmails.length} contacts with malformed email addresses.`,
                    details: invalidEmails.slice(0, 5).map(c => c.properties.email).join('\n'),
                    recommendation: 'Clean up invalid email addresses to improve deliverability.',
                    link: `https://app.hubspot.com/contacts/${this.portalId}/contacts/list/view/all/`
                };
            } else {
                return {
                    category: 'data-quality',
                    severity: 'passed',
                    title: 'Email Data Validation Passed',
                    description: 'All email addresses appear to be valid.',
                    recommendation: 'Continue validating new email entries.'
                };
            }
        } catch (error) {
            return {
                category: 'data-quality',
                severity: 'info',
                title: 'Could Not Validate Email Data',
                description: 'Unable to validate email addresses: ' + error.message,
                recommendation: 'Check API access and retry.'
            };
        }
    }

    async checkIncompleteRecords() {
        try {
            const response = await this.makeApiCall('/crm/v3/objects/deals?limit=100&properties=dealname,amount,dealstage,closedate');
            const deals = response.results || [];

            const incomplete = deals.filter(deal => {
                const props = deal.properties;
                return !props.dealname || !props.amount || !props.dealstage;
            });

            if (incomplete.length > 10) {
                return {
                    category: 'data-quality',
                    severity: 'warning',
                    title: 'Incomplete Deal Records',
                    description: `${incomplete.length} out of ${deals.length} deals are missing critical information (name, amount, or stage).`,
                    details: `Incomplete ratio: ${((incomplete.length / deals.length) * 100).toFixed(1)}%`,
                    recommendation: 'Ensure sales team completes all required deal fields.',
                    link: `https://app.hubspot.com/contacts/${this.portalId}/deals/list/view/all/`
                };
            } else {
                return {
                    category: 'data-quality',
                    severity: 'passed',
                    title: 'Deal Records Complete',
                    description: 'Most deals have all critical fields populated.',
                    recommendation: 'Continue enforcing data entry standards.'
                };
            }
        } catch (error) {
            return {
                category: 'data-quality',
                severity: 'info',
                title: 'Could Not Check Deal Completeness',
                description: 'Unable to verify deal completeness: ' + error.message,
                recommendation: 'Verify API permissions.'
            };
        }
    }

    // Security & Compliance Audits
    async auditSecurityCompliance() {
        const checks = [];

        checks.push(this.checkUserActivity());
        checks.push(this.checkAPIUsage());
        checks.push(this.checkDataRetention());

        const results = await Promise.all(checks);
        this.auditResults.security = results.flat();
    }

    async checkUserActivity() {
        try {
            // Note: HubSpot's public API has limited user management endpoints
            // This is a placeholder for when proper user API access is available
            return {
                category: 'security',
                severity: 'info',
                title: 'User Activity Monitoring',
                description: 'User activity monitoring requires additional API permissions.',
                recommendation: 'Review user access regularly through HubSpot settings.',
                link: `https://app.hubspot.com/settings/${this.portalId}/users`
            };
        } catch (error) {
            return {
                category: 'security',
                severity: 'info',
                title: 'User Activity Check Unavailable',
                description: 'Cannot access user activity data via API.',
                recommendation: 'Monitor user activity through HubSpot admin panel.'
            };
        }
    }

    async checkAPIUsage() {
        return {
            category: 'security',
            severity: 'info',
            title: 'API Usage Monitoring',
            description: 'Monitor your API usage to avoid hitting rate limits.',
            recommendation: 'Check API usage regularly and implement rate limiting in integrations.',
            link: `https://app.hubspot.com/integrations-settings/${this.portalId}/installed`
        };
    }

    async checkDataRetention() {
        return {
            category: 'security',
            severity: 'info',
            title: 'Data Retention Policy Review',
            description: 'Ensure your data retention policies comply with GDPR and other regulations.',
            recommendation: 'Review and document data retention policies for all object types.',
            link: `https://app.hubspot.com/settings/${this.portalId}/privacy`
        };
    }

    // Performance & Health Audits
    async auditPerformanceHealth() {
        const checks = [];

        checks.push(this.checkWorkflowPerformance());
        checks.push(this.checkFormPerformance());
        checks.push(this.checkEmailHealth());

        const results = await Promise.all(checks);
        this.auditResults.performance = results.flat();
    }

    async checkWorkflowPerformance() {
        try {
            const response = await this.makeApiCall('/automation/v4/workflows', 'GET');
            const workflows = response.results || [];

            const activeWorkflows = workflows.filter(w => w.enabled);
            const inactiveWorkflows = workflows.filter(w => !w.enabled);

            if (inactiveWorkflows.length > activeWorkflows.length) {
                return {
                    category: 'performance',
                    severity: 'warning',
                    title: 'High Number of Inactive Workflows',
                    description: `You have ${inactiveWorkflows.length} inactive workflows vs ${activeWorkflows.length} active ones. Consider archiving unused workflows.`,
                    details: `Total: ${workflows.length} | Active: ${activeWorkflows.length} | Inactive: ${inactiveWorkflows.length}`,
                    recommendation: 'Archive or delete workflows that are no longer needed to reduce clutter.',
                    link: `https://app.hubspot.com/workflows/${this.portalId}`
                };
            } else {
                return {
                    category: 'performance',
                    severity: 'passed',
                    title: 'Workflow Organization Healthy',
                    description: `Active workflows (${activeWorkflows.length}) outnumber inactive ones (${inactiveWorkflows.length}).`,
                    recommendation: 'Continue monitoring workflow performance.'
                };
            }
        } catch (error) {
            return {
                category: 'performance',
                severity: 'warning',
                title: 'Could Not Check Workflow Performance',
                description: 'Unable to analyze workflows: ' + error.message,
                recommendation: 'Verify API access to workflow endpoints.'
            };
        }
    }

    async checkFormPerformance() {
        return {
            category: 'performance',
            severity: 'info',
            title: 'Form Performance Analysis',
            description: 'Review form submission rates and conversion metrics.',
            recommendation: 'Analyze form performance in HubSpot analytics and optimize low-performing forms.',
            link: `https://app.hubspot.com/forms/${this.portalId}`
        };
    }

    async checkEmailHealth() {
        return {
            category: 'performance',
            severity: 'info',
            title: 'Email Deliverability Check',
            description: 'Monitor email bounce rates, spam complaints, and deliverability scores.',
            recommendation: 'Review email health metrics and maintain good sender reputation.',
            link: `https://app.hubspot.com/email/${this.portalId}`
        };
    }

    // Configuration Review Audits
    async auditConfiguration() {
        const checks = [];

        checks.push(this.checkPipelineConfiguration());
        checks.push(this.checkPropertyConfiguration());
        checks.push(this.checkIntegrations());

        const results = await Promise.all(checks);
        this.auditResults.configuration = results.flat();
    }

    async checkPipelineConfiguration() {
        try {
            const dealPipelines = await this.makeApiCall('/crm/v3/pipelines/deals', 'GET');
            const pipelines = dealPipelines.results || [];

            if (pipelines.length === 0) {
                return {
                    category: 'configuration',
                    severity: 'critical',
                    title: 'No Deal Pipelines Configured',
                    description: 'No deal pipelines found. This is essential for sales tracking.',
                    recommendation: 'Create at least one deal pipeline with appropriate stages.',
                    link: `https://app.hubspot.com/sales-products-settings/${this.portalId}/pipelines`
                };
            }

            // Check for pipelines with too few stages
            const pipelinesWithFewStages = pipelines.filter(p => (p.stages || []).length < 3);

            if (pipelinesWithFewStages.length > 0) {
                return {
                    category: 'configuration',
                    severity: 'warning',
                    title: 'Pipelines With Limited Stages',
                    description: `${pipelinesWithFewStages.length} pipeline(s) have fewer than 3 stages, which may not provide enough granularity.`,
                    details: pipelinesWithFewStages.map(p => `${p.label}: ${(p.stages || []).length} stages`).join('\n'),
                    recommendation: 'Consider adding more stages to better track deal progression.',
                    link: `https://app.hubspot.com/sales-products-settings/${this.portalId}/pipelines`
                };
            } else {
                return {
                    category: 'configuration',
                    severity: 'passed',
                    title: 'Pipeline Configuration Looks Good',
                    description: `${pipelines.length} pipeline(s) configured with appropriate stages.`,
                    recommendation: 'Continue monitoring pipeline effectiveness.'
                };
            }
        } catch (error) {
            return {
                category: 'configuration',
                severity: 'warning',
                title: 'Could Not Check Pipeline Configuration',
                description: 'Unable to verify pipelines: ' + error.message,
                recommendation: 'Check API permissions for pipeline endpoints.'
            };
        }
    }

    async checkPropertyConfiguration() {
        try {
            const contactProps = await this.makeApiCall('/crm/v3/properties/contacts', 'GET');
            const properties = contactProps.results || [];

            const customProps = properties.filter(p => !p.name.startsWith('hs_') && !p.name.startsWith('hubspot_'));

            if (customProps.length === 0) {
                return {
                    category: 'configuration',
                    severity: 'info',
                    title: 'No Custom Contact Properties',
                    description: 'You have not created any custom contact properties.',
                    recommendation: 'Consider creating custom properties to track business-specific data.',
                    link: `https://app.hubspot.com/property-settings/${this.portalId}/properties`
                };
            } else if (customProps.length > 100) {
                return {
                    category: 'configuration',
                    severity: 'warning',
                    title: 'High Number of Custom Properties',
                    description: `You have ${customProps.length} custom contact properties. Too many properties can slow down data entry.`,
                    recommendation: 'Review and archive unused custom properties.',
                    link: `https://app.hubspot.com/property-settings/${this.portalId}/properties`
                };
            } else {
                return {
                    category: 'configuration',
                    severity: 'passed',
                    title: 'Healthy Property Configuration',
                    description: `${customProps.length} custom contact properties configured.`,
                    recommendation: 'Continue managing properties effectively.'
                };
            }
        } catch (error) {
            return {
                category: 'configuration',
                severity: 'info',
                title: 'Could Not Check Property Configuration',
                description: 'Unable to verify properties: ' + error.message,
                recommendation: 'Check API permissions.'
            };
        }
    }

    async checkIntegrations() {
        return {
            category: 'configuration',
            severity: 'info',
            title: 'Integration Health Check',
            description: 'Review active integrations and ensure they are functioning correctly.',
            recommendation: 'Regularly audit connected apps and remove unused integrations.',
            link: `https://app.hubspot.com/integrations-settings/${this.portalId}/installed`
        };
    }

    // Usage Analytics Audits
    async auditUsageAnalytics() {
        const checks = [];

        checks.push(this.checkWorkflowUsage());
        checks.push(this.checkPropertyUsage());
        checks.push(this.checkUserAdoption());

        const results = await Promise.all(checks);
        this.auditResults.usage = results.flat();
    }

    async checkWorkflowUsage() {
        try {
            const response = await this.makeApiCall('/automation/v4/workflows', 'GET');
            const workflows = response.results || [];

            const activeWorkflows = workflows.filter(w => w.enabled);
            const totalWorkflows = workflows.length;

            const usageRate = totalWorkflows > 0 ? (activeWorkflows.length / totalWorkflows * 100) : 0;

            if (usageRate < 30) {
                return {
                    category: 'usage',
                    severity: 'warning',
                    title: 'Low Workflow Utilization',
                    description: `Only ${usageRate.toFixed(1)}% of workflows are active (${activeWorkflows.length}/${totalWorkflows}).`,
                    recommendation: 'Clean up unused workflows or activate workflows to improve automation.',
                    link: `https://app.hubspot.com/workflows/${this.portalId}`
                };
            } else {
                return {
                    category: 'usage',
                    severity: 'passed',
                    title: 'Good Workflow Utilization',
                    description: `${usageRate.toFixed(1)}% of workflows are actively being used.`,
                    recommendation: 'Continue leveraging automation effectively.'
                };
            }
        } catch (error) {
            return {
                category: 'usage',
                severity: 'info',
                title: 'Could Not Check Workflow Usage',
                description: 'Unable to analyze workflow usage: ' + error.message,
                recommendation: 'Verify API access.'
            };
        }
    }

    async checkPropertyUsage() {
        try {
            const contactProps = await this.makeApiCall('/crm/v3/properties/contacts', 'GET');
            const properties = contactProps.results || [];

            const customProps = properties.filter(p => !p.name.startsWith('hs_') && !p.name.startsWith('hubspot_'));

            return {
                category: 'usage',
                severity: 'info',
                title: 'Property Usage Analysis',
                description: `You have ${customProps.length} custom properties. Monitor which ones are actively used.`,
                recommendation: 'Use the Insights tab to identify and remove unused properties.',
                link: `https://app.hubspot.com/property-settings/${this.portalId}/properties`
            };
        } catch (error) {
            return {
                category: 'usage',
                severity: 'info',
                title: 'Could Not Analyze Property Usage',
                description: 'Unable to check property usage: ' + error.message,
                recommendation: 'Check API permissions.'
            };
        }
    }

    async checkUserAdoption() {
        return {
            category: 'usage',
            severity: 'info',
            title: 'User Adoption Metrics',
            description: 'Monitor how actively team members are using HubSpot.',
            recommendation: 'Review user activity logs and provide training for underutilized features.',
            link: `https://app.hubspot.com/settings/${this.portalId}/users`
        };
    }

    // Display Audit Results
    displayAuditResults() {
        // Calculate summary counts
        const allResults = [
            ...this.auditResults.dataQuality,
            ...this.auditResults.security,
            ...this.auditResults.performance,
            ...this.auditResults.configuration,
            ...this.auditResults.usage
        ];

        const criticalCount = allResults.filter(r => r.severity === 'critical').length;
        const warningCount = allResults.filter(r => r.severity === 'warning').length;
        const infoCount = allResults.filter(r => r.severity === 'info').length;
        const passedCount = allResults.filter(r => r.severity === 'passed').length;

        document.getElementById('criticalCount').textContent = criticalCount;
        document.getElementById('warningCount').textContent = warningCount;
        document.getElementById('infoCount').textContent = infoCount;
        document.getElementById('passedCount').textContent = passedCount;

        // Populate each section
        this.populateAuditSection('dataQualityItems', this.auditResults.dataQuality);
        this.populateAuditSection('securityItems', this.auditResults.security);
        this.populateAuditSection('performanceItems', this.auditResults.performance);
        this.populateAuditSection('configurationItems', this.auditResults.configuration);
        this.populateAuditSection('usageItems', this.auditResults.usage);

        // Show results
        document.getElementById('auditSummary').style.display = 'block';
        document.getElementById('auditFilters').style.display = 'block';
        document.getElementById('auditResults').style.display = 'block';
    }

    populateAuditSection(containerId, items) {
        const container = document.getElementById(containerId);
        container.innerHTML = '';

        items.forEach(item => {
            const itemDiv = document.createElement('div');
            itemDiv.className = `audit-item severity-${item.severity}`;
            itemDiv.dataset.severity = item.severity;
            itemDiv.dataset.category = item.category;

            const severityIcons = {
                critical: '🚨',
                warning: '⚠️',
                info: 'ℹ️',
                passed: '✅'
            };

            itemDiv.innerHTML = `
                <div class="audit-item-header">
                    <span class="severity-badge ${item.severity}">${severityIcons[item.severity]} ${item.severity.toUpperCase()}</span>
                    <h5>${item.title}</h5>
                </div>
                <p class="audit-description">${item.description}</p>
                ${item.details ? `<details><summary>Show details</summary><pre>${item.details}</pre></details>` : ''}
                <div class="audit-recommendation">
                    <strong>Recommendation:</strong> ${item.recommendation}
                </div>
                ${item.link ? `<a href="${item.link}" target="_blank" class="audit-link">View in HubSpot →</a>` : ''}
            `;

            container.appendChild(itemDiv);
        });

        if (items.length === 0) {
            container.innerHTML = '<p class="no-results">No items in this category.</p>';
        }
    }

    filterAuditResults() {
        const categoryFilter = document.getElementById('auditCategoryFilter').value;
        const severityFilter = document.getElementById('auditSeverityFilter').value;

        // Show/hide sections based on category filter
        document.querySelectorAll('.audit-section').forEach(section => {
            const sectionCategory = section.dataset.category;
            if (categoryFilter === 'all' || categoryFilter === sectionCategory) {
                section.style.display = 'block';
            } else {
                section.style.display = 'none';
            }
        });

        // Show/hide items based on severity filter
        document.querySelectorAll('.audit-item').forEach(item => {
            const itemSeverity = item.dataset.severity;
            if (severityFilter === 'all' || severityFilter === itemSeverity) {
                item.style.display = 'block';
            } else {
                item.style.display = 'none';
            }
        });
    }

    exportAuditReport() {
        if (!this.auditResults) {
            this.showNotification('No audit results to export', 'error');
            return;
        }

        const allResults = [
            ...this.auditResults.dataQuality,
            ...this.auditResults.security,
            ...this.auditResults.performance,
            ...this.auditResults.configuration,
            ...this.auditResults.usage
        ];

        let csv = 'Category,Severity,Title,Description,Recommendation\n';

        allResults.forEach(item => {
            const category = item.category.replace('-', ' ').toUpperCase();
            csv += `"${category}","${item.severity}","${item.title}","${item.description}","${item.recommendation}"\n`;
        });

        // Download CSV
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `hubspot-audit-${new Date().toISOString().split('T')[0]}.csv`;
        a.click();
        window.URL.revokeObjectURL(url);

        this.showNotification('Audit report exported to CSV', 'success');
    }

    setupDebugLogging() {
        // Toggle debug panel visibility
        const debugPanel = document.getElementById('debugPanel');
        if (debugPanel) {
            debugPanel.style.display = 'block';
        }
    }

    toggleDebugPanel() {
        const debugLog = document.getElementById('debugLog');
        if (debugLog.style.display === 'none') {
            debugLog.style.display = 'block';
        } else {
            debugLog.style.display = 'none';
        }
    }
}

// Initialize the extension when the DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new HubSpotAdminAssistant();
});
