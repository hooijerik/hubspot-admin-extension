# HubSpot Admin Assistant Chrome Extension

A powerful Chrome extension that provides quick access to HubSpot admin actions through a convenient sidebar interface. Perfect for HubSpot administrators who need to perform frequent tasks like SQL queries, property creation, and bulk operations.

## 🚀 Features

### 🔍 SQL Query Interface
- Execute custom queries against your HubSpot data
- View results in a clean, formatted table
- Export query results for further analysis

### 🏷️ Property Management
- Create custom properties with ease
- Support for all property types (dropdown, text, number, date, etc.)
- Quick property creation for your "ice cream flavor" dropdown needs
- Bulk property operations

### ⚡ Quick Actions
- **Export Recent Contacts**: Get the latest 50 contacts in CSV format
- **Bulk Update Properties**: Update multiple records at once
- **Workflow Statistics**: View automation workflow stats
- **Data Cleanup Report**: Identify duplicates and missing data

### 🎯 Smart Page Detection
- Automatically detects what type of HubSpot page you're on
- Context-aware actions based on current page
- Extracts relevant data from the current view

## 📦 Installation

### Method 1: Load as Unpacked Extension (Development)

1. **Download the Extension**
   ```bash
   git clone <repository-url>
   cd hubspot-admin-assistant
   ```

2. **Open Chrome Extensions**
   - Open Chrome and go to `chrome://extensions/`
   - Enable "Developer mode" in the top right

3. **Load the Extension**
   - Click "Load unpacked"
   - Select the extension folder containing `manifest.json`

4. **Access the Extension**
   - Click the extension icon in your toolbar
   - Or right-click on any HubSpot page and select "HubSpot Admin Assistant"

### Method 2: Install from Chrome Web Store (Coming Soon)
- Search for "HubSpot Admin Assistant" in the Chrome Web Store
- Click "Add to Chrome"

## ⚙️ Setup

### 1. Get Your HubSpot API Key
1. Log into your HubSpot account
2. Go to **Settings** → **Account Setup** → **Integrations** → **API Keys**
3. Create a new API key or copy an existing one

### 2. Find Your Portal ID
1. In HubSpot, go to **Settings** → **Account Setup** → **Account Defaults**
2. Your Portal ID is displayed at the top of the page

### 3. Configure the Extension
1. Open the extension sidebar
2. Go to the **Settings** section at the bottom
3. Enter your API Key and Portal ID
4. Click "Save" for each field
5. The connection status should turn green

## 🎯 Usage

### SQL Queries
1. Open the extension sidebar
2. Go to the **SQL Query** tab
3. Enter your query (e.g., `SELECT * FROM contacts LIMIT 10`)
4. Click "Execute Query"
5. View results in the formatted table below

### Creating Properties
1. Go to the **Properties** tab
2. Fill in the property details:
   - **Property Name**: Internal name (e.g., `ice_cream_flavor`)
   - **Display Label**: User-friendly name (e.g., `Ice Cream Flavor`)
   - **Property Type**: Choose from dropdown, text, number, etc.
   - **Object Type**: Select contacts, companies, deals, or tickets
3. For dropdown properties, add options (one per line)
4. Click "Create Property"

### Quick Actions
1. Go to the **Quick Actions** tab
2. Click any action button:
   - **Export Recent Contacts**: Downloads latest contacts
   - **Workflow Statistics**: Shows automation stats
   - **Data Cleanup Report**: Identifies data issues

## 🔧 Advanced Features

### Page-Specific Actions
The extension automatically detects what type of HubSpot page you're on and provides relevant actions:

- **Contact Pages**: Extract contact info, update properties
- **Company Pages**: Company-specific operations
- **Settings Pages**: Quick access to property management
- **List Pages**: Bulk operations on visible records

### Keyboard Shortcuts
- `Ctrl+Shift+H` (Windows) / `Cmd+Shift+H` (Mac): Open sidebar
- Right-click context menu on HubSpot pages

### Data Export
- All query results can be copied to clipboard
- Contact exports are in CSV format
- Reports can be saved as text files

## 🛠️ Development

### Project Structure
```
hubspot-admin-assistant/
├── manifest.json          # Extension configuration
├── sidebar.html           # Main sidebar interface
├── sidebar.js             # Sidebar functionality
├── background.js          # Background service worker
├── content.js             # Content script for page interaction
├── styles.css             # Styling for the interface
├── icons/                 # Extension icons
└── README.md              # This file
```

### Local Development
1. Make changes to the code
2. Go to `chrome://extensions/`
3. Click the refresh icon on your extension
4. Test your changes

### Debugging
- Open Chrome DevTools for the sidebar: Right-click in sidebar → Inspect
- View background script logs: Go to `chrome://extensions/` → Click "service worker" link
- Content script logs appear in the page's DevTools console

## 🔒 Security & Privacy

- **API Keys**: Stored securely in Chrome's sync storage
- **Data**: All data stays on your local machine
- **Permissions**: Only accesses HubSpot domains and API
- **No Tracking**: Extension doesn't collect or send any data

## 🐛 Troubleshooting

### Connection Issues
- **"Missing API Key or Portal ID"**: Make sure you've entered both in Settings
- **"Connection failed"**: Verify your API key is valid and has proper permissions
- **"API Error 401"**: Check that your API key is correct and not expired

### Extension Not Working
- **Sidebar not opening**: Try refreshing the extension in `chrome://extensions/`
- **No response from HubSpot**: Check if you're on a HubSpot page
- **Permission errors**: Ensure the extension has access to HubSpot domains

### Common Issues
- **CORS errors**: The extension handles these automatically via the background script
- **Rate limiting**: HubSpot API has rate limits; the extension includes retry logic
- **Large datasets**: For very large queries, consider using HubSpot's export tools

## 📝 API Reference

The extension uses the following HubSpot APIs:
- **Contacts API**: `/crm/v3/objects/contacts`
- **Properties API**: `/crm/v3/properties/{objectType}`
- **Workflows API**: `/automation/v4/workflows`

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## 📄 License

This project is licensed under the MIT License - see the LICENSE file for details.

## 🆘 Support

- **Issues**: Report bugs on GitHub
- **Feature Requests**: Open an issue with the "enhancement" label
- **Questions**: Check the troubleshooting section above

## 🔄 Updates

The extension will automatically check for updates. To manually update:
1. Go to `chrome://extensions/`
2. Click the refresh icon on the extension
3. Or reinstall from the Chrome Web Store

---

**Happy HubSpot Administering! 🎉**

*Built with ❤️ for HubSpot administrators who want to work smarter, not harder.*
