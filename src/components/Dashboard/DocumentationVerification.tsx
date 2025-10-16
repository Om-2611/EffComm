import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  FileCheck, 
  CheckCircle,
  XCircle,
  Eye,
  Download,
  MessageSquare,
  Clock,
  FileText,
  Users,
  AlertTriangle,
  Filter,
  Search,
  Calendar,
  FolderPlus,
  Cloud,
  Archive
} from 'lucide-react';
import { collection, getDocs, updateDoc, doc, addDoc, query, where, orderBy } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { DocumentationArchiveService } from '../../services/googleDriveService';

interface CadetDocumentationSubmission {
  id: string;
  cadetId: string;
  cadetName: string;
  cadetRank: string;
  cadetEmail: string;
  campId: string;
  campTitle: string;
  collegeName: string;
  formUrls: string[];
  submittedBy: string;
  submittedAt: string;
  status: 'submitted' | 'verified' | 'rejected';
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  verificationNotes?: string;
  // Archive-related fields
  archiveStatus?: 'completed' | 'failed';
  archiveError?: string;
  archivedFiles?: { fileName: string; url: string; type: string }[];
  googleDriveFolderUrl?: string;
}

interface VerificationAction {
  submissionId: string;
  action: 'verify' | 'reject';
  reason?: string;
  notes?: string;
}

export const DocumentationVerification = () => {
  const { user, userData } = useAuth();
  const [submissions, setSubmissions] = useState<CadetDocumentationSubmission[]>([]);
  const [filteredSubmissions, setFilteredSubmissions] = useState<CadetDocumentationSubmission[]>([]);
  const [selectedSubmissions, setSelectedSubmissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [viewingDocuments, setViewingDocuments] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [verificationNotes, setVerificationNotes] = useState('');
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [currentSubmission, setCurrentSubmission] = useState<CadetDocumentationSubmission | null>(null);

  // Filter states
  const [statusFilter, setStatusFilter] = useState('all');
  const [campFilter, setCampFilter] = useState('all');
  const [collegeFilter, setCollegeFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (user?.uid) {
      fetchSubmissions();
    }
  }, [user]);

  useEffect(() => {
    applyFilters();
  }, [submissions, statusFilter, campFilter, collegeFilter, searchQuery]);

  const fetchSubmissions = async () => {
    try {
      setLoading(true);
      
      const submissionsSnapshot = await getDocs(
        query(
          collection(db, 'cadetDocumentationSubmissions'),
          orderBy('submittedAt', 'desc')
        )
      );
      
      const submissionsList: CadetDocumentationSubmission[] = [];
      submissionsSnapshot.forEach((doc) => {
        submissionsList.push({ id: doc.id, ...doc.data() } as CadetDocumentationSubmission);
      });

      setSubmissions(submissionsList);
    } catch (err) {
      console.error('Error fetching submissions:', err);
    } finally {
      setLoading(false);
    }
  };

  const applyFilters = () => {
    let filtered = submissions;

    // Status filter
    if (statusFilter !== 'all') {
      filtered = filtered.filter(sub => sub.status === statusFilter);
    }

    // Camp filter
    if (campFilter !== 'all') {
      filtered = filtered.filter(sub => sub.campId === campFilter);
    }

    // College filter
    if (collegeFilter !== 'all') {
      filtered = filtered.filter(sub => sub.collegeName === collegeFilter);
    }

    // Search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(sub => 
        sub.cadetName.toLowerCase().includes(query) ||
        sub.cadetRank.toLowerCase().includes(query) ||
        sub.cadetEmail.toLowerCase().includes(query) ||
        sub.campTitle.toLowerCase().includes(query) ||
        sub.collegeName.toLowerCase().includes(query)
      );
    }

    setFilteredSubmissions(filtered);
  };

  const handleVerify = async (submission: CadetDocumentationSubmission) => {
    setProcessing(true);
    try {
      console.log(`🔄 Starting verification process for ${submission.cadetName}...`);

      // Step 1: Get original forms from documentationUploads collection
      const originalFormUrls = await getOriginalFormUrls(submission.campId);
      
      // Step 2: Archive documentation to Google Drive and Firebase Storage
      console.log(`📁 Archiving documentation for ${submission.cadetName}...`);
      const archiveResult = await DocumentationArchiveService.archiveVerifiedDocumentation(
        {
          campTitle: submission.campTitle,
          cadetName: submission.cadetName,
          formUrls: submission.formUrls
        },
        originalFormUrls
      );

      if (!archiveResult.success) {
        console.warn('⚠️ Documentation archiving failed, but continuing with verification...');
      }

      // Step 3: Update submission status
      const updateData: any = {
        status: 'verified',
        verifiedBy: user?.uid || '',
        verifiedAt: new Date().toISOString(),
        verificationNotes: verificationNotes
      };

      // Add archive information if successful
      if (archiveResult.success) {
        updateData.archivedFiles = archiveResult.firebaseFiles;
        if (archiveResult.googleDriveFolder) {
          updateData.googleDriveFolderUrl = archiveResult.googleDriveFolder.webViewLink;
        }
        updateData.archiveStatus = 'completed';
      } else {
        updateData.archiveStatus = 'failed';
        updateData.archiveError = archiveResult.error;
      }

      await updateDoc(doc(db, 'cadetDocumentationSubmissions', submission.id), updateData);

      // Step 4: Create verification log
      await addDoc(collection(db, 'verificationLogs'), {
        submissionId: submission.id,
        cadetId: submission.cadetId,
        cadetName: submission.cadetName,
        action: 'verified',
        verifiedBy: user?.uid || '',
        verifierName: userData?.name || 'Unknown',
        verifiedAt: new Date().toISOString(),
        notes: verificationNotes,
        archiveStatus: archiveResult.success ? 'completed' : 'failed',
        archivedFilesCount: archiveResult.firebaseFiles.length,
        googleDriveFolder: archiveResult.googleDriveFolder?.webViewLink
      });

      // Step 5: Update local state
      setSubmissions(prev => 
        prev.map(sub => 
          sub.id === submission.id 
            ? { 
                ...sub, 
                status: 'verified', 
                verifiedBy: user?.uid || '',
                verifiedAt: new Date().toISOString(),
                verificationNotes: verificationNotes,
                ...updateData
              }
            : sub
        )
      );

      setVerificationNotes('');
      
      // Show success message with archive information
      let successMessage = `✅ Documentation verified for ${submission.cadetRank} ${submission.cadetName}`;
      if (archiveResult.success) {
        successMessage += `\n📁 ${archiveResult.firebaseFiles.length} files archived to Firebase Storage`;
        if (archiveResult.googleDriveFolder) {
          successMessage += `\n☁️ Google Drive folder created: ${archiveResult.googleDriveFolder.name}`;
        } else {
          successMessage += `\n💡 Google Drive not configured - files stored in Firebase Storage only`;
        }
      } else {
        successMessage += `\n⚠️ Verification completed but archiving failed: ${archiveResult.error}`;
      }
      
      alert(successMessage);
      console.log(`✅ Verification completed for ${submission.cadetName}`);

    } catch (err: any) {
      console.error('❌ Error verifying submission:', err);
      alert(`Failed to verify documentation: ${err.message}`);
    } finally {
      setProcessing(false);
    }
  };

  // Helper function to get original form URLs from documentationUploads
  const getOriginalFormUrls = async (campId: string): Promise<string[]> => {
    try {
      console.log(`🔍 Looking for original forms for camp: ${campId}`);
      
      const uploadsSnapshot = await getDocs(
        query(
          collection(db, 'documentationUploads'),
          where('campId', '==', campId)
        )
      );

      const formUrls: string[] = [];
      uploadsSnapshot.forEach((doc) => {
        const data = doc.data();
        if (data.officialFormUrl) {
          formUrls.push(data.officialFormUrl);
        }
      });

      console.log(`📋 Found ${formUrls.length} original forms for camp ${campId}`);
      return formUrls;
      
    } catch (error) {
      console.error('Error fetching original form URLs:', error);
      return [];
    }
  };

  const handleReject = async () => {
    if (!currentSubmission || !rejectionReason.trim()) {
      alert('Please provide a rejection reason');
      return;
    }

    setProcessing(true);
    try {
      // Update submission status
      await updateDoc(doc(db, 'cadetDocumentationSubmissions', currentSubmission.id), {
        status: 'rejected',
        verifiedBy: user?.uid || '',
        verifiedAt: new Date().toISOString(),
        rejectionReason: rejectionReason,
        verificationNotes: verificationNotes
      });

      // Create verification log
      await addDoc(collection(db, 'verificationLogs'), {
        submissionId: currentSubmission.id,
        cadetId: currentSubmission.cadetId,
        cadetName: currentSubmission.cadetName,
        action: 'rejected',
        verifiedBy: user?.uid || '',
        verifierName: userData?.name || 'Unknown',
        verifiedAt: new Date().toISOString(),
        rejectionReason: rejectionReason,
        notes: verificationNotes
      });

      // Update local state
      setSubmissions(prev => 
        prev.map(sub => 
          sub.id === currentSubmission.id 
            ? { 
                ...sub, 
                status: 'rejected', 
                verifiedBy: user?.uid || '',
                verifiedAt: new Date().toISOString(),
                rejectionReason: rejectionReason,
                verificationNotes: verificationNotes 
              }
            : sub
        )
      );

      setShowRejectModal(false);
      setCurrentSubmission(null);
      setRejectionReason('');
      setVerificationNotes('');
      
      alert(`Documentation rejected for ${currentSubmission.cadetRank} ${currentSubmission.cadetName}`);

    } catch (err) {
      console.error('Error rejecting submission:', err);
      alert('Failed to reject documentation');
    } finally {
      setProcessing(false);
    }
  };

  const bulkVerify = async () => {
    if (selectedSubmissions.length === 0) {
      alert('Please select submissions to verify');
      return;
    }

    setProcessing(true);
    try {
      const updates = selectedSubmissions.map(async (submissionId) => {
        const submission = submissions.find(s => s.id === submissionId && s.status === 'submitted');
        if (!submission) return;

        // Update submission
        await updateDoc(doc(db, 'cadetDocumentationSubmissions', submissionId), {
          status: 'verified',
          verifiedBy: user?.uid || '',
          verifiedAt: new Date().toISOString()
        });

        // Create verification log
        await addDoc(collection(db, 'verificationLogs'), {
          submissionId: submissionId,
          cadetId: submission.cadetId,
          cadetName: submission.cadetName,
          action: 'bulk_verified',
          verifiedBy: user?.uid || '',
          verifierName: userData?.name || 'Unknown',
          verifiedAt: new Date().toISOString()
        });
      });

      await Promise.all(updates);

      // Update local state
      setSubmissions(prev => 
        prev.map(sub => 
          selectedSubmissions.includes(sub.id) && sub.status === 'submitted'
            ? { 
                ...sub, 
                status: 'verified', 
                verifiedBy: user?.uid || '',
                verifiedAt: new Date().toISOString() 
              }
            : sub
        )
      );

      setSelectedSubmissions([]);
      alert(`Verified ${selectedSubmissions.length} submissions successfully`);

    } catch (err) {
      console.error('Error bulk verifying:', err);
      alert('Failed to bulk verify submissions');
    } finally {
      setProcessing(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'submitted': return 'bg-blue-100 text-blue-700 border-blue-200';
      case 'verified': return 'bg-green-100 text-green-700 border-green-200';
      case 'rejected': return 'bg-red-100 text-red-700 border-red-200';
      default: return 'bg-gray-100 text-gray-700 border-gray-200';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'submitted': return <Clock size={16} />;
      case 'verified': return <CheckCircle size={16} />;
      case 'rejected': return <XCircle size={16} />;
      default: return <FileText size={16} />;
    }
  };

  // Get unique values for filters
  const uniqueCamps = [...new Set(submissions.map(s => ({ id: s.campId, title: s.campTitle })))];
  const uniqueColleges = [...new Set(submissions.map(s => s.collegeName))];

  const pendingCount = submissions.filter(s => s.status === 'submitted').length;
  const verifiedCount = submissions.filter(s => s.status === 'verified').length;
  const rejectedCount = submissions.filter(s => s.status === 'rejected').length;

  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <h1 className="text-3xl font-bold text-gray-900">Documentation Verification</h1>
        <p className="text-gray-600 mt-1">Review and verify cadet documentation submissions</p>
      </motion.div>

      {/* Statistics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-gradient-to-r from-blue-500 to-blue-600 rounded-xl shadow-md p-4 text-white"
        >
          <div className="flex items-center gap-3">
            <Clock size={24} />
            <div>
              <h3 className="text-xl font-bold">{pendingCount}</h3>
              <p className="text-blue-100 text-sm">Pending Review</p>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-gradient-to-r from-green-500 to-green-600 rounded-xl shadow-md p-4 text-white"
        >
          <div className="flex items-center gap-3">
            <CheckCircle size={24} />
            <div>
              <h3 className="text-xl font-bold">{verifiedCount}</h3>
              <p className="text-green-100 text-sm">Verified</p>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="bg-gradient-to-r from-red-500 to-red-600 rounded-xl shadow-md p-4 text-white"
        >
          <div className="flex items-center gap-3">
            <XCircle size={24} />
            <div>
              <h3 className="text-xl font-bold">{rejectedCount}</h3>
              <p className="text-red-100 text-sm">Rejected</p>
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
            <FileCheck size={24} />
            <div>
              <h3 className="text-xl font-bold">{submissions.length}</h3>
              <p className="text-purple-100 text-sm">Total Submissions</p>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Filters and Search */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white rounded-xl shadow-md border border-gray-100 p-6"
      >
        <div className="flex items-center gap-3 mb-4">
          <Filter className="text-blue-600" size={24} />
          <h2 className="text-xl font-bold text-gray-900">Filters & Search</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Search */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Search</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={18} />
              <input
                type="text"
                placeholder="Search by name, email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
          </div>

          {/* Status Filter */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            >
              <option value="all">All Status</option>
              <option value="submitted">Pending Review</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          {/* Camp Filter */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Camp</label>
            <select
              value={campFilter}
              onChange={(e) => setCampFilter(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            >
              <option value="all">All Camps</option>
              {uniqueCamps.map(camp => (
                <option key={camp.id} value={camp.id}>{camp.title}</option>
              ))}
            </select>
          </div>

          {/* College Filter */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">College</label>
            <select
              value={collegeFilter}
              onChange={(e) => setCollegeFilter(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            >
              <option value="all">All Colleges</option>
              {uniqueColleges.map(college => (
                <option key={college} value={college}>{college}</option>
              ))}
            </select>
          </div>
        </div>
      </motion.div>

      {/* Bulk Actions */}
      {selectedSubmissions.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-blue-50 border border-blue-200 rounded-lg p-4 flex items-center justify-between"
        >
          <span className="text-blue-700 font-medium">
            {selectedSubmissions.length} submissions selected
          </span>
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={bulkVerify}
            disabled={processing}
            className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            <CheckCircle size={18} />
            Bulk Verify
          </motion.button>
        </motion.div>
      )}

      {/* Submissions List */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white rounded-xl shadow-md border border-gray-100"
      >
        <div className="bg-gradient-to-r from-blue-50 to-blue-100 p-6 border-b border-blue-200">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <FileCheck className="text-blue-600" size={24} />
              <h2 className="text-xl font-bold text-gray-900">
                Documentation Submissions ({filteredSubmissions.length})
              </h2>
            </div>
          </div>
        </div>

        <div className="p-6">
          {loading ? (
            <div className="text-center py-8">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
              <p className="text-gray-600 mt-4">Loading submissions...</p>
            </div>
          ) : filteredSubmissions.length === 0 ? (
            <div className="text-center py-8">
              <FileText className="mx-auto text-gray-400 mb-4" size={48} />
              <p className="text-gray-600">No submissions found</p>
              <p className="text-gray-500 text-sm mt-1">Submissions will appear here when ANOs upload documentation</p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredSubmissions.map((submission) => (
                <motion.div
                  key={submission.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="border border-gray-200 rounded-lg p-6 hover:border-blue-300 hover:shadow-md transition-all"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-4 flex-1">
                      <input
                        type="checkbox"
                        checked={selectedSubmissions.includes(submission.id)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedSubmissions([...selectedSubmissions, submission.id]);
                          } else {
                            setSelectedSubmissions(selectedSubmissions.filter(id => id !== submission.id));
                          }
                        }}
                        disabled={submission.status !== 'submitted'}
                        className="w-4 h-4 text-blue-600 rounded mt-1"
                      />

                      <div className="flex-1">
                        <div className="flex items-center gap-3 mb-2">
                          <h3 className="text-lg font-bold text-gray-900">
                            {submission.cadetRank} {submission.cadetName}
                          </h3>
                          <span className={`px-3 py-1 rounded-full text-xs font-semibold border flex items-center gap-1 ${getStatusColor(submission.status)}`}>
                            {getStatusIcon(submission.status)}
                            {submission.status.charAt(0).toUpperCase() + submission.status.slice(1)}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm text-gray-600 mb-4">
                          <div>
                            <strong>Camp:</strong> {submission.campTitle}
                          </div>
                          <div>
                            <strong>College:</strong> {submission.collegeName}
                          </div>
                          <div>
                            <strong>Email:</strong> {submission.cadetEmail}
                          </div>
                          <div>
                            <strong>Submitted:</strong> {new Date(submission.submittedAt).toLocaleDateString()}
                          </div>
                          <div>
                            <strong>Documents:</strong> {submission.formUrls.length} files
                          </div>
                          {submission.verifiedAt && (
                            <div>
                              <strong>Verified:</strong> {new Date(submission.verifiedAt).toLocaleDateString()}
                            </div>
                          )}
                        </div>

                        {/* Archive Status */}
                        {submission.status === 'verified' && (submission as any).archiveStatus && (
                          <div className="mb-4">
                            {(submission as any).archiveStatus === 'completed' ? (
                              <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                                <div className="flex items-center gap-2 text-green-700 mb-2">
                                  <Archive size={16} />
                                  <strong>Documentation Archived</strong>
                                </div>
                                <div className="text-green-600 text-sm space-y-1">
                                  <div className="flex items-center gap-2">
                                    <Cloud size={14} />
                                    <span>Firebase Storage: {(submission as any).archivedFiles?.length || 0} files</span>
                                  </div>
                                  {(submission as any).googleDriveFolderUrl && (
                                    <div className="flex items-center gap-2">
                                      <FolderPlus size={14} />
                                      <a 
                                        href={(submission as any).googleDriveFolderUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-green-600 hover:text-green-800 underline"
                                      >
                                        View Google Drive Folder
                                      </a>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
                                <div className="flex items-center gap-2 text-yellow-700 mb-1">
                                  <AlertTriangle size={16} />
                                  <strong>Archive Warning</strong>
                                </div>
                                <p className="text-yellow-600 text-sm">
                                  Documentation verified but archiving failed: {(submission as any).archiveError}
                                </p>
                              </div>
                            )}
                          </div>
                        )}

                        {submission.status === 'rejected' && submission.rejectionReason && (
                          <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
                            <div className="flex items-center gap-2 text-red-700 mb-1">
                              <AlertTriangle size={16} />
                              <strong>Rejection Reason:</strong>
                            </div>
                            <p className="text-red-600 text-sm">{submission.rejectionReason}</p>
                          </div>
                        )}

                        {submission.verificationNotes && (
                          <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 mb-4">
                            <strong className="text-gray-700">Verification Notes:</strong>
                            <p className="text-gray-600 text-sm mt-1">{submission.verificationNotes}</p>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 ml-4">
                      {/* View Documents */}
                      <motion.button
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={() => setViewingDocuments(submission.id)}
                        className="px-3 py-1 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-1 text-sm"
                      >
                        <Eye size={14} />
                        View Docs
                      </motion.button>

                      {submission.status === 'submitted' && (
                        <>
                          {/* Verify Button */}
                          <motion.button
                            whileHover={{ scale: 1.05 }}
                            whileTap={{ scale: 0.95 }}
                            onClick={() => handleVerify(submission)}
                            disabled={processing}
                            className="px-3 py-1 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 flex items-center gap-1 text-sm min-w-[80px]"
                          >
                            {processing ? (
                              <>
                                <div className="animate-spin rounded-full h-3 w-3 border-b border-white"></div>
                                <span className="text-xs">Archiving...</span>
                              </>
                            ) : (
                              <>
                                <CheckCircle size={14} />
                                Verify
                              </>
                            )}
                          </motion.button>

                          {/* Reject Button */}
                          <motion.button
                            whileHover={{ scale: 1.05 }}
                            whileTap={{ scale: 0.95 }}
                            onClick={() => {
                              setCurrentSubmission(submission);
                              setShowRejectModal(true);
                            }}
                            disabled={processing}
                            className="px-3 py-1 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 flex items-center gap-1 text-sm"
                          >
                            <XCircle size={14} />
                            Reject
                          </motion.button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Document Preview */}
                  {viewingDocuments === submission.id && (
                    <div className="mt-4 border-t border-gray-200 pt-4">
                      <h4 className="font-medium text-gray-900 mb-3">Submitted Documents</h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {submission.formUrls.map((url, index) => (
                          <motion.div
                            key={index}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="border border-gray-200 rounded-lg p-4 hover:border-blue-300 transition-colors"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-sm text-gray-700">Document {index + 1}</span>
                              <motion.button
                                whileHover={{ scale: 1.05 }}
                                whileTap={{ scale: 0.95 }}
                                onClick={() => window.open(url, '_blank')}
                                className="px-2 py-1 bg-blue-100 text-blue-700 rounded hover:bg-blue-200 transition-colors flex items-center gap-1 text-xs"
                              >
                                <Download size={12} />
                                View
                              </motion.button>
                            </div>
                          </motion.div>
                        ))}
                      </div>
                      
                      <motion.button
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => setViewingDocuments(null)}
                        className="mt-4 text-blue-600 hover:text-blue-800 text-sm"
                      >
                        Hide Documents
                      </motion.button>
                    </div>
                  )}

                  {/* Verification Notes Input (for pending submissions) */}
                  {submission.status === 'submitted' && (
                    <div className="mt-4 border-t border-gray-200 pt-4">
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Verification Notes (Optional)
                      </label>
                      <textarea
                        value={verificationNotes}
                        onChange={(e) => setVerificationNotes(e.target.value)}
                        placeholder="Add any notes about the verification..."
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        rows={2}
                      />
                    </div>
                  )}
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </motion.div>

      {/* Rejection Modal */}
      {showRejectModal && currentSubmission && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-xl shadow-xl max-w-md w-full p-6"
          >
            <div className="flex items-center gap-3 mb-4">
              <XCircle className="text-red-600" size={24} />
              <h3 className="text-lg font-bold text-gray-900">Reject Documentation</h3>
            </div>

            <div className="mb-4">
              <p className="text-gray-600 mb-2">
                Rejecting documentation for: <strong>{currentSubmission.cadetRank} {currentSubmission.cadetName}</strong>
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Rejection Reason *
                </label>
                <textarea
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="Please provide a detailed reason for rejection..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-transparent"
                  rows={3}
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Additional Notes (Optional)
                </label>
                <textarea
                  value={verificationNotes}
                  onChange={(e) => setVerificationNotes(e.target.value)}
                  placeholder="Any additional notes or instructions..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-transparent"
                  rows={2}
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => {
                  setShowRejectModal(false);
                  setCurrentSubmission(null);
                  setRejectionReason('');
                  setVerificationNotes('');
                }}
                className="px-4 py-2 text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
              >
                Cancel
              </motion.button>
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={handleReject}
                disabled={processing || !rejectionReason.trim()}
                className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 flex items-center gap-2"
              >
                <XCircle size={18} />
                {processing ? 'Rejecting...' : 'Reject Documentation'}
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </div>
  );
};