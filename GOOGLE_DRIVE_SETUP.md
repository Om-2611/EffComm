# Google Drive Integration Setup Guide

This guide explains how to set up Google Drive integration for automatic document archiving when documentation is verified in the NCC ERP system.

## Overview

When a clerk verifies cadet documentation, the system will:

1. **Create a folder** in Google Drive named `[Camp Name] Documents`
2. **Upload cadet's filled forms** to the folder
3. **Upload original forms** (uploaded by clerk/CO) to the folder
4. **Store copies** in Firebase Storage with organized folder structure
5. **Provide links** to both Google Drive folder and Firebase Storage files

## Setup Instructions

### Step 1: Create Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Note down your project ID

### Step 2: Enable APIs

1. Go to **APIs & Services > Library**
2. Search and enable:
   - **Google Drive API**
   - **Google Sheets API** (if using Google Sheets for contacts)

### Step 3: Create API Key

1. Go to **APIs & Services > Credentials**
2. Click **Create Credentials > API Key**
3. Copy the API key
4. (Optional) Restrict the key to only Google Drive API and Google Sheets API

### Step 4: Create OAuth 2.0 Credentials

1. Go to **APIs & Services > Credentials**
2. Click **Create Credentials > OAuth 2.0 Client IDs**
3. Configure consent screen if prompted
4. Choose **Web application** as application type
5. Add authorized redirect URIs (your domain)
6. Copy the Client ID and Client Secret

### Step 5: Get Access Token

You need to generate an access token with `https://www.googleapis.com/auth/drive.file` scope.

#### Option A: Using Google OAuth 2.0 Playground

1. Go to [Google OAuth 2.0 Playground](https://developers.google.com/oauthplayground/)
2. Click the settings gear icon (top right)
3. Check "Use your own OAuth credentials"
4. Enter your Client ID and Client Secret
5. In the left panel, find "Drive API v3" and select:
   - `https://www.googleapis.com/auth/drive.file`
6. Click "Authorize APIs"
7. Complete the OAuth flow
8. Click "Exchange authorization code for tokens"
9. Copy the **Access Token**

#### Option B: Using your application

Implement OAuth 2.0 flow in your application to get the access token.

### Step 6: Configure Environment Variables

Create a `.env` file in your project root with the following variables:

```bash
# Google Drive Configuration
VITE_GOOGLE_DRIVE_API_KEY=your_api_key_from_step_3
VITE_GOOGLE_DRIVE_ACCESS_TOKEN=your_access_token_from_step_5

# Google Sheets Configuration (optional)
VITE_GOOGLE_SHEETS_API_KEY=your_api_key_from_step_3
VITE_GOOGLE_SHEETS_ID=your_spreadsheet_id
VITE_GOOGLE_SHEETS_RANGE=Sheet1!A:E
```

## Folder Structure

### Google Drive

When documentation is verified, the system creates this structure:

```
📁 [Camp Name] Documents/
├── 📄 [CadetName]_filled_form_1.pdf
├── 📄 [CadetName]_filled_form_2.pdf
├── 📄 original_form_1.pdf
└── 📄 original_form_2.pdf
```

### Firebase Storage

Parallel structure in Firebase Storage:

```
📁 camp-documents/
└── 📁 [Camp_Name]/
    ├── 📁 filled_form/
    │   ├── 📄 [CadetName]_filled_form_1.pdf
    │   └── 📄 [CadetName]_filled_form_2.pdf
    └── 📁 original_form/
        ├── 📄 original_form_1.pdf
        └── 📄 original_form_2.pdf
```

## Verification Process

### What Happens During Verification

1. **Clerk clicks "Verify"** on a documentation submission
2. **System shows "Archiving..."** indicator
3. **Fetches original forms** from the camp's documentation uploads
4. **Creates Google Drive folder** (if configured and authorized)
5. **Downloads all documents** (cadet forms + original forms)
6. **Uploads to Google Drive** and Firebase Storage simultaneously
7. **Updates submission record** with archive links and status
8. **Shows success message** with links to archived documents

### Error Handling

- If Google Drive is not configured, only Firebase Storage is used
- If Google Drive upload fails, Firebase Storage still works
- Verification completes even if archiving fails (with warning)
- All errors are logged for troubleshooting

## Troubleshooting

### Common Issues

1. **"Authorization failed"**
   - Check if access token is valid and not expired
   - Ensure token has `drive.file` scope
   - Verify OAuth credentials are correct

2. **"API key invalid"**
   - Check if API key is correct
   - Ensure Google Drive API is enabled for your project
   - Verify API key restrictions (if any)

3. **"Folder creation failed"**
   - Check Google Drive storage quota
   - Verify permissions on the Drive account
   - Check if folder with same name already exists

4. **"File upload failed"**
   - Check file size limits (Google Drive has 5TB per file limit)
   - Verify internet connection
   - Check if source URLs are accessible

### Debug Information

The system logs detailed information during the archiving process:

```
🔄 Starting verification process for [Cadet Name]...
📁 Archiving documentation for [Cadet Name]...
📁 Creating archive folder: [Camp Name] Documents
✅ Google Drive folder created/found: [Drive URL]
📥 Downloading cadet form 1: [URL]
📤 Uploading 4 files to Firebase Storage
✅ Uploaded to Google Drive: [File Name]
🎉 Successfully archived documentation for [Cadet Name]
📊 Files processed: 4
```

### Access Token Renewal

Google Drive access tokens expire. For production use:

1. **Implement refresh token flow** to automatically renew tokens
2. **Use service account** for server-to-server authentication (recommended)
3. **Monitor token expiration** and handle renewal gracefully

## Security Considerations

1. **Keep credentials secure** - never commit API keys or tokens to version control
2. **Use environment variables** for all sensitive configuration
3. **Restrict API keys** to only necessary APIs and domains
4. **Implement proper error handling** to avoid exposing credentials in logs
5. **Consider service accounts** for production deployment
6. **Regular audit** of Google Cloud Console for unusual activity

## Service Account Setup (Recommended for Production)

For production environments, use a service account instead of personal OAuth tokens:

1. **Create Service Account** in Google Cloud Console
2. **Generate JSON key** for the service account
3. **Share Google Drive folder** with service account email
4. **Use service account authentication** instead of personal tokens

This eliminates the need for manual token renewal and provides better security.