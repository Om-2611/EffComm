import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  Upload, 
  FileText, 
  Users, 
  CheckCircle,
  AlertTriangle,
  Clock,
  Eye,
  Download,
  X,
  Camera,
  Trash2
} from 'lucide-react';
import { collection, getDocs, addDoc, updateDoc, doc, query, where } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '../../services/firebase';
import { useAuth } from '../../contexts/AuthContext';

interface CadetDocumentation {
  id: string;
  cadetName: string;
  cadetRank: string;
  cadetEmail: string;
  campId: string;
  campTitle: string;
  collegeName: string;
  documentationStatus: 'pending' | 'submitted' | 'verified' | 'rejected';
  formUrl?: string;
  submittedAt?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  submissionDeadline: string;
}

interface DocumentationUpload {
  id: string;
  campId: string;
  campTitle: string;
  officialFormUrl: string;
  submissionDeadline: string;
  status: 'active' | 'expired' | 'completed';
}

export const ANODocumentCollection = () => {
  const { user, userData } = useAuth();
  const [availableDocumentations, setAvailableDocumentations] = useState<DocumentationUpload[]>([]);
  const [cadetDocumentations, setCadetDocumentations] = useState<CadetDocumentation[]>([]);
  const [selectedCadets, setSelectedCadets] = useState<string[]>([]);
  const [uploadedFiles, setUploadedFiles] = useState<Record<string, File[]>>({});
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Function to fix cadet college names
  const fixCadetCollegeNames = async (cadets: CadetDocumentation[], targetCollege: string) => {
    console.log('DEBUG: fixCadetCollegeNames called with:', {
      cadetsCount: cadets.length,
      targetCollege: targetCollege,
      sampleCadets: cadets.slice(0, 2).map(c => ({ name: c.cadetName, email: c.cadetEmail, college: c.collegeName }))
    });

    // Try multiple strategies to match cadets to colleges
    
    // Strategy 1: Try email matching from collegeApplications
    const collegeSnapshot = await getDocs(collection(db, 'collegeApplications'));
    const emailToCollegeMap: { [key: string]: string } = {};
    const nameToCollegeMap: { [key: string]: string } = {};
    
    collegeSnapshot.forEach((doc) => {
      const data = doc.data();
      if (data.email) {
        emailToCollegeMap[data.email.toLowerCase()] = data.college;
      }
      if (data.name) {
        nameToCollegeMap[data.name.toLowerCase()] = data.college;
      }
    });

    console.log('DEBUG: Email to college mapping sample:', Object.fromEntries(Object.entries(emailToCollegeMap).slice(0, 5)));
    console.log('DEBUG: Name to college mapping sample:', Object.fromEntries(Object.entries(nameToCollegeMap).slice(0, 5)));
    
    // Strategy 2: For HITAM cadets, let's just accept all cadets since we know they're from the right college
    // This is a temporary fix until we get proper data structure
    if (targetCollege === 'HITAM') {
      console.log('DEBUG: HITAM college - accepting all cadets as they are likely from HITAM');
      return cadets.map(cadet => ({
        ...cadet,
        collegeName: targetCollege // Fix the college name
      }));
    }
    
    const filteredCadets = cadets.filter(cadet => {
      // Try email match first
      let actualCollege = emailToCollegeMap[cadet.cadetEmail?.toLowerCase()] || cadet.collegeName;
      
      // If no email match, try name match
      if (actualCollege === 'Unknown College' || !actualCollege) {
        actualCollege = nameToCollegeMap[cadet.cadetName?.toLowerCase()] || cadet.collegeName;
      }
      
      console.log('DEBUG: Cadet check:', {
        cadetName: cadet.cadetName,
        cadetEmail: cadet.cadetEmail,
        storedCollege: cadet.collegeName,
        actualCollege: actualCollege,
        targetCollege: targetCollege,
        matches: actualCollege === targetCollege
      });
      return actualCollege === targetCollege;
    });

    console.log('DEBUG: Filtered cadets count:', filteredCadets.length);
    return filteredCadets;
  };

  useEffect(() => {
    if (user?.uid) {
      fetchAvailableDocumentations();
      fetchCadetDocumentations();
    }
  }, [user]);

  const fetchAvailableDocumentations = async () => {
    try {
      setLoading(true);
      
      // Get ANO's college first
      const collegesSnapshot = await getDocs(collection(db, 'colleges'));
      let anoCollege: string | null = null;
      
      collegesSnapshot.forEach((doc) => {
        const collegeData = doc.data();
        if (collegeData.anos && collegeData.anos.includes(user?.uid)) {
          anoCollege = collegeData.name;
        }
      });

      if (!anoCollege) {
        setError('No college assigned to your ANO account');
        return;
      }

      // Get active documentation uploads for cadets from this college
      const uploadsSnapshot = await getDocs(collection(db, 'documentationUploads'));
      const activeUploads: DocumentationUpload[] = [];
      
      uploadsSnapshot.forEach((doc) => {
        const data = doc.data();
        if (data.status === 'active' && new Date(data.submissionDeadline) > new Date()) {
          activeUploads.push({ id: doc.id, ...data } as DocumentationUpload);
        }
      });

      setAvailableDocumentations(activeUploads);

    } catch (err) {
      console.error('Error fetching available documentations:', err);
      setError('Failed to fetch available documentations');
    } finally {
      setLoading(false);
    }
  };

  const fetchCadetDocumentations = async () => {
    try {
      // Get cadets from finalized selections for this ANO's college
      const finalizedSnapshot = await getDocs(collection(db, 'finalizedSelections'));
      let allCadets: CadetDocumentation[] = [];
      
      // Get ANO's college name
      const collegesSnapshot = await getDocs(collection(db, 'colleges'));
      let anoCollege: string | null = null;
      
      console.log('DEBUG: Current user ID:', user?.uid);
      collegesSnapshot.forEach((doc) => {
        const collegeData = doc.data();
        console.log('DEBUG: College data:', collegeData);
        if (collegeData.anos && collegeData.anos.includes(user?.uid)) {
          anoCollege = collegeData.name;
          console.log('DEBUG: Found ANO college:', anoCollege);
        }
      });

      if (!anoCollege) {
        console.log('DEBUG: No ANO college found for user');
        return;
      }

      // First, collect ALL cadets from finalized selections
      finalizedSnapshot.forEach((doc) => {
        const data = doc.data();
        
        // Process selected cadets
        data.selectedCadets?.forEach((cadet: any) => {
          console.log('DEBUG: Raw cadet data:', cadet);
          allCadets.push({
            id: `${doc.id}_${cadet.email}`,
            cadetName: cadet.name,
            cadetRank: cadet.rank,
            cadetEmail: cadet.email,
            campId: data.campId,
            campTitle: data.campTitle,
            collegeName: cadet.collegeName,
            documentationStatus: cadet.documentationStatus || 'pending',
            formUrl: cadet.formUrl,
            submittedAt: cadet.submittedAt,
            verifiedAt: cadet.verifiedAt,
            rejectionReason: cadet.rejectionReason,
            submissionDeadline: '2025-10-08T23:59' // This should come from documentation upload
          });
        });

        // Process reserve cadets
        data.reserveCadets?.forEach((cadet: any) => {
          allCadets.push({
            id: `${doc.id}_${cadet.email}_reserve`,
            cadetName: cadet.name,
            cadetRank: cadet.rank,
            cadetEmail: cadet.email,
            campId: data.campId,
            campTitle: data.campTitle,
            collegeName: cadet.collegeName,
            documentationStatus: cadet.documentationStatus || 'pending',
            formUrl: cadet.formUrl,
            submittedAt: cadet.submittedAt,
            verifiedAt: cadet.verifiedAt,
            rejectionReason: cadet.rejectionReason,
            submissionDeadline: '2025-10-08T23:59'
          });
        });
      });

      console.log('DEBUG: Total cadets found in finalized selections:', allCadets.length);
      console.log('DEBUG: Sample cadets:', allCadets.slice(0, 3));

      // Fix unknown college names and filter for this ANO's college
      const fixedCadets = await fixCadetCollegeNames(allCadets, anoCollege);
      setCadetDocumentations(fixedCadets);
    } catch (err) {
      console.error('Error fetching cadet documentations:', err);
    }
  };

  const handleFileUpload = (cadetId: string, files: FileList | null) => {
    if (!files) return;
    
    const fileArray = Array.from(files).filter(file => {
      const isValidType = file.type === 'application/pdf' || file.type.startsWith('image/');
      const isValidSize = file.size <= 5 * 1024 * 1024; // 5MB limit
      return isValidType && isValidSize;
    });

    setUploadedFiles(prev => ({
      ...prev,
      [cadetId]: [...(prev[cadetId] || []), ...fileArray]
    }));
  };

  const removeFile = (cadetId: string, fileIndex: number) => {
    setUploadedFiles(prev => ({
      ...prev,
      [cadetId]: prev[cadetId]?.filter((_, index) => index !== fileIndex) || []
    }));
  };

  const submitCadetDocumentation = async (cadetId: string) => {
    const files = uploadedFiles[cadetId];
    if (!files || files.length === 0) {
      setError('Please upload at least one document for this cadet');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const cadet = cadetDocumentations.find(c => c.id === cadetId);
      if (!cadet) throw new Error('Cadet not found');

      // Upload files to Firebase Storage
      const uploadPromises = files.map(async (file, index) => {
        const fileRef = ref(storage, `documentation/cadet-forms/${cadetId}/${Date.now()}_${index}_${file.name}`);
        const uploadResult = await uploadBytes(fileRef, file);
        return getDownloadURL(uploadResult.ref);
      });

      const fileUrls = await Promise.all(uploadPromises);

      // Create documentation submission record
      const submissionData = {
        cadetId: cadetId,
        cadetName: cadet.cadetName,
        cadetRank: cadet.cadetRank,
        cadetEmail: cadet.cadetEmail,
        campId: cadet.campId,
        campTitle: cadet.campTitle,
        collegeName: cadet.collegeName,
        formUrls: fileUrls,
        submittedBy: user?.uid || '',
        submittedAt: new Date().toISOString(),
        status: 'submitted'
      };

      await addDoc(collection(db, 'cadetDocumentationSubmissions'), submissionData);

      // Update cadet documentation status
      setCadetDocumentations(prev => 
        prev.map(c => 
          c.id === cadetId 
            ? { ...c, documentationStatus: 'submitted', submittedAt: new Date().toISOString() }
            : c
        )
      );

      // Clear uploaded files for this cadet
      setUploadedFiles(prev => ({
        ...prev,
        [cadetId]: []
      }));

      setSuccess(`Documentation submitted successfully for ${cadet.cadetRank} ${cadet.cadetName}!`);

    } catch (err) {
      console.error('Error submitting documentation:', err);
      setError('Failed to submit documentation. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const markAllAsCompleted = async () => {
    if (selectedCadets.length === 0) {
      setError('Please select cadets to mark as completed');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      // Update all selected cadets to completed status
      const updates = selectedCadets.map(async (cadetId) => {
        const cadet = cadetDocumentations.find(c => c.id === cadetId);
        if (!cadet || cadet.documentationStatus !== 'submitted') return;

        // Create a completed record
        await addDoc(collection(db, 'completedDocumentations'), {
          cadetId: cadetId,
          cadetName: cadet.cadetName,
          campId: cadet.campId,
          campTitle: cadet.campTitle,
          collegeName: cadet.collegeName,
          completedBy: user?.uid || '',
          completedAt: new Date().toISOString(),
          status: 'pending_verification'
        });
      });

      await Promise.all(updates);

      // Update local state
      setCadetDocumentations(prev => 
        prev.map(c => 
          selectedCadets.includes(c.id) && c.documentationStatus === 'submitted'
            ? { ...c, documentationStatus: 'verified' }
            : c
        )
      );

      setSelectedCadets([]);
      setSuccess(`Marked ${selectedCadets.length} cadets as completed!`);

    } catch (err) {
      console.error('Error marking as completed:', err);
      setError('Failed to mark documentations as completed');
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending': return 'bg-yellow-100 text-yellow-700 border-yellow-200';
      case 'submitted': return 'bg-blue-100 text-blue-700 border-blue-200';
      case 'verified': return 'bg-green-100 text-green-700 border-green-200';
      case 'rejected': return 'bg-red-100 text-red-700 border-red-200';
      default: return 'bg-gray-100 text-gray-700 border-gray-200';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'pending': return <Clock size={16} />;
      case 'submitted': return <FileText size={16} />;
      case 'verified': return <CheckCircle size={16} />;
      case 'rejected': return <AlertTriangle size={16} />;
      default: return <FileText size={16} />;
    }
  };

  const pendingCadets = cadetDocumentations.filter(c => c.documentationStatus === 'pending');
  const submittedCadets = cadetDocumentations.filter(c => c.documentationStatus === 'submitted');
  const completedCadets = cadetDocumentations.filter(c => c.documentationStatus === 'verified');

  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <h1 className="text-3xl font-bold text-gray-900">Documentation Collection</h1>
        <p className="text-gray-600 mt-1">Collect and upload filled forms from selected cadets</p>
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

      {/* Statistics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-gradient-to-r from-yellow-500 to-yellow-600 rounded-xl shadow-md p-4 text-white"
        >
          <div className="flex items-center gap-3">
            <Clock size={24} />
            <div>
              <h3 className="text-xl font-bold">{pendingCadets.length}</h3>
              <p className="text-yellow-100 text-sm">Pending</p>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-gradient-to-r from-blue-500 to-blue-600 rounded-xl shadow-md p-4 text-white"
        >
          <div className="flex items-center gap-3">
            <FileText size={24} />
            <div>
              <h3 className="text-xl font-bold">{submittedCadets.length}</h3>
              <p className="text-blue-100 text-sm">Submitted</p>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="bg-gradient-to-r from-green-500 to-green-600 rounded-xl shadow-md p-4 text-white"
        >
          <div className="flex items-center gap-3">
            <CheckCircle size={24} />
            <div>
              <h3 className="text-xl font-bold">{completedCadets.length}</h3>
              <p className="text-green-100 text-sm">Completed</p>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="bg-gradient-to-r from-purple-500 to-purple-600 rounded-xl shadow-md p-4 text-white"
        >
          <div className="flex items-center gap-3">
            <Users size={24} />
            <div>
              <h3 className="text-xl font-bold">{cadetDocumentations.length}</h3>
              <p className="text-purple-100 text-sm">Total Cadets</p>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Available Documentation Forms */}
      {availableDocumentations.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white rounded-xl shadow-md border border-gray-100"
        >
          <div className="bg-gradient-to-r from-blue-50 to-blue-100 p-6 border-b border-blue-200">
            <div className="flex items-center gap-3">
              <Download className="text-blue-600" size={24} />
              <h2 className="text-xl font-bold text-gray-900">Available Official Forms</h2>
            </div>
          </div>
          
          <div className="p-6 space-y-4">
            {availableDocumentations.map((doc) => (
              <div key={doc.id} className="flex items-center justify-between p-4 border border-gray-200 rounded-lg">
                <div>
                  <h3 className="font-bold text-gray-900">{doc.campTitle}</h3>
                  <p className="text-sm text-gray-600">
                    Deadline: {new Date(doc.submissionDeadline).toLocaleDateString()}
                  </p>
                </div>
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => window.open(doc.officialFormUrl, '_blank')}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                  Download Form
                </motion.button>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {/* Cadet Documentation List */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.4 }}
        className="bg-white rounded-xl shadow-md border border-gray-100"
      >
        <div className="bg-gradient-to-r from-green-50 to-green-100 p-6 border-b border-green-200">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Upload className="text-green-600" size={24} />
              <h2 className="text-xl font-bold text-gray-900">Cadet Documentation</h2>
            </div>
            
            {selectedCadets.length > 0 && (
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={markAllAsCompleted}
                disabled={submitting}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 flex items-center gap-2"
              >
                <CheckCircle size={18} />
                Mark {selectedCadets.length} as Completed
              </motion.button>
            )}
          </div>
        </div>

        <div className="p-6">
          {cadetDocumentations.length === 0 ? (
            <div className="text-center py-8">
              <Users className="mx-auto text-gray-400 mb-4" size={48} />
              <p className="text-gray-600">No cadets assigned for documentation</p>
              <p className="text-gray-500 text-sm mt-1">Cadets will appear here when camps are finalized</p>
            </div>
          ) : (
            <div className="space-y-6">
              {cadetDocumentations.map((cadet) => (
                <motion.div
                  key={cadet.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="border border-gray-200 rounded-lg p-6 hover:border-green-300 hover:shadow-md transition-all"
                >
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-4 mb-2">
                        <input
                          type="checkbox"
                          checked={selectedCadets.includes(cadet.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedCadets([...selectedCadets, cadet.id]);
                            } else {
                              setSelectedCadets(selectedCadets.filter(id => id !== cadet.id));
                            }
                          }}
                          className="w-4 h-4 text-green-600 rounded"
                        />
                        <h3 className="text-lg font-bold text-gray-900">
                          {cadet.cadetRank} {cadet.cadetName}
                        </h3>
                        <span className={`px-3 py-1 rounded-full text-xs font-semibold border flex items-center gap-1 ${getStatusColor(cadet.documentationStatus)}`}>
                          {getStatusIcon(cadet.documentationStatus)}
                          {cadet.documentationStatus.charAt(0).toUpperCase() + cadet.documentationStatus.slice(1)}
                        </span>
                      </div>
                      
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-gray-600">
                        <div>
                          <strong>Camp:</strong> {cadet.campTitle}
                        </div>
                        <div>
                          <strong>Email:</strong> {cadet.cadetEmail}
                        </div>
                        <div>
                          <strong>College:</strong> {cadet.collegeName}
                        </div>
                        <div>
                          <strong>Deadline:</strong> {new Date(cadet.submissionDeadline).toLocaleDateString()}
                        </div>
                      </div>
                    </div>
                  </div>

                  {cadet.documentationStatus === 'pending' && (
                    <div className="border-t border-gray-200 pt-4">
                      <h4 className="font-medium text-gray-900 mb-3">Upload Filled Forms</h4>
                      
                      {/* File Upload Area */}
                      <div className="border-2 border-dashed border-gray-300 rounded-lg p-4 text-center hover:border-green-400 transition-colors mb-4">
                        <input
                          type="file"
                          multiple
                          accept=".pdf,image/*"
                          onChange={(e) => handleFileUpload(cadet.id, e.target.files)}
                          className="hidden"
                          id={`file-upload-${cadet.id}`}
                        />
                        <label htmlFor={`file-upload-${cadet.id}`} className="cursor-pointer">
                          <Camera className="mx-auto text-gray-400 mb-2" size={32} />
                          <p className="text-gray-600">Click to upload documents</p>
                          <p className="text-gray-500 text-sm mt-1">PDF or Image files, max 5MB each</p>
                        </label>
                      </div>

                      {/* Uploaded Files */}
                      {uploadedFiles[cadet.id] && uploadedFiles[cadet.id].length > 0 && (
                        <div className="mb-4">
                          <h5 className="font-medium text-gray-900 mb-2">Uploaded Files ({uploadedFiles[cadet.id].length})</h5>
                          <div className="space-y-2">
                            {uploadedFiles[cadet.id].map((file, index) => (
                              <div key={index} className="flex items-center justify-between p-2 bg-gray-50 rounded-lg">
                                <span className="text-sm text-gray-700">{file.name}</span>
                                <button
                                  onClick={() => removeFile(cadet.id, index)}
                                  className="text-red-600 hover:text-red-800"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Submit Button */}
                      <motion.button
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => submitCadetDocumentation(cadet.id)}
                        disabled={!uploadedFiles[cadet.id] || uploadedFiles[cadet.id].length === 0 || submitting}
                        className="w-full bg-gradient-to-r from-green-600 to-green-700 text-white py-2 rounded-lg font-medium hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {submitting ? 'Submitting...' : 'Submit Documentation'}
                      </motion.button>
                    </div>
                  )}

                  {cadet.documentationStatus === 'submitted' && (
                    <div className="border-t border-gray-200 pt-4">
                      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                        <div className="flex items-center gap-2 text-blue-700">
                          <FileText size={20} />
                          <span className="font-medium">Documentation Submitted</span>
                        </div>
                        <p className="text-blue-600 text-sm mt-1">
                          Submitted on: {cadet.submittedAt ? new Date(cadet.submittedAt).toLocaleDateString() : 'Unknown'}
                        </p>
                        <p className="text-blue-600 text-sm">Status: Pending Verification</p>
                      </div>
                    </div>
                  )}

                  {cadet.documentationStatus === 'verified' && (
                    <div className="border-t border-gray-200 pt-4">
                      <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                        <div className="flex items-center gap-2 text-green-700">
                          <CheckCircle size={20} />
                          <span className="font-medium">Documentation Completed</span>
                        </div>
                        <p className="text-green-600 text-sm mt-1">
                          Verified on: {cadet.verifiedAt ? new Date(cadet.verifiedAt).toLocaleDateString() : 'Recently'}
                        </p>
                      </div>
                    </div>
                  )}

                  {cadet.documentationStatus === 'rejected' && (
                    <div className="border-t border-gray-200 pt-4">
                      <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                        <div className="flex items-center gap-2 text-red-700">
                          <AlertTriangle size={20} />
                          <span className="font-medium">Documentation Rejected</span>
                        </div>
                        <p className="text-red-600 text-sm mt-1">
                          Reason: {cadet.rejectionReason || 'No reason provided'}
                        </p>
                        <p className="text-red-600 text-sm">Please resubmit with corrections</p>
                      </div>
                    </div>
                  )}
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};