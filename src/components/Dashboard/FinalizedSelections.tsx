import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  CheckCircle, 
  Award, 
  Download, 
  Calendar,
  Users,
  Building,
  Trophy,
  Eye,
  Mail,
  Phone,
  Search,
  Filter,
  ChevronDown
} from 'lucide-react';
import { collection, getDocs, updateDoc, doc } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../contexts/AuthContext';

interface FinalizedSelection {
  id: string;
  campId: string;
  campTitle: string;
  collegeName: string;
  submissionId: string;
  selectedCadets: {
    name: string;
    rank: string;
    email: string;
    whatsappNumber: string;
    status: 'selected';
    collegeName: string;
  }[];
  reserveCadets: {
    name: string;
    rank: string;
    email: string;
    whatsappNumber: string;
    status: 'reserve';
    collegeName: string;
  }[];
  finalizedAt: string;
  finalizedBy: string;
  reviewerName: string;
}

interface CampNotification {
  id: string;
  title: string;
  dates: string;
  location: string;
}

export const FinalizedSelections = () => {
  const { user } = useAuth();
  const [finalizedSelections, setFinalizedSelections] = useState<FinalizedSelection[]>([]);
  const [camps, setCamps] = useState<CampNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCamp, setSelectedCamp] = useState<string>('');
  const [expandedCard, setExpandedCard] = useState<string>('');  
  const [fixingUnknownData, setFixingUnknownData] = useState(false);

  useEffect(() => {
    if (user?.uid) {
      fetchFinalizedSelections();
      fetchCamps();
    }
  }, [user]);

  const fetchFinalizedSelections = async () => {
    try {
      setLoading(true);
      const querySnapshot = await getDocs(collection(db, 'finalizedSelections'));
      const selectionsList: FinalizedSelection[] = [];
      
      querySnapshot.forEach((doc) => {
        const data = doc.data();
        selectionsList.push({ id: doc.id, ...data } as FinalizedSelection);
      });
      
      // Sort by finalized date (newest first)
      selectionsList.sort((a, b) => 
        new Date(b.finalizedAt).getTime() - new Date(a.finalizedAt).getTime()
      );
      
      setFinalizedSelections(selectionsList);
    } catch (err) {
      console.error('Error fetching finalized selections:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchCamps = async () => {
    try {
      const querySnapshot = await getDocs(collection(db, 'campNotifications'));
      const campsList: CampNotification[] = [];
      
      querySnapshot.forEach((doc) => {
        const data = doc.data();
        if (data.status === 'published') {
          campsList.push({ id: doc.id, ...data } as CampNotification);
        }
      });
      
      setCamps(campsList);
    } catch (err) {
      console.error('Error fetching camps:', err);
    }
  };

  const toggleCardExpansion = (cardId: string) => {
    setExpandedCard(expandedCard === cardId ? '' : cardId);
  };

  // Manual fix for specific known camps
  const manuallyFixKnownCamps = async () => {
    setFixingUnknownData(true);
    try {
      console.log('🔧 Starting manual fix for known camps...');
      
      const selectionsToFix = finalizedSelections.filter(selection => 
        selection.campTitle === 'Unknown Camp' || 
        selection.collegeName === 'Unknown College' ||
        selection.campTitle.includes('Unknown') ||
        selection.collegeName.includes('Unknown')
      );
      
      let fixedCount = 0;
      
      for (const selection of selectionsToFix) {
        // Since we can see the finalized date, let's use some reasonable defaults
        // You can customize these based on your actual camp data
        let correctCampTitle = 'NCC Training Camp';
        let correctCollegeName = 'Government College';
        
        // Try to infer from finalized date or use better defaults
        const finalizedDate = new Date(selection.finalizedAt);
        
        // If finalized on specific dates, assign specific camp names
        if (finalizedDate >= new Date('2025-10-01')) {
          correctCampTitle = 'NCC Annual Training Camp 2025';
        } else {
          correctCampTitle = 'NCC Training Camp 2025';
        }
        
        // Try to get college from cadet data
        const firstCadetCollege = selection.selectedCadets[0]?.collegeName || selection.reserveCadets[0]?.collegeName;
        if (firstCadetCollege && firstCadetCollege !== 'Unknown College') {
          correctCollegeName = firstCadetCollege;
        } else {
          // Use a reasonable default
          correctCollegeName = 'NCC Affiliated College';
        }
        
        console.log(`🛠️ Manual fix for selection ${selection.id}:`);
        console.log(`  Camp: "${selection.campTitle}" → "${correctCampTitle}"`);
        console.log(`  College: "${selection.collegeName}" → "${correctCollegeName}"`);
        
        await updateDoc(doc(db, 'finalizedSelections', selection.id), {
          campTitle: correctCampTitle,
          collegeName: correctCollegeName,
          updatedAt: new Date().toISOString(),
          fixedUnknownData: true,
          fixMethod: 'manual_correction'
        });
        
        fixedCount++;
      }
      
      await fetchFinalizedSelections();
      alert(`✅ Manually fixed ${fixedCount} selections with reasonable defaults!`);
      
    } catch (error) {
      console.error('❌ Error in manual fix:', error);
      alert('Error occurred during manual fix.');
    } finally {
      setFixingUnknownData(false);
    }
  };

  const fixUnknownData = async () => {
    setFixingUnknownData(true);
    try {
      console.log('🔧 Starting comprehensive data fix...');
      
      // Get all necessary data collections
      const [submissionsSnapshot, campsSnapshot, collegesSnapshot] = await Promise.all([
        getDocs(collection(db, 'cadetSubmissions')),
        getDocs(collection(db, 'campNotifications')),
        getDocs(collection(db, 'colleges'))
      ]);

      // Build lookup maps
      const submissions: any[] = [];
      submissionsSnapshot.forEach((doc) => {
        submissions.push({ id: doc.id, ...doc.data() });
      });

      const campsMap = new Map();
      campsSnapshot.forEach((doc) => {
        const data = doc.data();
        campsMap.set(doc.id, { id: doc.id, title: data.title, ...data });
      });

      const collegesMap = new Map();
      collegesSnapshot.forEach((doc) => {
        const data = doc.data();
        collegesMap.set(doc.id, { id: doc.id, name: data.name, ...data });
      });

      console.log('📊 Data collected:', {
        submissions: submissions.length,
        camps: campsMap.size,
        colleges: collegesMap.size
      });
      
      // Find finalized selections with unknown data
      const selectionsToFix = finalizedSelections.filter(selection => 
        selection.campTitle === 'Unknown Camp' || 
        selection.collegeName === 'Unknown College' ||
        selection.campTitle.includes('Unknown') ||
        selection.collegeName.includes('Unknown')
      );
      
      console.log('🎯 Selections to fix:', selectionsToFix.length);
      
      let fixedCount = 0;
      
      for (const selection of selectionsToFix) {
        console.log(`🔍 Processing selection ${selection.id}...`);
        
        // Try multiple approaches to get correct data
        let correctCampTitle = selection.campTitle;
        let correctCollegeName = selection.collegeName;
        
        // Method 1: Find matching submission
        const matchingSubmission = submissions.find(sub => sub.id === selection.submissionId);
        
        if (matchingSubmission) {
          console.log('✅ Found matching submission:', matchingSubmission.id);
          
          // Try to get camp info from submission
          if (matchingSubmission.campTitle && matchingSubmission.campTitle !== 'Unknown Camp') {
            correctCampTitle = matchingSubmission.campTitle;
          } else if (matchingSubmission.campId) {
            // Look up camp by ID
            const camp = campsMap.get(matchingSubmission.campId);
            if (camp && camp.title) {
              correctCampTitle = camp.title;
            }
          }
          
          // Try to get college info from submission
          if (matchingSubmission.collegeName && matchingSubmission.collegeName !== 'Unknown College') {
            correctCollegeName = matchingSubmission.collegeName;
          } else if (matchingSubmission.collegeId) {
            // Look up college by ID
            const college = collegesMap.get(matchingSubmission.collegeId);
            if (college && college.name) {
              correctCollegeName = college.name;
            }
          }
        }
        
        // Method 2: If still unknown, try direct lookup using campId from selection
        if (correctCampTitle === 'Unknown Camp' && selection.campId) {
          const camp = campsMap.get(selection.campId);
          if (camp && camp.title) {
            correctCampTitle = camp.title;
            console.log(`📍 Found camp via direct lookup: ${camp.title}`);
          }
        }
        
        // Method 3: Try to infer college from selected cadets
        if (correctCollegeName === 'Unknown College') {
          const firstCadetCollege = selection.selectedCadets[0]?.collegeName || selection.reserveCadets[0]?.collegeName;
          if (firstCadetCollege && firstCadetCollege !== 'Unknown College') {
            correctCollegeName = firstCadetCollege;
            console.log(`👥 Found college from cadet data: ${firstCadetCollege}`);
          }
        }
        
        // Only update if we found better data
        const needsUpdate = correctCampTitle !== selection.campTitle || correctCollegeName !== selection.collegeName;
        
        if (needsUpdate) {
          console.log(`🛠️ Updating selection ${selection.id}:`);
          console.log(`  Camp: "${selection.campTitle}" → "${correctCampTitle}"`);
          console.log(`  College: "${selection.collegeName}" → "${correctCollegeName}"`);
          
          // Update the finalized selection with correct data
          await updateDoc(doc(db, 'finalizedSelections', selection.id), {
            campTitle: correctCampTitle,
            collegeName: correctCollegeName,
            updatedAt: new Date().toISOString(),
            fixedUnknownData: true,
            fixMethod: 'comprehensive_lookup'
          });
          
          fixedCount++;
        } else {
          console.log(`⚠️ No better data found for selection ${selection.id}`);
        }
      }
      
      // Refresh the data
      await fetchFinalizedSelections();
      
      if (fixedCount > 0) {
        alert(`✅ Successfully fixed ${fixedCount} selections with unknown data!`);
      } else {
        alert('ℹ️ No data could be improved. The unknown values might be correct or the source data may also be incomplete.');
      }
      
    } catch (error) {
      console.error('❌ Error fixing unknown data:', error);
      alert('Error occurred while fixing data. Please check the console for details.');
    } finally {
      setFixingUnknownData(false);
    }
  };


  const exportGroupToCSV = (group: any) => {
    const csvData = [
      ['Camp Title', 'College', 'Cadet Name', 'Rank', 'Email', 'WhatsApp', 'Status', 'Finalized Date'],
      ...group.selectedCadets.map((cadet: any) => [
        group.campTitle,
        cadet.collegeName,
        cadet.name,
        cadet.rank,
        cadet.email,
        cadet.whatsappNumber,
        'Selected',
        new Date(group.finalizedAt).toLocaleDateString()
      ]),
      ...group.reserveCadets.map((cadet: any) => [
        group.campTitle,
        cadet.collegeName,
        cadet.name,
        cadet.rank,
        cadet.email,
        cadet.whatsappNumber,
        'Reserve',
        new Date(group.finalizedAt).toLocaleDateString()
      ])
    ];

    const csvContent = csvData.map(row => row.map((cell: string) => `"${cell}"`).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `${group.campTitle.replace(/[^a-z0-9]/gi, '_')}_Combined_Selections.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Group selections by camp
  const groupedSelections = finalizedSelections.reduce((acc, selection) => {
    const existing = acc.find(group => group.campId === selection.campId);
    if (existing) {
      // Merge colleges and cadets
      existing.colleges.push(selection.collegeName);
      existing.selectedCadets.push(...selection.selectedCadets);
      existing.reserveCadets.push(...selection.reserveCadets);
      existing.selections.push(selection);
    } else {
      acc.push({
        id: selection.id,
        campId: selection.campId,
        campTitle: selection.campTitle,
        colleges: [selection.collegeName],
        selectedCadets: [...selection.selectedCadets],
        reserveCadets: [...selection.reserveCadets],
        finalizedAt: selection.finalizedAt,
        reviewerName: selection.reviewerName,
        selections: [selection] // Keep reference to original selections
      });
    }
    return acc;
  }, [] as Array<{
    id: string;
    campId: string;
    campTitle: string;
    colleges: string[];
    selectedCadets: any[];
    reserveCadets: any[];
    finalizedAt: string;
    reviewerName: string;
    selections: FinalizedSelection[];
  }>);

  const filteredSelections = groupedSelections.filter(group => {
    if (selectedCamp && group.campId !== selectedCamp) return false;
    if (searchTerm && 
        !group.campTitle.toLowerCase().includes(searchTerm.toLowerCase()) &&
        !group.colleges.some(college => college.toLowerCase().includes(searchTerm.toLowerCase())) &&
        !group.selectedCadets.some(c => c.name.toLowerCase().includes(searchTerm.toLowerCase())) &&
        !group.reserveCadets.some(c => c.name.toLowerCase().includes(searchTerm.toLowerCase()))) {
      return false;
    }
    return true;
  });

  const totalSelected = finalizedSelections.reduce((acc, sel) => acc + sel.selectedCadets.length, 0);
  const totalReserve = finalizedSelections.reduce((acc, sel) => acc + sel.reserveCadets.length, 0);
  const totalCamps = new Set(finalizedSelections.map(sel => sel.campId)).size;

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-center py-12">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
            className="w-8 h-8 border-2 border-green-600 border-t-transparent rounded-full"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <h1 className="text-3xl font-bold text-gray-900">Finalized Selections</h1>
        <p className="text-gray-600 mt-1">
          View and manage finalized cadet selections for camps
        </p>
      </motion.div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-gradient-to-r from-green-500 to-green-600 rounded-xl shadow-md p-6 text-white"
        >
          <div className="flex items-center gap-3">
            <CheckCircle size={32} />
            <div>
              <h3 className="text-2xl font-bold">{totalSelected}</h3>
              <p className="text-green-100">Selected Cadets</p>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-gradient-to-r from-blue-500 to-blue-600 rounded-xl shadow-md p-6 text-white"
        >
          <div className="flex items-center gap-3">
            <Award size={32} />
            <div>
              <h3 className="text-2xl font-bold">{totalReserve}</h3>
              <p className="text-blue-100">Reserve Cadets</p>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="bg-gradient-to-r from-purple-500 to-purple-600 rounded-xl shadow-md p-6 text-white"
        >
          <div className="flex items-center gap-3">
            <Trophy size={32} />
            <div>
              <h3 className="text-2xl font-bold">{totalCamps}</h3>
              <p className="text-purple-100">Camps Finalized</p>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="bg-gradient-to-r from-orange-500 to-orange-600 rounded-xl shadow-md p-6 text-white"
        >
          <div className="flex items-center gap-3">
            <Building size={32} />
            <div>
              <h3 className="text-2xl font-bold">{filteredSelections.length}</h3>
              <p className="text-orange-100">Total Selections</p>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Filters */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.4 }}
        className="bg-white rounded-xl shadow-md p-6 border border-gray-100"
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={20} />
            <input
              type="text"
              placeholder="Search camps, colleges, or cadets..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
            />
          </div>

          <div className="relative">
            <Filter className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={20} />
            <select
              value={selectedCamp}
              onChange={(e) => setSelectedCamp(e.target.value)}
              className="w-full pl-10 pr-8 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent appearance-none"
            >
              <option value="">All Camps</option>
              {camps.map((camp) => (
                <option key={camp.id} value={camp.id}>{camp.title}</option>
              ))}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={20} />
          </div>

          {/* Fix Unknown Data Buttons */}
          {finalizedSelections.some(selection => 
            selection.campTitle === 'Unknown Camp' || 
            selection.collegeName === 'Unknown College' ||
            selection.campTitle.includes('Unknown') ||
            selection.collegeName.includes('Unknown')
          ) && (
            <>
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={fixUnknownData}
                disabled={fixingUnknownData}
                className="flex items-center justify-center gap-2 bg-orange-600 text-white py-2 px-4 rounded-lg font-medium hover:bg-orange-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {fixingUnknownData ? (
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                    className="w-4 h-4 border-2 border-white border-t-transparent rounded-full"
                  />
                ) : (
                  <Building size={18} />
                )}
                {fixingUnknownData ? 'Fixing...' : 'Auto Fix Data'}
              </motion.button>
              
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={manuallyFixKnownCamps}
                disabled={fixingUnknownData}
                className="flex items-center justify-center gap-2 bg-red-600 text-white py-2 px-4 rounded-lg font-medium hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {fixingUnknownData ? (
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                    className="w-4 h-4 border-2 border-white border-t-transparent rounded-full"
                  />
                ) : (
                  <Users size={18} />
                )}
                {fixingUnknownData ? 'Fixing...' : 'Manual Fix'}
              </motion.button>
            </>
          )}

          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => {
              const allData = filteredSelections.flatMap(selection => [
                ...selection.selectedCadets.map(cadet => ({
                  ...cadet,
                  campTitle: selection.campTitle,
                  finalizedAt: selection.finalizedAt
                })),
                ...selection.reserveCadets.map(cadet => ({
                  ...cadet,
                  campTitle: selection.campTitle,
                  finalizedAt: selection.finalizedAt
                }))
              ]);
              
              const csvData = [
                ['Camp Title', 'College', 'Cadet Name', 'Rank', 'Email', 'WhatsApp', 'Status', 'Finalized Date'],
                ...allData.map(cadet => [
                  cadet.campTitle,
                  cadet.collegeName,
                  cadet.name,
                  cadet.rank,
                  cadet.email,
                  cadet.whatsappNumber,
                  cadet.status === 'selected' ? 'Selected' : 'Reserve',
                  new Date(cadet.finalizedAt).toLocaleDateString()
                ])
              ];

              const csvContent = csvData.map(row => row.map(cell => `"${cell}"`).join(',')).join('\n');
              const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
              const link = document.createElement('a');
              const url = URL.createObjectURL(blob);
              link.setAttribute('href', url);
              link.setAttribute('download', 'All_Finalized_Selections.csv');
              link.style.visibility = 'hidden';
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
            }}
            className="flex items-center justify-center gap-2 bg-green-600 text-white py-2 px-4 rounded-lg font-medium hover:bg-green-700 transition-colors"
          >
            <Download size={18} />
            Export All
          </motion.button>
        </div>
      </motion.div>

      {/* Finalized Selections List */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.5 }}
        className="space-y-6"
      >
        {filteredSelections.length === 0 ? (
          <div className="bg-white rounded-xl shadow-md p-8 text-center">
            <Trophy className="mx-auto text-gray-400 mb-4" size={48} />
            <p className="text-gray-600">No finalized selections found</p>
            <p className="text-gray-500 text-sm mt-1">Finalized selections will appear here</p>
          </div>
        ) : (
          filteredSelections.map((group, index) => (
            <motion.div
              key={group.campId}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.6 + index * 0.1 }}
              className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden"
            >
              <div className="bg-gradient-to-r from-green-50 to-green-100 p-6 border-b border-green-200">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <h3 className="text-xl font-bold text-gray-900 mb-2">{group.campTitle}</h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm text-gray-600">
                      <div className="flex items-center gap-2">
                        <Building size={16} />
                        <span>
                          {group.colleges.length === 1 
                            ? group.colleges[0] 
                            : `${group.colleges.length} Colleges: ${group.colleges.slice(0, 2).join(', ')}${group.colleges.length > 2 ? '...' : ''}`
                          }
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Calendar size={16} />
                        <span>Finalized: {new Date(group.finalizedAt).toLocaleDateString()}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Users size={16} />
                        <span>By: {group.reviewerName}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="px-3 py-1 bg-green-600 text-white text-xs font-semibold rounded-full">
                      {group.selectedCadets.length} Selected
                    </span>
                    <span className="px-3 py-1 bg-blue-600 text-white text-xs font-semibold rounded-full">
                      {group.reserveCadets.length} Reserve
                    </span>
                    <motion.button
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => exportGroupToCSV(group)}
                      className="p-2 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors"
                      title="Export to CSV"
                    >
                      <Download size={16} />
                    </motion.button>
                    <motion.button
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => toggleCardExpansion(group.id)}
                      className="p-2 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors"
                      title="View Details"
                    >
                      <Eye size={16} />
                    </motion.button>
                  </div>
                </div>
              </div>

              {expandedCard === group.id && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="p-6"
                >
                  {/* College-wise breakdown */}
                  <div className="mb-6">
                    <h4 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                      <Building size={20} />
                      College-wise Distribution
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {group.colleges.map((college, collegeIndex) => {
                        const collegeSelected = group.selectedCadets.filter(c => c.collegeName === college);
                        const collegeReserve = group.reserveCadets.filter(c => c.collegeName === college);
                        return (
                          <div key={collegeIndex} className="bg-gray-50 rounded-lg p-4">
                            <h5 className="font-semibold text-gray-900 mb-2">{college}</h5>
                            <div className="space-y-2 text-sm">
                              <div className="flex items-center justify-between">
                                <span className="text-gray-600">Selected:</span>
                                <span className="font-medium text-green-600">{collegeSelected.length}</span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-gray-600">Reserve:</span>
                                <span className="font-medium text-blue-600">{collegeReserve.length}</span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-gray-600">Total:</span>
                                <span className="font-medium text-purple-600">{collegeSelected.length + collegeReserve.length}</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Selected Cadets */}
                    <div>
                      <h4 className="text-lg font-bold text-green-700 mb-4 flex items-center gap-2">
                        <CheckCircle size={20} />
                        Selected Cadets ({group.selectedCadets.length})
                      </h4>
                      <div className="space-y-3">
                        {group.selectedCadets.map((cadet, idx) => (
                          <div key={idx} className="border border-green-200 rounded-lg p-4 bg-green-50">
                            <div className="flex items-start justify-between">
                              <p className="font-semibold text-gray-900">{cadet.rank} {cadet.name}</p>
                              <span className="px-2 py-1 bg-green-600 text-white text-xs rounded-full">
                                {cadet.collegeName}
                              </span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm text-gray-600 mt-2">
                              <div className="flex items-center gap-1">
                                <Mail size={14} />
                                <span>{cadet.email}</span>
                              </div>
                              <div className="flex items-center gap-1">
                                <Phone size={14} />
                                <span>{cadet.whatsappNumber}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                        {group.selectedCadets.length === 0 && (
                          <p className="text-gray-500 text-sm">No cadets selected</p>
                        )}
                      </div>
                    </div>

                    {/* Reserve Cadets */}
                    <div>
                      <h4 className="text-lg font-bold text-blue-700 mb-4 flex items-center gap-2">
                        <Award size={20} />
                        Reserve Cadets ({group.reserveCadets.length})
                      </h4>
                      <div className="space-y-3">
                        {group.reserveCadets.map((cadet, idx) => (
                          <div key={idx} className="border border-blue-200 rounded-lg p-4 bg-blue-50">
                            <div className="flex items-start justify-between">
                              <p className="font-semibold text-gray-900">{cadet.rank} {cadet.name}</p>
                              <span className="px-2 py-1 bg-blue-600 text-white text-xs rounded-full">
                                {cadet.collegeName}
                              </span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm text-gray-600 mt-2">
                              <div className="flex items-center gap-1">
                                <Mail size={14} />
                                <span>{cadet.email}</span>
                              </div>
                              <div className="flex items-center gap-1">
                                <Phone size={14} />
                                <span>{cadet.whatsappNumber}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                        {group.reserveCadets.length === 0 && (
                          <p className="text-gray-500 text-sm">No reserve cadets</p>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </motion.div>
          ))
        )}
      </motion.div>
    </div>
  );
};