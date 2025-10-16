import axios from 'axios';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from './firebase';

// Google Drive API configuration
const GOOGLE_DRIVE_API_KEY = import.meta.env.VITE_GOOGLE_DRIVE_API_KEY;
const GOOGLE_DRIVE_ACCESS_TOKEN = import.meta.env.VITE_GOOGLE_DRIVE_ACCESS_TOKEN;

interface GoogleDriveFolder {
  id: string;
  name: string;
  webViewLink: string;
}

interface GoogleDriveFile {
  id: string;
  name: string;
  webViewLink: string;
  downloadUrl: string;
}

export class GoogleDriveService {
  private static baseUrl = 'https://www.googleapis.com/drive/v3';
  private static uploadUrl = 'https://www.googleapis.com/upload/drive/v3';

  // Create a folder in Google Drive
  static async createFolder(folderName: string, parentFolderId?: string): Promise<GoogleDriveFolder | null> {
    try {
      const metadata = {
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentFolderId && { parents: [parentFolderId] })
      };

      const response = await axios.post(
        `${this.baseUrl}/files`,
        metadata,
        {
          headers: {
            'Authorization': `Bearer ${GOOGLE_DRIVE_ACCESS_TOKEN}`,
            'Content-Type': 'application/json'
          }
        }
      );

      return {
        id: response.data.id,
        name: response.data.name,
        webViewLink: `https://drive.google.com/drive/folders/${response.data.id}`
      };
    } catch (error: any) {
      console.error('Error creating Google Drive folder:', error.response?.data || error.message);
      return null;
    }
  }

  // Upload file to Google Drive
  static async uploadFile(
    fileName: string,
    fileBlob: Blob,
    folderId?: string,
    _mimeType?: string
  ): Promise<GoogleDriveFile | null> {
    try {
      // First, create file metadata
      const metadata = {
        name: fileName,
        ...(folderId && { parents: [folderId] })
      };

      // Create form data for multipart upload
      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify(metadata)], {type: 'application/json'}));
      form.append('file', fileBlob);

      const response = await axios.post(
        `${this.uploadUrl}/files?uploadType=multipart&fields=id,name,webViewLink`,
        form,
        {
          headers: {
            'Authorization': `Bearer ${GOOGLE_DRIVE_ACCESS_TOKEN}`
          }
        }
      );

      return {
        id: response.data.id,
        name: response.data.name,
        webViewLink: response.data.webViewLink,
        downloadUrl: `https://drive.google.com/uc?id=${response.data.id}`
      };
    } catch (error: any) {
      console.error('Error uploading file to Google Drive:', error.response?.data || error.message);
      return null;
    }
  }

  // Download file from URL and convert to Blob
  static async downloadFileFromUrl(url: string): Promise<Blob | null> {
    try {
      const response = await axios.get(url, {
        responseType: 'blob'
      });
      return response.data;
    } catch (error: any) {
      console.error('Error downloading file from URL:', error.message);
      return null;
    }
  }

  // Check if folder exists by name
  static async findFolderByName(folderName: string, parentFolderId?: string): Promise<GoogleDriveFolder | null> {
    try {
      let query = `name='${folderName}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
      if (parentFolderId) {
        query += ` and '${parentFolderId}' in parents`;
      }

      const response = await axios.get(
        `${this.baseUrl}/files?q=${encodeURIComponent(query)}&fields=files(id,name)`,
        {
          headers: {
            'Authorization': `Bearer ${GOOGLE_DRIVE_ACCESS_TOKEN}`
          }
        }
      );

      if (response.data.files && response.data.files.length > 0) {
        const folder = response.data.files[0];
        return {
          id: folder.id,
          name: folder.name,
          webViewLink: `https://drive.google.com/drive/folders/${folder.id}`
        };
      }

      return null;
    } catch (error: any) {
      console.error('Error finding folder:', error.response?.data || error.message);
      return null;
    }
  }

  // Get or create folder (creates if doesn't exist)
  static async getOrCreateFolder(folderName: string, parentFolderId?: string): Promise<GoogleDriveFolder | null> {
    try {
      // First, try to find existing folder
      const existingFolder = await this.findFolderByName(folderName, parentFolderId);
      if (existingFolder) {
        console.log(`Found existing folder: ${folderName}`);
        return existingFolder;
      }

      // If not found, create new folder
      console.log(`Creating new folder: ${folderName}`);
      return await this.createFolder(folderName, parentFolderId);
    } catch (error) {
      console.error('Error in getOrCreateFolder:', error);
      return null;
    }
  }

  // Validate Google Drive configuration
  static validateConfig(): { isValid: boolean; missingVars: string[] } {
    const missingVars = [];
    
    if (!GOOGLE_DRIVE_API_KEY) missingVars.push('VITE_GOOGLE_DRIVE_API_KEY');
    if (!GOOGLE_DRIVE_ACCESS_TOKEN) missingVars.push('VITE_GOOGLE_DRIVE_ACCESS_TOKEN');
    
    return {
      isValid: missingVars.length === 0,
      missingVars
    };
  }
}

// Firebase Storage service for creating organized storage
export class FirebaseStorageService {
  // Create folder structure in Firebase Storage and upload file
  static async uploadToOrganizedStorage(
    file: Blob,
    fileName: string,
    campName: string,
    cadetName: string,
    fileType: 'filled_form' | 'original_form'
  ): Promise<string | null> {
    try {
      // Create organized path: camp-documents/{campName}/{fileType}/{cadetName}_{fileName}
      const sanitizedCampName = campName.replace(/[^a-zA-Z0-9_-]/g, '_');
      const sanitizedCadetName = cadetName.replace(/[^a-zA-Z0-9_-]/g, '_');
      const sanitizedFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      
      const storagePath = `camp-documents/${sanitizedCampName}/${fileType}/${sanitizedCadetName}_${sanitizedFileName}`;
      
      console.log(`Uploading to Firebase Storage: ${storagePath}`);
      
      const storageRef = ref(storage, storagePath);
      const snapshot = await uploadBytes(storageRef, file);
      const downloadURL = await getDownloadURL(snapshot.ref);
      
      console.log(`✅ File uploaded to Firebase Storage: ${downloadURL}`);
      return downloadURL;
      
    } catch (error: any) {
      console.error('Error uploading to Firebase Storage:', error);
      return null;
    }
  }

  // Upload multiple files with organized structure
  static async uploadMultipleFiles(
    files: { blob: Blob; name: string; type: 'filled_form' | 'original_form' }[],
    campName: string,
    cadetName: string
  ): Promise<{ fileName: string; url: string; type: string }[]> {
    const results = [];
    
    for (const file of files) {
      const url = await this.uploadToOrganizedStorage(
        file.blob,
        file.name,
        campName,
        cadetName,
        file.type
      );
      
      if (url) {
        results.push({
          fileName: file.name,
          url: url,
          type: file.type
        });
      }
    }
    
    return results;
  }
}

// Combined service for handling verification with both Google Drive and Firebase Storage
export class DocumentationArchiveService {
  static async archiveVerifiedDocumentation(
    submission: {
      campTitle: string;
      cadetName: string;
      formUrls: string[];
    },
    originalFormUrls: string[] = []
  ): Promise<{
    googleDriveFolder?: GoogleDriveFolder;
    firebaseFiles: { fileName: string; url: string; type: string }[];
    success: boolean;
    error?: string;
  }> {
    const result = {
      googleDriveFolder: undefined as GoogleDriveFolder | undefined,
      firebaseFiles: [] as { fileName: string; url: string; type: string }[],
      success: false,
      error: undefined as string | undefined
    };

    try {
      const folderName = `${submission.campTitle} Documents`;
      console.log(`📁 Creating archive folder: ${folderName}`);

      // Step 1: Create Google Drive folder (if configured)
      const driveConfig = GoogleDriveService.validateConfig();
      let googleDriveFolder: GoogleDriveFolder | undefined;
      
      if (driveConfig.isValid) {
        const folderResult = await GoogleDriveService.getOrCreateFolder(folderName);
        googleDriveFolder = folderResult || undefined;
        if (googleDriveFolder) {
          console.log(`✅ Google Drive folder created/found: ${googleDriveFolder.webViewLink}`);
        } else {
          console.warn('⚠️ Failed to create Google Drive folder, continuing with Firebase only');
        }
      } else {
        console.warn('⚠️ Google Drive not configured, using Firebase Storage only');
      }

      // Step 2: Download and upload cadet's filled forms
      const filesToUpload = [];
      
      // Process cadet's submitted forms
      for (let i = 0; i < submission.formUrls.length; i++) {
        const url = submission.formUrls[i];
        console.log(`📥 Downloading cadet form ${i + 1}: ${url}`);
        
        const blob = await GoogleDriveService.downloadFileFromUrl(url);
        if (blob) {
          filesToUpload.push({
            blob,
            name: `${submission.cadetName}_filled_form_${i + 1}.pdf`,
            type: 'filled_form' as const
          });
        }
      }

      // Process original forms from clerk/CO
      for (let i = 0; i < originalFormUrls.length; i++) {
        const url = originalFormUrls[i];
        console.log(`📥 Downloading original form ${i + 1}: ${url}`);
        
        const blob = await GoogleDriveService.downloadFileFromUrl(url);
        if (blob) {
          filesToUpload.push({
            blob,
            name: `original_form_${i + 1}.pdf`,
            type: 'original_form' as const
          });
        }
      }

      // Step 3: Upload to Firebase Storage with organized structure
      console.log(`📤 Uploading ${filesToUpload.length} files to Firebase Storage`);
      result.firebaseFiles = await FirebaseStorageService.uploadMultipleFiles(
        filesToUpload,
        submission.campTitle,
        submission.cadetName
      );

      // Step 4: Upload to Google Drive if available
      if (googleDriveFolder) {
        for (const file of filesToUpload) {
          const driveFile = await GoogleDriveService.uploadFile(
            file.name,
            file.blob,
            googleDriveFolder.id
          );
          
          if (driveFile) {
            console.log(`✅ Uploaded to Google Drive: ${driveFile.name}`);
          }
        }
      }

      result.success = true;
      result.googleDriveFolder = googleDriveFolder;
      
      console.log(`🎉 Successfully archived documentation for ${submission.cadetName}`);
      console.log(`📊 Files processed: ${result.firebaseFiles.length}`);
      
      return result;
      
    } catch (error: any) {
      console.error('❌ Error archiving documentation:', error);
      result.error = error.message;
      return result;
    }
  }
}