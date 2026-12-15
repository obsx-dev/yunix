# Yunix Desktop Architecture Design

## 1. Product Boundaries

### 1.1 Windows-only Features

- **Trade Journal**: Local-first implementation with JSON storage
- **Backtesting**: Offline execution with local data
- **Analytics**: Local data analysis
- **Screenshot Management**: Local storage and organization
- **User Settings**: Local configuration
- **Offline Mode**: Complete operation without internet
- **Data Export/Import**: Manual JSON-based transfers
- **Local Authentication**: Separate from web auth

### 1.2 Web-only Features

- **User Management**: Admin dashboard for web users
- **System Settings**: Global configuration
- **Telegram Integration**: Bot management
- **Plaque Order Tracking**: Web-specific workflows
- **Cloud Sync**: Not implemented in v1.0.0
- **Real-time Collaboration**: Not available locally

### 1.3 Potentially Shared UI and Logic

- **Authentication Components**: Shared between platforms
- **Trade Components**: Reusable UI elements
- **Layout Components**: Shared structure
- **Error Handling**: Common patterns

### 1.4 Features Requiring Redesign

- **Cloud Sync**: Needs local-first implementation
- **Real-time Collaboration**: Not feasible in v1.0.0
- **Telegram Integration**: Limited to web for v1.0.0
- **User Management**: Simplified for local use

## 2. Feature Dependency Matrix

| Feature | Current Implementation | Local Operation | Redesign Required | Dependencies | Unresolved Questions |
|---|---|---|---|---|---|
| Trade Journal | `TradeJournal.tsx` | Yes | No | Local JSON storage | How to handle screenshots locally? |
| Backtesting | `Backtesting.tsx` | Yes | No | Local data files | Performance with large datasets? |
| Analytics | `Analytics.tsx` | Yes | No | Local data processing | Visualization approach? |
| Screenshot Management | `ScreenshotSyncUploader.tsx` | Partial | Yes | Local file system | Storage format and organization |
| User Settings | `UserProfile.tsx` | Yes | No | Local JSON config | Sync with web settings? |
| Offline Mode | Not implemented | Yes | Yes | Local data persistence | How to handle updates? |
| Data Export/Import | Manual process | Yes | No | JSON file handling | Validation and recovery |
| Local Authentication | Separate from web | Yes | Yes | Local token storage | Security considerations |
| User Management | Web-only | No | Yes | Admin components | Simplified local version |
| System Settings | Web-only | No | Yes | Admin components | Local configuration |
| Telegram Integration | Web-only | No | Yes | Webhook components | Limited local functionality |
| Plaque Order Tracking | Web-only | No | Yes | Admin components | Local tracking approach |
| Cloud Sync | Supabase-based | No | Yes | Cloud services | Not implemented in v1.0.0 |
| Real-time Collaboration | Supabase-based | No | Yes | Cloud services | Not implemented in v1.0.0 |

## 3. Windows Architecture

### 3.1 Framework Evaluation

- **Tauri 2**: Chosen for its Rust core and React frontend compatibility
- **Rust Core**: Handles filesystem operations, local storage, and security
- **React Frontend**: Maintains existing component structure

### 3.2 Frontend Structure

- **Maintain existing component hierarchy**
- **Add platform-specific components**
- **Preserve existing hooks and utilities**
- **Add local storage utilities**

### 3.3 Native Filesystem Access

- **Use Tauri's filesystem API**
- **Implement atomic writes**
- **Add backup and recovery mechanisms**
- **Handle file permissions**

### 3.4 Local JSON-based Data Storage

- **Versioned JSON files**
- **Atomic writes**
- **Backup and recovery**
- **Data validation**

### 3.5 Attachment Management

- **Local file storage**
- **Reference system for trade attachments**
- **Screenshot handling**

### 3.6 Security and Windows Permissions

- **Local authentication**
- **File encryption**
- **Permission handling**
- **Secure storage of sensitive data**

## 4. Local Data Model

### 4.1 Proposed Entities

- **Trades**: Local JSON storage
- **Accounts**: Local JSON storage
- **Strategies**: Local JSON storage
- **Screenshots**: Local file storage with references
- **Settings**: Local JSON configuration

### 4.2 Schema Versioning and Migration

- **Semantic versioning**
- **Migration scripts**
- **Data validation**
- **Recovery mechanisms**

## 5. Authentication

### 5.1 Local Desktop Access

- **Separate from web authentication**
- **Local token storage**
- **Password-based access**
- **Session management**

### 5.2 Existing Authentication Features

- **Maintain web authentication**
- **Add local authentication**
- **Separate user roles**
- **Access control**

## 6. Feature Migration Strategy

### 6.1 Recommended Migration Order

1. **Trade Journal**
2. **Backtesting**
3. **Analytics**
4. **Screenshot Management**
5. **User Settings**
6. **Offline Mode**
7. **Data Export/Import**
8. **Local Authentication**

### 6.2 Dependencies and Testing

- **Test each feature independently**
- **Validate data integrity**
- **Ensure proper error handling**
- **Implement rollback mechanisms**

## 7. Risks and Unresolved Questions

### 7.1 Technical Blockers

- **Local screenshot handling**
- **Performance with large datasets**
- **Data validation and recovery**
- **Security considerations**

### 7.2 Verified Facts, Assumptions and Recommendations

- **Verified**: Existing component structure can be reused
- **Assumption**: Local JSON storage will be sufficient for v1.0.0
- **Recommendation**: Implement atomic writes and backups for data integrity

This design preserves the existing web platform while enabling the development of a local-first Windows application. The architecture focuses on maintaining existing functionality while adding local data storage and offline capabilities. The design does not modify source code, configuration, migrations, or Edge Functions, and does not install dependencies or create a Tauri project.