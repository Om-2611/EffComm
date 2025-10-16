import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  Upload, 
  Calendar, 
  Send, 
  FileText, 
  Users, 
  Clock,
  AlertCircle,
  CheckCircle,
  Download,
  Eye,
  X
} from 'lucide-react';
import { collection, getDocs, addDoc, updateDoc, doc, query, where } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '../../services/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { sendDocumentationNotification } from '../../services/whatsappService';

interface DocumentationUpload {
  id: string;
  campId: string;
  campTitle: string;
  officialFormUrl: string;
  submissionDeadline: string;
  uploadedBy: string;
  createdAt: string;
  status: 'active' | 'expired' | 'completed';
  notificationsSent: boolean;
}

interface SelectedCadet {
  id: string;
  name: string;
  rank: string;
  email: string;
  whatsappNumber: string;
  collegeName: string;
  campId: string;
  campTitle: string;
  documentationStatus: 'pending' | 'submitted' | 'verified' | 'rejected';
  formUrl?: string;
  submittedAt?: string;
  verifiedAt?: string;
}

export const DocumentationUpload = () => {
  const { user, userData } = useAuth();
  const [selectedCadets, setSelectedCadets] = useState<SelectedCadet[]>([]);
  const [documentationUploads, setDocumentationUploads] = useState<DocumentationUpload[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sendingNotifications, setSendingNotifications] = useState(false);
  
  // Form states
  const [selectedCampId, setSelectedCampId] = useState('');
  const [officialForm, setOfficialForm] = useState<File | null>(null);
  const [submissionDeadline, setSubmissionDeadline] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    fetchSelectedCadets();
    fetchDocumentationUploads();
  }, []);

  // Fix unknown college names using multiple lookup strategies
  const fixUnknownCollegeNames = async (cadets: SelectedCadet[]): Promise<SelectedCadet[]> => {
    const unknownCadets = cadets.filter(cadet => 
      cadet.collegeName === 'Unknown College' || !cadet.collegeName
    );
    
    if (unknownCadets.length === 0) {
      return cadets; // No fixing needed
    }

    console.log(`🔧 Fixing ${unknownCadets.length} cadets with unknown college names...`);

    // Strategy 1: Get college mappings from Google Sheets using email domains
    try {
      const collegesSnapshot = await getDocs(collection(db, 'colleges'));
      const collegeList: string[] = [];
      
      collegesSnapshot.forEach((doc) => {
        const data = doc.data();
        collegeList.push(data.name);
      });

      // Import Google Sheets service to get cadet data
      const { getCadetContactsByColleges } = await import('../../services/googleSheetsService');
      const allCadetContacts = await getCadetContactsByColleges(collegeList);
      
      // Create email to college mapping from Google Sheets
      const emailToCollegeMap: Record<string, string> = {};
      allCadetContacts.forEach(contact => {
        emailToCollegeMap[contact.email.toLowerCase()] = contact.college;
      });

      console.log(`📊 Found ${Object.keys(emailToCollegeMap).length} email-to-college mappings`);

      // Apply fixes
      const fixedCadets = cadets.map(cadet => {
        if (cadet.collegeName === 'Unknown College' || !cadet.collegeName) {
          const correctCollege = emailToCollegeMap[cadet.email.toLowerCase()];
          if (correctCollege) {
            console.log(`✅ Fixed ${cadet.name}: ${cadet.collegeName} → ${correctCollege}`);
            return { ...cadet, collegeName: correctCollege };
          } else {
            console.log(`❌ Could not fix college for ${cadet.name} (${cadet.email})`);
          }
        }
        return cadet;
      });

      const fixedCount = fixedCadets.filter(cadet => 
        cadet.collegeName !== 'Unknown College' && cadet.collegeName
      ).length;
      
      console.log(`🎯 Successfully fixed ${fixedCount}/${cadets.length} college names`);
      return fixedCadets;

    } catch (error) {
      console.error('Error fixing college names:', error);
      return cadets; // Return original cadets if fixing fails
    }
  };

  const fetchSelectedCadets = async () => {
    try {
      setLoading(true);
      const querySnapshot = await getDocs(collection(db, 'finalizedSelections'));
      const cadets: SelectedCadet[] = [];
      
      querySnapshot.forEach((doc) => {
        const data = doc.data();
        // Add selected cadets
        data.selectedCadets?.forEach((cadet: any) => {
          cadets.push({
            id: `${doc.id}_${cadet.email}`,
            name: cadet.name,
            rank: cadet.rank,
            email: cadet.email,
            whatsappNumber: cadet.whatsappNumber,
            collegeName: cadet.collegeName,
            campId: data.campId,
            campTitle: data.campTitle,
            documentationStatus: cadet.documentationStatus || 'pending'
          });
        });
        
        // Add reserve cadets
        data.reserveCadets?.forEach((cadet: any) => {
          cadets.push({
            id: `${doc.id}_${cadet.email}_reserve`,
            name: cadet.name,
            rank: cadet.rank,
            email: cadet.email,
            whatsappNumber: cadet.whatsappNumber,
            collegeName: cadet.collegeName,
            campId: data.campId,
            campTitle: data.campTitle,
            documentationStatus: cadet.documentationStatus || 'pending'
          });
        });
      });
      
      // Fix unknown college names using the same logic as FinalizedSelections
      const fixedCadets = await fixUnknownCollegeNames(cadets);
      setSelectedCadets(fixedCadets);
    } catch (err) {
      console.error('Error fetching selected cadets:', err);
      setError('Failed to fetch selected cadets');
    } finally {
      setLoading(false);
    }
  };

  const fetchDocumentationUploads = async () => {
    try {
      const querySnapshot = await getDocs(collection(db, 'documentationUploads'));
      const uploads: DocumentationUpload[] = [];
      
      querySnapshot.forEach((doc) => {
        uploads.push({ id: doc.id, ...doc.data() } as DocumentationUpload);
      });
      
      setDocumentationUploads(uploads.sort((a, b) => 
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ));
    } catch (err) {
      console.error('Error fetching documentation uploads:', err);
    }
  };

  const handleFormUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!officialForm || !selectedCampId || !submissionDeadline) {
      setError('Please fill all required fields');
      return;
    }

    setUploading(true);
    setError('');
    
    try {
      // Upload the official form to Firebase Storage
      const formRef = ref(storage, `documentation/official-forms/${Date.now()}_${officialForm.name}`);
      const uploadResult = await uploadBytes(formRef, officialForm);
      const formUrl = await getDownloadURL(uploadResult.ref);
      
      // Get camp title
      const campCadets = selectedCadets.filter(c => c.campId === selectedCampId);
      const campTitle = campCadets[0]?.campTitle || 'Unknown Camp';
      
      // Create documentation upload record
      const documentationData = {
        campId: selectedCampId,
        campTitle: campTitle,
        officialFormUrl: formUrl,
        submissionDeadline: submissionDeadline,
        uploadedBy: user?.uid || '',
        createdAt: new Date().toISOString(),
        status: 'active',
        notificationsSent: false
      };
      
      const docRef = await addDoc(collection(db, 'documentationUploads'), documentationData);
      
      // Send WhatsApp notifications
      setSendingNotifications(true);
      await sendDocumentationNotifications(campCadets, formUrl, submissionDeadline);
      
      // Update the record to mark notifications as sent
      await updateDoc(doc(db, 'documentationUploads', docRef.id), {
        notificationsSent: true
      });
      
      setSuccess(`Documentation form uploaded successfully! Notifications sent to ${campCadets.length} cadets.`);
      
      // Reset form
      setOfficialForm(null);
      setSelectedCampId('');
      setSubmissionDeadline('');
      
      // Refresh data
      fetchDocumentationUploads();
      
    } catch (err) {
      console.error('Error uploading documentation:', err);
      setError('Failed to upload documentation form. Please try again.');
    } finally {
      setUploading(false);
      setSendingNotifications(false);
    }
  };

  const sendDocumentationNotifications = async (
    cadets: SelectedCadet[], 
    formUrl: string, 
    deadline: string
  ) => {
    try {
      // Get unique college names
      const collegeNames = [...new Set(cadets.map(cadet => cadet.collegeName))];
      
      // Prepare the documentation details for the service
      const documentationDetails = {
        campTitle: cadets[0]?.campTitle || 'NCC Camp', // Use first cadet's camp title or default
        officialFormUrl: formUrl,
        submissionDeadline: deadline,
        selectedCadets: cadets.map(cadet => ({
          name: cadet.name,
          rank: cadet.rank,
          email: cadet.email,
          whatsappNumber: cadet.whatsappNumber,
          collegeName: cadet.collegeName
        }))
      };

      // Use the centralized notification service
      const result = await sendDocumentationNotification(documentationDetails, collegeNames);
      
      console.log('Documentation notification results:', result);
      
      if (result.success) {
        const totalSent = result.cadetResults.filter(r => r.success).length + 
                         result.anoResults.filter(r => r.success).length;
        console.log(`Successfully sent ${totalSent} notifications`);
      } else {
        console.error('Failed to send documentation notifications');
      }
      
    } catch (error) {
      console.error('Error sending documentation notifications:', error);
      throw error;
    }
  };



  const getAvailableCamps = () => {
    const camps = selectedCadets.reduce((acc, cadet) => {
      if (!acc.find(c => c.id === cadet.campId)) {
        acc.push({ id: cadet.campId, title: cadet.campTitle });
      }
      return acc;
    }, [] as { id: string; title: string }[]);
    return camps;
  };

  const getCadetsForCamp = (campId: string) => {
    return selectedCadets.filter(c => c.campId === campId);
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active': return 'bg-green-100 text-green-700 border-green-200';
      case 'expired': return 'bg-red-100 text-red-700 border-red-200';
      case 'completed': return 'bg-blue-100 text-blue-700 border-blue-200';
      default: return 'bg-gray-100 text-gray-700 border-gray-200';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'active': return <Clock size={16} />;
      case 'expired': return <AlertCircle size={16} />;
      case 'completed': return <CheckCircle size={16} />;
      default: return <FileText size={16} />;
    }
  };

  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <h1 className="text-3xl font-bold text-gray-900">Documentation Management</h1>
        <p className="text-gray-600 mt-1">Upload official forms and manage cadet documentation</p>
      </motion.div>

      {/* Success/Error Messages */}
      {success && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-lg flex items-center justify-between"
        >
          <span>{success}</span>
          <button onClick={() => setSuccess('')} className="text-green-700 hover:text-green-900">
            <X size={18} />
          </button>
        </motion.div>
      )}

      {error && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg flex items-center justify-between"
        >
          <span>{error}</span>
          <button onClick={() => setError('')} className="text-red-700 hover:text-red-900">
            <X size={18} />
          </button>
        </motion.div>
      )}

      {/* Upload Form */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white rounded-xl shadow-md border border-gray-100 p-6"
      >
        <div className="flex items-center gap-3 mb-6">
          <Upload className="text-blue-600" size={24} />
          <h2 className="text-xl font-bold text-gray-900">Upload Official Documentation</h2>
        </div>

        <form onSubmit={handleFormUpload} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Select Camp *
              </label>
              <select
                value={selectedCampId}
                onChange={(e) => setSelectedCampId(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                required
              >
                <option value="">Choose a camp...</option>
                {getAvailableCamps().map((camp) => (
                  <option key={camp.id} value={camp.id}>
                    {camp.title} ({getCadetsForCamp(camp.id).length} cadets)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Submission Deadline *
              </label>
              <input
                type="datetime-local"
                value={submissionDeadline}
                onChange={(e) => setSubmissionDeadline(e.target.value)}
                min={new Date().toISOString().slice(0, 16)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Official Documentation Form (PDF) *
            </label>
            <div className="border-2 border-dashed border-gray-300 rounded-lg p-6 text-center hover:border-blue-400 transition-colors">
              <input
                type="file"
                accept=".pdf"
                onChange={(e) => setOfficialForm(e.target.files?.[0] || null)}
                className="hidden"
                id="form-upload"
                required
              />
              <label htmlFor="form-upload" className="cursor-pointer">
                <FileText className="mx-auto text-gray-400 mb-2" size={48} />
                <p className="text-gray-600">
                  {officialForm ? officialForm.name : 'Click to upload PDF form'}
                </p>
                <p className="text-gray-500 text-sm mt-1">PDF files only, max 10MB</p>
              </label>
            </div>
          </div>

          {selectedCampId && (
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <h3 className="font-medium text-blue-900 mb-2">
                Cadets who will receive notifications ({getCadetsForCamp(selectedCampId).length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 text-sm">
                {getCadetsForCamp(selectedCampId).slice(0, 9).map((cadet) => (
                  <div key={cadet.id} className="text-blue-700">
                    • {cadet.rank} {cadet.name}
                  </div>
                ))}
                {getCadetsForCamp(selectedCampId).length > 9 && (
                  <div className="text-blue-600">
                    + {getCadetsForCamp(selectedCampId).length - 9} more cadets
                  </div>
                )}
              </div>
            </div>
          )}

          <motion.button
            type="submit"
            disabled={uploading || sendingNotifications}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            className="w-full bg-gradient-to-r from-blue-600 to-blue-700 text-white py-3 rounded-lg font-semibold flex items-center justify-center gap-2 hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {uploading || sendingNotifications ? (
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                className="w-5 h-5 border-2 border-white border-t-transparent rounded-full"
              />
            ) : (
              <Send size={20} />
            )}
            {uploading ? 'Uploading Form...' : sendingNotifications ? 'Sending Notifications...' : 'Upload & Send Notifications'}
          </motion.button>
        </form>
      </motion.div>

      {/* Documentation Uploads History */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3 }}
        className="bg-white rounded-xl shadow-md border border-gray-100"
      >
        <div className="bg-gradient-to-r from-blue-50 to-blue-100 p-6 border-b border-blue-200">
          <div className="flex items-center gap-3">
            <FileText className="text-blue-600" size={24} />
            <h2 className="text-xl font-bold text-gray-900">Documentation History</h2>
          </div>
        </div>

        <div className="p-6">
          {documentationUploads.length === 0 ? (
            <div className="text-center py-8">
              <FileText className="mx-auto text-gray-400 mb-4" size={48} />
              <p className="text-gray-600">No documentation uploaded yet</p>
              <p className="text-gray-500 text-sm mt-1">Upload your first official form above</p>
            </div>
          ) : (
            <div className="space-y-4">
              {documentationUploads.map((upload, index) => (
                <motion.div
                  key={upload.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.1 }}
                  className="border border-gray-200 rounded-lg p-4 hover:border-blue-300 hover:shadow-md transition-all"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex-1">
                      <h3 className="text-lg font-bold text-gray-900">{upload.campTitle}</h3>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-2 text-sm text-gray-600">
                        <div className="flex items-center gap-2">
                          <Calendar size={16} />
                          <span>Deadline: {new Date(upload.submissionDeadline).toLocaleDateString()}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Users size={16} />
                          <span>Uploaded: {new Date(upload.createdAt).toLocaleDateString()}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Send size={16} />
                          <span>{upload.notificationsSent ? 'Notifications Sent' : 'Pending Notifications'}</span>
                        </div>
                      </div>
                    </div>
                    
                    <div className="flex items-center gap-3">
                      <span className={`px-3 py-1 rounded-full text-xs font-semibold border flex items-center gap-1 ${getStatusColor(upload.status)}`}>
                        {getStatusIcon(upload.status)}
                        {upload.status.charAt(0).toUpperCase() + upload.status.slice(1)}
                      </span>
                      
                      <div className="flex gap-2">
                        <motion.button
                          whileHover={{ scale: 1.05 }}
                          whileTap={{ scale: 0.95 }}
                          onClick={() => window.open(upload.officialFormUrl, '_blank')}
                          className="p-2 bg-blue-100 hover:bg-blue-200 text-blue-600 rounded-lg transition-colors"
                          title="View Form"
                        >
                          <Eye size={16} />
                        </motion.button>
                        
                        <motion.button
                          whileHover={{ scale: 1.05 }}
                          whileTap={{ scale: 0.95 }}
                          onClick={() => {
                            const link = document.createElement('a');
                            link.href = upload.officialFormUrl;
                            link.download = `${upload.campTitle}_Official_Form.pdf`;
                            link.click();
                          }}
                          className="p-2 bg-green-100 hover:bg-green-200 text-green-600 rounded-lg transition-colors"
                          title="Download Form"
                        >
                          <Download size={16} />
                        </motion.button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};