import axios from 'axios';

// Twilio configuration - you'll need to add these to your environment variables
const TWILIO_ACCOUNT_SID = import.meta.env.VITE_TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = import.meta.env.VITE_TWILIO_AUTH_TOKEN;
const TWILIO_WHATSAPP_NUMBER = import.meta.env.VITE_TWILIO_WHATSAPP_NUMBER;

// Interface for ANO data from spreadsheet
interface AnoData {
  name: string;
  rank: string;
  whatsappNumber: string;
  email: string;
  college: string;
}

import { getAnoContactsByColleges, getCadetContactsByColleges } from './googleSheetsService';

// Function to get ANO data from Google Sheets by college names
export const getAnoDataFromSpreadsheet = async (collegeNames: string[]): Promise<AnoData[]> => {
  try {
    if (collegeNames.length === 0) return [];

    // Fetch ANO contacts from Google Sheets by college names
    const sheetsContacts = await getAnoContactsByColleges(collegeNames);
    
    // Convert to the expected format
    const matchedAnos: AnoData[] = sheetsContacts.map((contact: any) => ({
      name: contact.name,
      rank: contact.rank,
      whatsappNumber: contact.whatsappNumber,
      email: contact.email,
      college: contact.college
    }));
    
    console.log(`Retrieved ${matchedAnos.length} ANO contacts from Google Sheets`);
    return matchedAnos;
    
  } catch (error) {
    console.error('Error fetching ANO data from Google Sheets:', error);
    return [];
  }
};

// Function to get Cadet data from Google Sheets by college names
export const getCadetDataFromSpreadsheet = async (collegeNames: string[]): Promise<AnoData[]> => {
  try {
    if (collegeNames.length === 0) return [];

    // Fetch Cadet contacts from Google Sheets by college names
    const sheetsContacts = await getCadetContactsByColleges(collegeNames);
    
    // Convert to the expected format
    const matchedCadets: AnoData[] = sheetsContacts.map((contact: any) => ({
      name: contact.name,
      rank: contact.rank,
      whatsappNumber: contact.whatsappNumber,
      email: contact.email,
      college: contact.college
    }));
    
    console.log(`Retrieved ${matchedCadets.length} Cadet contacts from Google Sheets`);
    return matchedCadets;
    
  } catch (error) {
    console.error('Error fetching Cadet data from Google Sheets:', error);
    return [];
  }
};

// Function to format WhatsApp message for ANOs
export const formatCampNotificationMessage = (
  anoData: AnoData,
  campDetails: {
    title: string;
    description?: string;
    reportingDate: string;
    reportingTime: string;
    venue: string;
    createdBy: string;
  }
): string => {
  const message = `🪖 *NCC CAMP NOTIFICATION* 🪖

Dear ${anoData.rank} ${anoData.name},

You have received a new camp notification. 
Kindly login into your account and nominate the cadets:

📅 *Camp:* ${campDetails.title}
${campDetails.description ? `📝 *Description:* ${campDetails.description}\n` : ''}📍 *Venue:* ${campDetails.venue}

🗓️ *Reporting Date:* ${new Date(campDetails.reportingDate).toLocaleDateString('en-IN', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  })}

⏰ *Reporting Time:* ${campDetails.reportingTime}

👤 *Sent by:* ${campDetails.createdBy}

━━━━━━━━━━━━━━━━━━━━━━━━━━

Please check your NCC ERP portal for complete details and vacancy information.

🔗 Portal: ${window.location.origin}

Best Regards,
*NCC ERP System*`;
  
  return message;
};

// Function to send WhatsApp message using Twilio
export const sendWhatsAppMessage = async (
  toNumber: string, 
  message: string
): Promise<{ success: boolean; messageId?: string; error?: string }> => {
  try {
    if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_WHATSAPP_NUMBER) {
      throw new Error('Twilio configuration is missing. Please check your environment variables.');
    }

    // Enhanced phone number validation and formatting
    let formattedNumber = toNumber.replace(/[\s\-\(\)\+]/g, ''); // Remove all formatting
    
    // Validate if it's a valid phone number (should be digits only)
    if (!/^\d+$/.test(formattedNumber)) {
      throw new Error(`Invalid phone number format: ${toNumber}`);
    }

    // Handle Indian numbers specifically
    if (formattedNumber.length === 10) {
      // Indian mobile number without country code
      formattedNumber = '+91' + formattedNumber;
    } else if (formattedNumber.length === 12 && formattedNumber.startsWith('91')) {
      // Indian number with country code but no +
      formattedNumber = '+' + formattedNumber;
    } else if (formattedNumber.length === 13 && formattedNumber.startsWith('+91')) {
      // Already properly formatted
      formattedNumber = formattedNumber;
    } else {
      // For other country codes or formats, add + if missing
      if (!formattedNumber.startsWith('+')) {
        formattedNumber = '+' + formattedNumber;
      }
    }
    
    // Validate final format
    if (!formattedNumber.startsWith('+') || formattedNumber.length < 10) {
      throw new Error(`Invalid formatted number: ${formattedNumber}`);
    }

    // Check if using Twilio Sandbox
    const isUsingSandbox = TWILIO_WHATSAPP_NUMBER === '+14155238886';
    
    // Clean and optimize message for WhatsApp while preserving formatting
    const cleanMessage = message
      .replace(/\t/g, '    ') // Convert tabs to 4 spaces
      .replace(/[ ]{3,}/g, '  ') // Replace 3+ consecutive spaces with 2 spaces (preserve some indentation)
      .replace(/\n{3,}/g, '\n\n') // Replace 3+ consecutive newlines with 2 newlines
      .trim()
      .substring(0, 1600); // Limit message length to prevent delivery issues
    
    // Add debug logging
    console.log('🔍 WHATSAPP MESSAGE DEBUG:');
    console.log('Original number:', toNumber);
    console.log('Formatted number:', formattedNumber);
    console.log('From:', `whatsapp:${TWILIO_WHATSAPP_NUMBER}`);
    console.log('To:', `whatsapp:${formattedNumber}`);
    console.log('Using Sandbox:', isUsingSandbox);
    console.log('Message length:', cleanMessage.length);
    console.log('Message preview:', cleanMessage.substring(0, 100) + '...');
    
    if (isUsingSandbox) {
      console.warn('⚠️  USING TWILIO SANDBOX - Recipients must first send "join <sandbox_word>" to +14155238886');
    }
    
    const response = await axios.post(
      `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`,
      new URLSearchParams({
        From: `whatsapp:${TWILIO_WHATSAPP_NUMBER}`,
        To: `whatsapp:${formattedNumber}`,
        Body: cleanMessage
      }),
      {
        auth: {
          username: TWILIO_ACCOUNT_SID,
          password: TWILIO_AUTH_TOKEN
        },
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        timeout: 10000 // 10 second timeout
      }
    );

    console.log('✅ Twilio Response:', {
      sid: response.data.sid,
      status: response.data.status,
      errorCode: response.data.error_code,
      errorMessage: response.data.error_message,
      dateCreated: response.data.date_created,
      uri: response.data.uri
    });

    // Check for specific Twilio status codes
    if (response.data.error_code) {
      console.error('❌ Twilio Error Code:', response.data.error_code, response.data.error_message);
      return {
        success: false,
        error: `Twilio Error ${response.data.error_code}: ${response.data.error_message}`
      };
    }

    return {
      success: true,
      messageId: response.data.sid
    };
  } catch (error: any) {
    console.error('❌ Error sending WhatsApp message:', error.response?.data || error);
    return {
      success: false,
      error: error.response?.data?.message || error.message || 'Failed to send WhatsApp message'
    };
  }
};

// Function to format WhatsApp message for Cadets
export const formatCadetCampNotificationMessage = (
  cadetData: AnoData,
  campDetails: {
    title: string;
    reportingDate: string;
    reportingTime: string;
  }
): string => {
  const message = `🪖 *NCC CAMP NOTIFICATION* 🪖

Dear ${cadetData.rank} ${cadetData.name},

Your college has been allotted vacancy for:
*${campDetails.title}*

📅 *Reporting Details:*
    Date: ${new Date(campDetails.reportingDate).toLocaleDateString('en-IN', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  })}
    
    Time: ${campDetails.reportingTime}

━━━━━━━━━━━━━━━━━━━━━━━━━━

⚠️ *IMPORTANT:* 
Kindly contact your college ANO for further details and instructions.

Best Regards,
*NCC ERP System*`;
  
  return message;
};

// Main function to send notifications to ANOs
export const sendCampNotificationToAnos = async (
  campDetails: {
    title: string;
    description?: string;
    reportingDate: string;
    reportingTime: string;
    venue: string;
    createdBy: string;
  },
  collegeNames: string[]
): Promise<{
  success: boolean;
  sentCount: number;
  failedCount: number;
  results: Array<{ email: string; success: boolean; error?: string; messageId?: string }>;
}> => {
  try {
    // Get ANO data from spreadsheet by college names
    const anoDataList = await getAnoDataFromSpreadsheet(collegeNames);
    
    if (anoDataList.length === 0) {
      return {
        success: false,
        sentCount: 0,
        failedCount: 0,
        results: []
      };
    }

    // Send messages to each ANO
    const results = await Promise.all(
      anoDataList.map(async (anoData) => {
        const message = formatCampNotificationMessage(anoData, campDetails);
        const result = await sendWhatsAppMessage(anoData.whatsappNumber, message);
        
        return {
          email: anoData.email,
          success: result.success,
          error: result.error,
          messageId: result.messageId
        };
      })
    );

    const sentCount = results.filter(r => r.success).length;
    const failedCount = results.filter(r => !r.success).length;

    return {
      success: sentCount > 0,
      sentCount,
      failedCount,
      results
    };
  } catch (error) {
    console.error('Error in sendCampNotificationToAnos:', error);
    return {
      success: false,
      sentCount: 0,
      failedCount: 0,
      results: []
    };
  }
};

// Function to send notifications to Cadets
export const sendCampNotificationToCadets = async (
  campDetails: {
    title: string;
    reportingDate: string;
    reportingTime: string;
  },
  collegeNames: string[]
): Promise<{
  success: boolean;
  sentCount: number;
  failedCount: number;
  results: Array<{ email: string; success: boolean; error?: string; messageId?: string }>;
}> => {
  try {
    // Get Cadet data from spreadsheet by college names
    const cadetDataList = await getCadetDataFromSpreadsheet(collegeNames);
    
    if (cadetDataList.length === 0) {
      return {
        success: false,
        sentCount: 0,
        failedCount: 0,
        results: []
      };
    }

    // Send messages to each Cadet
    const results = await Promise.all(
      cadetDataList.map(async (cadetData) => {
        const message = formatCadetCampNotificationMessage(cadetData, campDetails);
        const result = await sendWhatsAppMessage(cadetData.whatsappNumber, message);
        
        return {
          email: cadetData.email,
          success: result.success,
          error: result.error,
          messageId: result.messageId
        };
      })
    );

    const sentCount = results.filter(r => r.success).length;
    const failedCount = results.filter(r => !r.success).length;

    return {
      success: sentCount > 0,
      sentCount,
      failedCount,
      results
    };
  } catch (error) {
    console.error('Error in sendCampNotificationToCadets:', error);
    return {
      success: false,
      sentCount: 0,
      failedCount: 0,
      results: []
    };
  }
};

// Function to format WhatsApp message for cadet documentation
export const formatCadetDocumentationMessage = (
  cadetData: AnoData,
  documentationDetails: {
    campTitle: string;
    officialFormUrl: string;
    submissionDeadline: string;
  }
): string => {
  const deadlineDate = new Date(documentationDetails.submissionDeadline);
  const message = `🪖 *NCC DOCUMENTATION REQUIRED* 🪖

Dear ${cadetData.rank} ${cadetData.name},

🎉 *Congratulations!* 
You have been selected for:
*${documentationDetails.campTitle}*

📋 *REQUIRED ACTIONS:*
    1️⃣ Contact your college ANO immediately
    2️⃣ Collect the official documentation form  
    3️⃣ Fill it completely and accurately
    4️⃣ Submit to ANO before deadline

⏰ *DEADLINE:* 
${deadlineDate.toLocaleDateString('en-IN')} at ${deadlineDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}

━━━━━━━━━━━━━━━━━━━━━━━━━━

⚠️ *IMPORTANT:* 
Late submissions will result in camp disqualification.

Contact your ANO for the official form.

Best Regards,
*NCC ERP System*`;
  
  return message;
};

// Function to format WhatsApp message for ANO documentation notification
export const formatAnoDocumentationMessage = (
  anoData: AnoData,
  documentationDetails: {
    campTitle: string;
    officialFormUrl: string;
    submissionDeadline: string;
    selectedCadetsCount: number;
  }
): string => {
  const deadlineDate = new Date(documentationDetails.submissionDeadline);
  const message = `🪖 *NCC DOCUMENTATION COLLECTION* 🪖

Dear ${anoData.rank} ${anoData.name},

Official forms uploaded for:
*${documentationDetails.campTitle}*

📋 *YOUR TASKS:*
    1️⃣ Download form from NCC ERP portal
    2️⃣ Distribute to *${documentationDetails.selectedCadetsCount}* selected cadets from ${anoData.college}
    3️⃣ Collect filled forms from cadets
    4️⃣ Upload collected forms back to system

⏰ *DEADLINE:* 
${deadlineDate.toLocaleDateString('en-IN')} at ${deadlineDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}

━━━━━━━━━━━━━━━━━━━━━━━━━━

📥 *Download Form:* 
${documentationDetails.officialFormUrl}

Login to NCC ERP portal to manage documentation.

Best Regards,
*NCC ERP System*`;
  
  return message;
};

// Function to send documentation notifications
export const sendDocumentationNotification = async (
  documentationDetails: {
    campTitle: string;
    officialFormUrl: string;
    submissionDeadline: string;
    selectedCadets: Array<{
      name: string;
      rank: string;
      email: string;
      whatsappNumber?: string;
      collegeName: string;
    }>;
  },
  collegeNames: string[]
): Promise<{
  success: boolean;
  cadetResults: Array<{ name: string; email: string; success: boolean; error?: string }>;
  anoResults: Array<{ name: string; email: string; success: boolean; error?: string }>;
}> => {
  try {
    const cadetResults: Array<{ name: string; email: string; success: boolean; error?: string }> = [];
    const anoResults: Array<{ name: string; email: string; success: boolean; error?: string }> = [];

    // Send notifications to cadets
    for (const cadet of documentationDetails.selectedCadets) {
      if (cadet.whatsappNumber) {
        const message = formatCadetDocumentationMessage(
          {
            name: cadet.name,
            rank: cadet.rank,
            email: cadet.email,
            whatsappNumber: cadet.whatsappNumber,
            college: cadet.collegeName
          },
          {
            campTitle: documentationDetails.campTitle,
            officialFormUrl: documentationDetails.officialFormUrl,
            submissionDeadline: documentationDetails.submissionDeadline
          }
        );

        const result = await sendWhatsAppMessage(cadet.whatsappNumber, message);
        cadetResults.push({
          name: cadet.name,
          email: cadet.email,
          success: result.success,
          error: result.error
        });
      } else {
        cadetResults.push({
          name: cadet.name,
          email: cadet.email,
          success: false,
          error: 'No WhatsApp number available'
        });
      }
    }

    // Send notifications to ANOs
    const anoDataList = await getAnoDataFromSpreadsheet(collegeNames);
    
    for (const anoData of anoDataList) {
      const selectedCadetsForCollege = documentationDetails.selectedCadets.filter(
        cadet => cadet.collegeName === anoData.college
      );

      if (selectedCadetsForCollege.length > 0) {
        const message = formatAnoDocumentationMessage(
          anoData,
          {
            campTitle: documentationDetails.campTitle,
            officialFormUrl: documentationDetails.officialFormUrl,
            submissionDeadline: documentationDetails.submissionDeadline,
            selectedCadetsCount: selectedCadetsForCollege.length
          }
        );

        const result = await sendWhatsAppMessage(anoData.whatsappNumber, message);
        anoResults.push({
          name: anoData.name,
          email: anoData.email,
          success: result.success,
          error: result.error
        });
      }
    }

    const totalSuccess = cadetResults.filter(r => r.success).length + anoResults.filter(r => r.success).length;

    return {
      success: totalSuccess > 0,
      cadetResults,
      anoResults
    };

  } catch (error) {
    console.error('Error in sendDocumentationNotification:', error);
    return {
      success: false,
      cadetResults: [],
      anoResults: []
    };
  }
};

// Function to test WhatsApp message delivery
export const testWhatsAppDelivery = async (
  testNumber: string
): Promise<{ success: boolean; message: string; details?: any }> => {
  try {
    const configValidation = validateTwilioConfig();
    if (!configValidation.isValid) {
      return {
        success: false,
        message: `Missing configuration: ${configValidation.missingVars.join(', ')}`
      };
    }

    const testMessage = `🧪 *NCC ERP WhatsApp Test Message*

Hello! This is a test message from NCC ERP system.

If you receive this message, WhatsApp integration is working correctly.

━━━━━━━━━━━━━━━━━━━━━━━━━━

🕐 *Time:* ${new Date().toLocaleString('en-IN')}

Best regards,
*NCC ERP System*`;

    const result = await sendWhatsAppMessage(testNumber, testMessage);
    
    if (result.success) {
      return {
        success: true,
        message: 'Test message sent successfully!',
        details: { messageId: result.messageId }
      };
    } else {
      return {
        success: false,
        message: `Test message failed: ${result.error}`,
        details: result
      };
    }
  } catch (error: any) {
    return {
      success: false,
      message: `Test failed with error: ${error.message}`,
      details: error
    };
  }
};

// Function to validate Twilio configuration
export const validateTwilioConfig = (): { isValid: boolean; missingVars: string[]; warnings: string[] } => {
  const missingVars = [];
  const warnings = [];
  
  if (!TWILIO_ACCOUNT_SID) missingVars.push('VITE_TWILIO_ACCOUNT_SID');
  if (!TWILIO_AUTH_TOKEN) missingVars.push('VITE_TWILIO_AUTH_TOKEN'); 
  if (!TWILIO_WHATSAPP_NUMBER) missingVars.push('VITE_TWILIO_WHATSAPP_NUMBER');
  
  // Check if using sandbox
  if (TWILIO_WHATSAPP_NUMBER === '+14155238886') {
    warnings.push('Using Twilio Sandbox - Recipients must join sandbox first');
  }
  
  // Check account SID format
  if (TWILIO_ACCOUNT_SID && !TWILIO_ACCOUNT_SID.startsWith('AC')) {
    warnings.push('Account SID should start with "AC"');
  }
  
  return {
    isValid: missingVars.length === 0,
    missingVars,
    warnings
  };
};

// Function to get WhatsApp delivery troubleshooting info
export const getWhatsAppTroubleshootingInfo = () => {
  const config = validateTwilioConfig();
  const isUsingSandbox = TWILIO_WHATSAPP_NUMBER === '+14155238886';
  
  return {
    configuration: config,
    isUsingSandbox,
    sandboxInstructions: isUsingSandbox ? [
      '1. Recipients must send "join <sandbox_keyword>" to +14155238886',
      '2. Find your sandbox keyword in Twilio Console > WhatsApp Sandbox',
      '3. Each recipient must join the sandbox before receiving messages',
      '4. For production, get WhatsApp Business API approval'
    ] : [],
    commonIssues: [
      'Phone numbers must be in international format (+91XXXXXXXXXX)',
      'Recipients may need to save your Twilio number as a contact',
      'Check Twilio Console for message delivery status',
      'Ensure messages don\'t exceed character limits',
      'Verify account has sufficient balance for messaging'
    ],
    testSteps: [
      'Use testWhatsAppDelivery() function with your own number',
      'Check Twilio Console > Monitor > Logs for detailed status',
      'Verify recipient\'s WhatsApp is active and accepts messages',
      'Check if messages are in recipient\'s spam/filtered folder'
    ]
  };
};