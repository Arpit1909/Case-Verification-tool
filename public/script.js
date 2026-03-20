// Define the 7 categories (NOW MATCHES STEP 1 PROMPT)
const VERIFICATION_CATEGORIES = {
    "911 Call": "has_911_call",
    "Bodycam": "has_bodycam",
    "CCTV": "has_cctv",
    "Investigation": "has_investigation",
    "Interview": "has_interview",
    "Dashcam": "has_dashcam",
    "Audio Call": "has_audio_call"
};

// Get DOM elements
const form = document.getElementById('verifyForm');
const fileInput = document.getElementById('videoFile');
const urlInput = document.getElementById('videoUrl');
const submitBtn = document.getElementById('submitBtn');
const approvedList = document.getElementById('approvedList');
const rejectedList = document.getElementById('rejectedList');
const noApproved = document.getElementById('noApproved');
const noRejected = document.getElementById('noRejected');

// Upload dropdown elements
const uploadVideoBtn = document.getElementById('uploadVideoBtn');
const uploadUrlBtn = document.getElementById('uploadUrlBtn');
const fileUploadSection = document.getElementById('fileUploadSection');
const urlUploadSection = document.getElementById('urlUploadSection');

// Tab navigation elements
const tabButtons = document.querySelectorAll('.tab-btn');
const tabContents = document.querySelectorAll('.tab-content');

const playerPanel = document.getElementById('player-panel');
const player = document.getElementById('player');
const ytFrame = document.getElementById('ytFrame');

// Legacy results panel
const resultsPanel = document.getElementById('results-panel');
const verificationList = document.getElementById('verificationList');
const finalStatus = document.getElementById('finalVerificationStatus');

// History elements
const historyContent = document.getElementById('historyContent');
const showHistoryBtn = document.getElementById('showHistoryBtn');
const historyToggleBtn = document.getElementById('historyToggleBtn');
const historyTabs = document.querySelectorAll('.history-tab-btn');
const historySearchInput = document.getElementById('historySearchInput');

// Triage elements
const triageList = document.getElementById('triageList');
const proceedBtn = document.getElementById('proceedBtn');

// State
let activeHistoryTab = 'story'; // 'story' or 'full'
let currentTriageJobs = []; // Stores job data after Step 1
let historySearchQuery = ''; // Current search query

// Global job storage
window.preCheckJobs = []; // For jobs that fail pre-check

const uploadModal = document.getElementById('uploadModal');
const uploadModalFilename = document.getElementById('uploadModalFilename');
const uploadModalBar = document.getElementById('uploadModalBar');
const uploadModalPercent = document.getElementById('uploadModalPercent');
const batchProgressModal = document.getElementById('batchProgressModal');
const batchModalTitle = document.getElementById('batchModalTitle');
const batchModalBar = document.getElementById('batchModalBar');
const batchModalPercent = document.getElementById('batchModalPercent');
const batchModalCurrentFile = document.getElementById('batchModalCurrentFile');
const batchModalStatus = document.getElementById('batchModalStatus');
const batchModalCount = document.getElementById('batchModalCount');

// Mini Checkpoints for Batch
const batchTriageStep = document.getElementById('batchTriageStep');
const batchAnalyzeStep = document.getElementById('batchAnalyzeStep');
const batchLinksStep = document.getElementById('batchLinksStep');
const batchCheckpoints = [batchTriageStep, batchAnalyzeStep, batchLinksStep];

// Test Mode Elements
const testBtn = document.getElementById('testBtn');
const testResultModal = document.getElementById('testResultModal');
const testModalBackdrop = document.getElementById('testModalBackdrop');
const testModalCloseBtn = document.getElementById('testModalCloseBtn');
const testResultJson = document.getElementById('testResultJson');

// Checkpoints are not in the provided HTML, so we'll check for them
const uploadCheckpoint1 = document.getElementById('uploadCheckpoint1');
const uploadCheckpoint2 = document.getElementById('uploadCheckpoint2');
const uploadCheckpoint3 = document.getElementById('uploadCheckpoint3');
const uploadCheckpoints = [uploadCheckpoint1, uploadCheckpoint2, uploadCheckpoint3];

// Details Modal Elements
const detailsModal = document.getElementById('detailsModal');
const modalBackdrop = document.getElementById('modalBackdrop');
const modalCloseBtn = document.getElementById('modalCloseBtn');

function resetUploadCheckpoints() {
    uploadCheckpoints.forEach(cp => {
        if (!cp) return;
        cp.classList.remove('active', 'completed');
    });
}

function setUploadCheckpoint(step, state) {
    const cp = uploadCheckpoints[step - 1];
    if (!cp) return;
    if (state === 'active') {
        cp.classList.add('active');
        cp.classList.remove('completed');
    } else if (state === 'completed') {
        cp.classList.add('completed');
        cp.classList.remove('active');
    } else {
        cp.classList.remove('active', 'completed');
    }
}

function showUploadModal(filename) {
    if (!uploadModal) return;
    resetUploadCheckpoints();
    setUploadCheckpoint(1, 'active');
    uploadModal.classList.remove('hidden');
    if (uploadModalFilename) uploadModalFilename.textContent = filename || 'Initializing...';
    if (uploadModalBar) {
        uploadModalBar.style.width = '0%';
        uploadModalBar.classList.remove('indeterminate');
    }
    // Initialize progress statistics
    if (uploadModalPercent) uploadModalPercent.textContent = '0%';
    // Initialize terminal log
    const terminal = document.getElementById('uploadModalCounts');
    if (terminal) {
        terminal.innerHTML = '<div class="log-entry">System ready. Waiting for data stream...</div>';
    }
}

function updateUploadModal(percent, loadedMB, totalMB, speed) {
    if (!uploadModal || uploadModal.classList.contains('hidden')) return;
    
    if (uploadModalFilename) uploadModalFilename.textContent = 'Uploading...';
    if (uploadModalBar) {
        uploadModalBar.style.width = `${percent}%`;
        uploadModalBar.classList.remove('indeterminate'); // Remove animation during upload
    }
    
    // Update upload statistics
    if (uploadModalPercent) uploadModalPercent.textContent = `${Math.round(percent)}%`;
}

/**
 * Updates the modal with analysis progress percentage
 * Replaces upload stats with analysis progress
 */
function updateAnalysisProgress(percent, statusText) {
    if (!uploadModal || uploadModal.classList.contains('hidden')) return;

    // 1. Update Main Progress Bar
    const bar = document.getElementById('uploadModalBar');
    const percentLabel = document.getElementById('uploadModalPercent');
    
    if (bar) bar.style.width = `${percent}%`;
    if (percentLabel) percentLabel.textContent = `${Math.round(percent)}%`;

    // 2. Update Sub-text (The Header "Initializing..." text)
    // This keeps the header clean and informative
    const statusLabel = document.getElementById('uploadModalFilename');
    if (statusLabel) {
        // Only update if it's a major status change, otherwise keep "Processing..."
        if (percent < 5) statusLabel.textContent = "Initializing Connection...";
        else if (percent < 20) statusLabel.textContent = "Processing Input Data...";
        else if (percent < 60) statusLabel.textContent = "Analyzing Video Content...";
        else if (percent < 90) statusLabel.textContent = "Cross-Referencing Intelligence...";
        else statusLabel.textContent = "Finalizing Report...";
    }

    // 3. Update the Log (The Cleaner Terminal)
    const terminal = document.getElementById('uploadModalCounts');
    if (terminal && statusText) {
        const div = document.createElement('div');
        div.className = 'log-entry';
        
        // Clean the text
        let cleanText = statusText.replace('[Notice]', '').trim();
        div.textContent = cleanText;
        
        terminal.appendChild(div);
        terminal.scrollTop = terminal.scrollHeight;
        
        // Keep log short (max 50 lines)
        if (terminal.children.length > 50) {
            terminal.removeChild(terminal.firstChild);
        }
    }
}

/**
 * Shows an indeterminate progress state while the server is working
 * @param {string} statusText
 * @param {object} options
 * @param {boolean} options.keepStatsHidden - when true, do not force stats section to show
 */
function showIndeterminateProgress(statusText, { keepStatsHidden = false } = {}) {
    if (!uploadModal || uploadModal.classList.contains('hidden')) return;

    if (uploadModalBar) {
        uploadModalBar.classList.add('indeterminate');
        uploadModalBar.style.width = '100%';
    }
    if (uploadModalPercent) uploadModalPercent.textContent = statusText || 'Processing...';
    
    // Update terminal log if status text provided
    if (statusText && !keepStatsHidden) {
        const terminal = document.getElementById('uploadModalCounts');
        if (terminal) {
            const line = document.createElement('div');
            line.className = 'log-entry';
            line.textContent = statusText;
            terminal.appendChild(line);
            terminal.scrollTop = terminal.scrollHeight;
        }
    }
}

function hideUploadModal() {
    if (!uploadModal) return;
    uploadModal.classList.add('hidden');
    setUploadCheckpoint(3, 'completed');
}

/**
 * Shows the new batch progress modal
 */
function showBatchModal() {
    if (!batchProgressModal) return;
    batchProgressModal.classList.remove('hidden');
    updateBatchProgress(0, 1, "Initializing...", "Please wait...", 0);
    
    // Reset mini-checkpoints
    batchCheckpoints.forEach(cp => {
        if (cp) cp.classList.remove('active', 'completed');
    });
}

/**
 * Hides the batch progress modal
 */
function hideBatchModal() {
    if (!batchProgressModal) return;
    batchProgressModal.classList.add('hidden');
}

/**
 * Updates the batch progress modal UI
 * @param {number} jobsCompleted - The number of jobs already finished.
 * @param {number} totalJobs - The total number of jobs.
 * @param {string} jobName - The name of the current job.
 * @param {string} status - The status text.
 * @param {number} currentJobNumber - The number of the job now running (e.g., "5" of 5).
 */
function updateBatchProgress(jobsCompleted, totalJobs, jobName, status, currentJobNumber) {
    if (!batchProgressModal || batchProgressModal.classList.contains('hidden')) return;

    // THIS IS THE FIX: Percentage is based on COMPLETED jobs
    const percent = totalJobs > 0 ? (jobsCompleted / totalJobs) * 100 : 0;
    const currentNum = currentJobNumber || jobsCompleted;

    if (batchModalTitle) batchModalTitle.textContent = `Processing Batch…`;
    
    // This text is now correct (e.g., "Video 5 of 5")
    if (batchModalCount) batchModalCount.textContent = `Video ${currentNum} of ${totalJobs}`;
    
    // This percentage is now correct (e.g., "80%" when starting 5 of 5)
    if (batchModalBar) batchModalBar.style.width = `${percent}%`;
    if (batchModalPercent) batchModalPercent.textContent = `${Math.round(percent)}%`;

    let displayName = jobName || '';
    if (displayName.length > 45) {
        displayName = "..." + displayName.slice(-42);
    }
    if (batchModalCurrentFile) batchModalCurrentFile.textContent = displayName || 'Initializing...';

    if (batchModalStatus) {
        if (status && (status.includes('Analyzing') || status.includes('Researching') || status.includes('Waiting') || status.includes('Starting'))) {
            batchModalStatus.textContent = status;
        }
    }

    // --- NEW LOGIC FOR MINI CHECKPOINTS ---
    // Checkpoints are now updated by video progress tracking, but we still handle status-based updates as fallback
    if (status) {
        if (status.includes('Starting job') || status.includes('Research & Triage') || status.includes('Triage')) {
            // Reset for new job - video progress will take over
            if (!isTrackingVideoProgress) {
                batchCheckpoints.forEach(cp => { if (cp) cp.classList.remove('active', 'completed'); });
                if (batchTriageStep) batchTriageStep.classList.add('active');
            }
        } else if (status.includes('Analyzing Clips') || status.includes('Step 3:')) {
            if (!isTrackingVideoProgress) {
                if (batchTriageStep) batchTriageStep.classList.add('completed');
                if (batchAnalyzeStep) batchAnalyzeStep.classList.add('active');
            }
        } else if (status.includes('Researching Case') || status.includes('Starting research') || status.includes('external links')) {
             // This is "Step 4: Research for Links"
            if (!isTrackingVideoProgress) {
                if (batchTriageStep) batchTriageStep.classList.add('completed');
                if (batchAnalyzeStep) batchAnalyzeStep.classList.add('completed');
                if (batchLinksStep) batchLinksStep.classList.add('active');
            }
        }
    }
}

/**
 * Updates batch checkpoints based on video playback progress
 * @param {number} progress - Video progress percentage (0-100)
 */
function updateBatchCheckpointsFromVideo(progress) {
    if (!batchProgressModal || batchProgressModal.classList.contains('hidden')) return;
    
    // Update checkpoints based on video progress
    // 0-33% = checkpoint 1, 33-66% = checkpoint 2, 66-100% = checkpoint 3
    if (progress < 33) {
        batchCheckpoints.forEach(cp => { if (cp) cp.classList.remove('active', 'completed'); });
        if (batchTriageStep) batchTriageStep.classList.add('active');
    } else if (progress < 66) {
        if (batchTriageStep) {
            batchTriageStep.classList.add('completed');
            batchTriageStep.classList.remove('active');
        }
        if (batchAnalyzeStep) {
            batchAnalyzeStep.classList.add('active');
            batchAnalyzeStep.classList.remove('completed');
        }
        if (batchLinksStep) batchLinksStep.classList.remove('active', 'completed');
    } else if (progress < 100) {
        if (batchTriageStep) {
            batchTriageStep.classList.add('completed');
            batchTriageStep.classList.remove('active');
        }
        if (batchAnalyzeStep) {
            batchAnalyzeStep.classList.add('completed');
            batchAnalyzeStep.classList.remove('active');
        }
        if (batchLinksStep) {
            batchLinksStep.classList.add('active');
            batchLinksStep.classList.remove('completed');
        }
    } else {
        // Video complete - all checkpoints done
        batchCheckpoints.forEach(cp => {
            if (cp) {
                cp.classList.add('completed');
                cp.classList.remove('active');
            }
        });
    }
}

/**
 * Converts a YouTube URL to an embeddable URL.
 */
function toYouTubeEmbed(url) {
    try {
        const u = new URL(url);
        const host = u.hostname.replace(/^www\./, '');
        if (host === 'youtube.com' || host === 'm.youtube.com') {
            const v = u.searchParams.get('v');
            if (v) return `https://www.youtube.com/embed/${v}`;
        }
        if (host === 'youtu.be') {
            const id = u.pathname.split('/').filter(Boolean)[0];
            if (id) return `https://www.youtube.com/embed/${id}`;
        }
    } catch {}
    return '';
}

/**
 * Shows the main video player with the appropriate source
 */
function showVideoPlayer(source, isYouTube = false) {
    const placeholder = playerPanel.querySelector('.player-placeholder');
    if (placeholder) placeholder.style.display = 'none';

    if (isYouTube) {
        if (!source) return;
        ytFrame.src = source;
        ytFrame.style.display = 'block';
        player.style.display = 'none';
        player.src = '';
        // Stop tracking for YouTube videos (can't access their time directly)
        stopVideoProgressTracking();
    } else {
        if (!source) return;
        // Stop previous tracking
        stopVideoProgressTracking();
        // Reset checkpoints when new video loads
        resetUploadCheckpoints();
        
        player.src = source;
        player.style.display = 'block';
        ytFrame.style.display = 'none';
        ytFrame.src = '';
        
        // Start tracking will be triggered by loadedmetadata event
    }
}

/**
 * Hides the main video player and shows placeholder
 */
function hideVideoPlayer() {
    const placeholder = playerPanel.querySelector('.player-placeholder');
    if (placeholder) placeholder.style.display = 'flex';
    player.style.display = 'none';
    ytFrame.style.display = 'none';
    player.src = '';
    ytFrame.src = '';
    // Stop tracking when video is hidden
    stopVideoProgressTracking();
    resetUploadCheckpoints();
}

// --- Upload Dropdown Menu Handlers ---
if (uploadVideoBtn) {
    uploadVideoBtn.addEventListener('click', () => {
        // Hide URL section if open
        if (urlUploadSection) urlUploadSection.classList.add('hidden');
        // Show file upload section
        if (fileUploadSection) {
            fileUploadSection.classList.remove('hidden');
            // Trigger file input click
            setTimeout(() => {
                if (fileInput) fileInput.click();
            }, 100);
        }
    });
}

if (uploadUrlBtn) {
    uploadUrlBtn.addEventListener('click', () => {
        // Hide file section if open
        if (fileUploadSection) fileUploadSection.classList.add('hidden');
        // Show URL input section
        if (urlUploadSection) {
            urlUploadSection.classList.remove('hidden');
            // Focus on textarea
            setTimeout(() => {
                if (urlInput) urlInput.focus();
            }, 100);
        }
    });
}

// --- CSV HANDLER LOGIC ---

const uploadCsvBtn = document.getElementById('uploadCsvBtn');
const csvUploadSection = document.getElementById('csvUploadSection');
const csvInput = document.getElementById('csvFile');
const exportCsvBtn = document.getElementById('exportCsvBtn');

// 1. Toggle CSV Section
if (uploadCsvBtn) {
    uploadCsvBtn.addEventListener('click', () => {
        if (fileUploadSection) fileUploadSection.classList.add('hidden');
        if (urlUploadSection) urlUploadSection.classList.add('hidden');
        if (csvUploadSection) csvUploadSection.classList.remove('hidden');
    });
}

// 2. Handle Close Button for CSV
document.addEventListener('click', (e) => {
    if (e.target.classList.contains('btn-close-section') && e.target.dataset.section === 'csv') {
        if (csvUploadSection) csvUploadSection.classList.add('hidden');
        if (csvInput) csvInput.value = '';
    }
});

// 3. Parse CSV and Create Jobs
if (csvInput) {
    csvInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const text = await file.text();
        const lines = text.split('\n');
        const jobs = [];
        let jobCounter = 0;

        lines.forEach(line => {
            // Simple CSV parse: assumes "Name,Link" format
            // For better robustness, consider regex parsing if names contain commas
            const parts = line.split(',');
            if (parts.length >= 2) {
                const caseName = parts[0].trim();
                const url = parts.slice(1).join(',').trim(); // Rejoin in case URL has commas

                if (url && url.startsWith('http')) {
                    jobs.push({
                        id: `job-csv-${Date.now()}-${jobCounter++}`,
                        type: 'url',
                        data: url,
                        name: caseName || url, // Display Name
                        caseNameHint: caseName, // Specific hint for backend
                        previewUrl: toYouTubeEmbed(url)
                    });
                }
            }
        });

        if (jobs.length > 0) {
            alert(`Loaded ${jobs.length} cases from CSV. Click 'Analyze Storylines' to begin.`);
            // Store these jobs globally or push to a queue logic
            // For this integration, we'll push them to the fileInput simulation or just run the batch
            
            // HACK: We can attach these directly to the form submit handler or 
            // override the standard job collection in the submit handler.
            window.csvJobs = jobs; // Temporary storage
            
            // Visual feedback
            const primaryText = csvUploadSection.querySelector('.file-input-primary');
            if (primaryText) primaryText.textContent = `${jobs.length} cases ready.`;
        }
    });
}

// 4. Export CSV Function
if (exportCsvBtn) {
    exportCsvBtn.addEventListener('click', () => {
        if (!currentTriageJobs || currentTriageJobs.length === 0) {
            alert('No analysis data to export.');
            return;
        }

        // Header
        let csvContent = "data:text/csv;charset=utf-8,Case Name,Link,Decision,Narrative Type,Storyline,Reason\n";

        currentTriageJobs.forEach(job => {
            const ai = job.aiData || {};
            
            // Escape quotes for CSV safety
            const clean = (text) => `"${(text || '').replace(/"/g, '""')}"`;

            const row = [
                clean(job.caseNameHint || job.name),
                clean(job.data),
                clean(ai.decision),
                clean(ai.narrative_type),
                clean(ai.storyline),
                clean(ai.reason)
            ].join(",");
            
            csvContent += row + "\n";
        });

        // Download Trigger
        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", `analysis_report_${Date.now()}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    });
}

// Close section buttons
document.addEventListener('click', (e) => {
    if (e.target.classList.contains('btn-close-section')) {
        const section = e.target.dataset.section;
        if (section === 'file' && fileUploadSection) {
            fileUploadSection.classList.add('hidden');
            if (fileInput) fileInput.value = '';
        } else if (section === 'url' && urlUploadSection) {
            urlUploadSection.classList.add('hidden');
            if (urlInput) urlInput.value = '';
        }
    }
});

// Video progress tracking
let videoProgressInterval = null;
let isTrackingVideoProgress = false;

/**
 * Updates checkpoints and progress bar based on video playback progress
 */
function updateVideoProgress() {
    if (!player || player.style.display === 'none' || !player.duration || isNaN(player.duration)) {
        return;
    }

    const currentTime = player.currentTime || 0;
    const duration = player.duration || 1;
    const progress = (currentTime / duration) * 100;

    // Check if batch modal is visible - update batch checkpoints
    if (batchProgressModal && !batchProgressModal.classList.contains('hidden')) {
        updateBatchCheckpointsFromVideo(progress);
    }

    // Update progress bar if upload modal is visible
    if (uploadModal && !uploadModal.classList.contains('hidden')) {
        const bar = document.getElementById('uploadModalBar');
        const percentLabel = document.getElementById('uploadModalPercent');
        
        if (bar) {
            bar.style.width = `${progress}%`;
            bar.classList.remove('indeterminate');
        }
        if (percentLabel) {
            percentLabel.textContent = `${Math.round(progress)}%`;
        }
    }

    // Update checkpoints based on video progress (for single video upload modal)
    // 0-33% = checkpoint 1, 33-66% = checkpoint 2, 66-100% = checkpoint 3
    if (uploadModal && !uploadModal.classList.contains('hidden')) {
        if (progress < 33) {
            setUploadCheckpoint(1, 'active');
            setUploadCheckpoint(2, 'inactive');
            setUploadCheckpoint(3, 'inactive');
        } else if (progress < 66) {
            setUploadCheckpoint(1, 'completed');
            setUploadCheckpoint(2, 'active');
            setUploadCheckpoint(3, 'inactive');
        } else if (progress < 100) {
            setUploadCheckpoint(1, 'completed');
            setUploadCheckpoint(2, 'completed');
            setUploadCheckpoint(3, 'active');
        } else {
            setUploadCheckpoint(1, 'completed');
            setUploadCheckpoint(2, 'completed');
            setUploadCheckpoint(3, 'completed');
        }
    }
}

/**
 * Starts tracking video progress
 */
function startVideoProgressTracking() {
    if (isTrackingVideoProgress) return;
    
    isTrackingVideoProgress = true;
    
    // Clear any existing interval
    if (videoProgressInterval) {
        clearInterval(videoProgressInterval);
    }
    
    // Update progress every 100ms for smooth updates
    videoProgressInterval = setInterval(() => {
        updateVideoProgress();
    }, 100);
}

/**
 * Stops tracking video progress
 */
function stopVideoProgressTracking() {
    isTrackingVideoProgress = false;
    if (videoProgressInterval) {
        clearInterval(videoProgressInterval);
        videoProgressInterval = null;
    }
}

// Event Listeners for main player
fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files[0]) {
        const file = fileInput.files[0];
        const fileURL = URL.createObjectURL(file);
        showVideoPlayer(fileURL, false);
        urlInput.value = '';
        // Hide URL section if file is selected
        if (urlUploadSection) urlUploadSection.classList.add('hidden');
    }
});

urlInput.addEventListener('input', () => {
    const firstUrl = urlInput.value.split('\n')[0].trim();
    const embedUrl = toYouTubeEmbed(firstUrl);
    if (embedUrl) {
        showVideoPlayer(embedUrl, true);
        fileInput.value = '';
        // Hide file section if URL is entered
        if (fileUploadSection) fileUploadSection.classList.add('hidden');
    } else {
        if (!fileInput.files[0]) hideVideoPlayer();
    }
});

// Add event listeners to video player for real-time progress tracking
if (player) {
    // Start tracking when video metadata is loaded
    player.addEventListener('loadedmetadata', () => {
        if (player.duration && !isNaN(player.duration)) {
            startVideoProgressTracking();
        }
    });

    // Update progress on timeupdate events (more efficient than interval)
    player.addEventListener('timeupdate', () => {
        updateVideoProgress();
    });

    // Stop tracking when video ends
    player.addEventListener('ended', () => {
        // Mark all checkpoints as completed when video ends
        setUploadCheckpoint(1, 'completed');
        setUploadCheckpoint(2, 'completed');
        setUploadCheckpoint(3, 'completed');
        
        // Update batch checkpoints if batch modal is visible
        if (batchProgressModal && !batchProgressModal.classList.contains('hidden')) {
            batchCheckpoints.forEach(cp => {
                if (cp) {
                    cp.classList.add('completed');
                    cp.classList.remove('active');
                }
            });
        }
        
        // Update progress to 100%
        if (uploadModal && !uploadModal.classList.contains('hidden')) {
            const bar = document.getElementById('uploadModalBar');
            const percentLabel = document.getElementById('uploadModalPercent');
            if (bar) bar.style.width = '100%';
            if (percentLabel) percentLabel.textContent = '100%';
        }
    });

    // Resume tracking when video plays
    player.addEventListener('play', () => {
        if (player.duration && !isNaN(player.duration)) {
            startVideoProgressTracking();
        }
    });
}


// ===================================
//
//        HISTORY SYSTEM (NEW)
//
// ===================================

/**
 * Saves a SINGLE VIDEO result to history
 */
function saveVideoToHistory(job, result, type) {
    const history = getHistory();
    
    // Extract AI data - handle both wrapped and direct responses
    let aiData;
    if (result && result.status === 'COMPLETE' && result.data) {
        // Wrapped response from analyzeVideo
        aiData = result.data;
    } else {
        // Direct AI data (from storyline_only or already extracted)
        aiData = result;
    }
    
    const historyType = type || 'full'; // 'story' or 'full'
    
    // Determine approval status based on type
    let isApproved = false;
    if (historyType === 'story') {
        // For storyline, PROCEED = approved
        isApproved = (aiData.decision === 'PROCEED');
    } else {
        // For full analysis, PASS = approved
        isApproved = (aiData.final_decision === 'PASS' || aiData.status === 'PASS');
    }

    const entry = {
        id: `${String(job.id)}-${historyType}`, // Unique ID per type
        date: new Date().toISOString(),
        videoSource: job.name,
        videoData: job.type === 'file' ? job.previewUrl : job.data,
        videoType: job.type,
        model: 'gemini-2.5-pro', // Default model
        type: historyType, // 'story' or 'full'
        
        isBatch: false,
        approved: isApproved,
        
        // Rich result data
        storyline: aiData.storyline || 'N/A',
        classification: aiData.classification || 'N/A',
        narrative_type: aiData.narrative_type || 'N/A',
        peaks: isApproved ? (aiData.peaks || []) : [],
        rejectionReason: !isApproved ? (aiData.reason || 'Unknown error') : null,
        research_findings: aiData.research_findings || null,
        decision: aiData.decision || aiData.final_decision || null,
        clips_found: aiData.clips_found || []
    };

    // Remove old entry if it exists (same id), then add new one
    const existingIndex = history.findIndex(e => e.id === entry.id);
    if (existingIndex > -1) {
        history.splice(existingIndex, 1);
    }

    history.unshift(entry);
    if (history.length > 50) history.pop(); // Keep last 50
    localStorage.setItem('verificationHistory', JSON.stringify(history));
    
    console.log('[History] Saved entry:', entry.videoSource, 'Type:', historyType, 'Approved:', isApproved);
    displayHistory(); // Refresh the sidebar
}

/**
 * Gets verification history from localStorage
 */
function getHistory() {
    try {
        const stored = localStorage.getItem('verificationHistory');
        return stored ? JSON.parse(stored) : [];
    } catch (error) {
        console.error('[History] Error reading history:', error);
        return [];
    }
}

/**
 * Deletes a history entry by ID
 */
function deleteHistoryEntry(entryId) {
    const history = getHistory();
    const filtered = history.filter(entry => String(entry.id) !== String(entryId));
    localStorage.setItem('verificationHistory', JSON.stringify(filtered));
    displayHistory();
}

/**
 * Edits the name of a history entry
 */
function editHistoryEntryName(entryId, entry) {
    const currentName = entry.videoSource || 'Unknown';
    const newName = prompt('Edit video name:', currentName);
    
    if (newName && newName.trim() && newName !== currentName) {
        const history = getHistory();
        const entryIndex = history.findIndex(e => String(e.id) === String(entryId));
        
        if (entryIndex > -1) {
            history[entryIndex].videoSource = newName.trim();
            localStorage.setItem('verificationHistory', JSON.stringify(history));
            displayHistory();
        }
    }
}

/**
 * Loads a history entry into the UI.
 * This now rebuilds the result in Tab 3.
 */
function loadHistoryEntry(entry) {
    console.log('[History] Loading entry:', entry);

    // 1. Clear all current results
    clearResultsLists();
    if (resultsPanel) resultsPanel.style.display = 'none'; // Hide legacy panel

    // 2. Load the video into the main player
    let videoLoaded = false;
    if (entry.videoType === 'youtube' && entry.videoData) {
        const embedUrl = toYouTubeEmbed(entry.videoData);
        if (embedUrl) {
            showVideoPlayer(embedUrl, true);
            videoLoaded = true;
        }
    } else if (entry.videoType === 'local' && entry.videoData) {
        // This will work for blob: URLs
        showVideoPlayer(entry.videoData, false);
        videoLoaded = true;
    }
    if (!videoLoaded) hideVideoPlayer();

    // 3. Rebuild the single result card in Tab 3
    if (entry.approved) {
        const totalClips = Object.keys(VERIFICATION_CATEGORIES).length;
        const passReason = `<strong>Clips Found:</strong> All ${totalClips} required clips found`;
        
        // UPDATE: Pass entry.classification AND entry.narrative_type as last arguments
        addVideoToApprovedList({ name: entry.videoSource }, entry.peaks, passReason, entry.research_findings, entry.classification, entry.narrative_type);
        
        updateResultsOverview(1, 0, entry.peaks.length > 0 ? totalClips : 0);
    } else {
        // UPDATE: Pass entry.classification AND entry.narrative_type as last arguments
        addVideoToRejectedList(
            { name: entry.videoSource }, 
            entry.rejectionReason, 
            entry.research_findings, 
            entry.storyline, 
            entry.classification, 
            entry.narrative_type
        );
        
        updateResultsOverview(0, 1, 0);
    }
    
    // 4. Switch to the results tab
    switchTab('results');
}

/**
 * Displays history in the history panel
 */
function displayHistory() {
    const history = getHistory();
    
    // Filter by active tab
    let filtered = history.filter(h => {
        if (activeHistoryTab === 'story') {
            return h.type === 'story';
        } else if (activeHistoryTab === 'full') {
            return h.type === 'full' || !h.type; // Include old entries without type
        }
        return true;
    });
    
    // Filter by search query if present
    if (historySearchQuery && historySearchQuery.trim()) {
        const query = historySearchQuery.toLowerCase().trim();
        filtered = filtered.filter(entry => {
            const videoSource = (entry.videoSource || '').toLowerCase();
            const storyline = (entry.storyline || '').toLowerCase();
            const classification = (entry.classification || '').toLowerCase();
            const reason = (entry.reason || '').toLowerCase();
            const status = entry.approved !== undefined 
                ? (entry.approved ? 'approved' : 'rejected')
                : (entry.isApproved ? 'approved' : 'rejected');
            
            return videoSource.includes(query) ||
                   storyline.includes(query) ||
                   classification.includes(query) ||
                   reason.includes(query) ||
                   status.includes(query);
        });
    }

    if (filtered.length === 0) {
        const emptyMessage = historySearchQuery && historySearchQuery.trim() 
            ? `No results found for "${historySearchQuery}"`
            : 'No History';
        historyContent.innerHTML = `
            <div class="history-empty">
                <div style="font-size: 2rem; opacity:0.3; margin-bottom:10px;">📂</div>
                <p>${emptyMessage}</p>
            </div>`;
        return;
    }

    historyContent.innerHTML = '<div class="history-section-header">LOGS</div>';
    filtered.forEach(entry => {
        historyContent.insertAdjacentHTML('beforeend', createHistoryItemHTML(entry));
    });

    // --- NEW LISTENERS FOR PILLS ---

    // 1. Handle "View/Load" Pill Clicks
    historyContent.querySelectorAll('.action-pill.view').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation(); // Don't trigger the row click

            const id = btn.dataset.id;
            const entry = getHistory().find(x => String(x.id) === id);
            
            if (entry) {
                if (entry.type === 'story') {
                    // Open the newly fixed Storyline Modal
                    showStorylineModal(entry.videoSource, entry);
                } else {
                    // Load the full report into the main tabs
                    loadHistoryEntry(entry);
                }
            }
        });
    });

    // 2. Handle 3-dot menu button clicks
    historyContent.querySelectorAll('.history-item-menu-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation(); // Don't trigger row click
            
            const dropdown = btn.nextElementSibling;
            const allDropdowns = historyContent.querySelectorAll('.history-item-menu-dropdown');
            
            // Close all other dropdowns
            allDropdowns.forEach(d => {
                if (d !== dropdown) d.classList.add('hidden');
            });
            
            // Toggle this dropdown
            dropdown.classList.toggle('hidden');
        });
    });

    // 3. Handle edit option in dropdown
    historyContent.querySelectorAll('.history-menu-item.edit').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const dropdown = btn.closest('.history-item-menu-dropdown');
            if (dropdown) dropdown.classList.add('hidden');
            
            const id = btn.dataset.id;
            const entry = getHistory().find(x => String(x.id) === id);
            if (entry) {
                editHistoryEntryName(id, entry);
            }
        });
    });

    // 4. Handle delete option in dropdown
    historyContent.querySelectorAll('.history-menu-item.delete').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const dropdown = btn.closest('.history-item-menu-dropdown');
            if (dropdown) dropdown.classList.add('hidden');
            
            if (confirm('Remove this analysis log?')) {
                deleteHistoryEntry(btn.dataset.id);
            }
        });
    });

    // Close dropdowns when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.history-item-menu-wrapper')) {
            historyContent.querySelectorAll('.history-item-menu-dropdown').forEach(d => {
                d.classList.add('hidden');
            });
        }
    });

    // 5. Main Row Click - Different behavior for storyline vs full analysis
    historyContent.querySelectorAll('.history-item').forEach(item => {
        item.addEventListener('click', (e) => {
            // Ignore clicks on buttons and menu
            if (e.target.closest('.action-pill')) return;
            if (e.target.closest('.history-item-menu-wrapper')) return;
            
            historyContent.querySelectorAll('.history-item').forEach(i => i.classList.remove('active'));
            item.classList.add('active');
            
            const id = item.dataset.entryId;
            const entry = getHistory().find(x => String(x.id) === id);
            
            if (entry) {
                // If it's a storyline entry, open the storyline modal
                if (entry.type === 'story') {
                    showStorylineModal(entry.videoSource, entry);
                } else {
                    // For full analysis, load the report
                    loadHistoryEntry(entry);
                }
            }
        });
    });
}

/**
 * Creates HTML for a history item
 */
/**
 * Creates HTML for a history item
 */
function createHistoryItemHTML(entry) {
    const date = new Date(entry.date);
    const dateStr = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

    // 💡 NEW LOGIC: Use Case Name first, fall back to Video Source
    let displayName = entry.case_name || entry.videoSource || 'Unknown Case';
    if (displayName.length > 40) displayName = displayName.substring(0, 37) + '...';

    // Status badge (Approved/Rejected)
    const statusBadge = entry.approved !== undefined 
        ? `<span class="history-item-status-badge ${entry.approved ? 'approved' : 'rejected'}">${entry.approved ? 'Approved' : 'Rejected'}</span>`
        : '';

    // Decide which pill to show
    let viewBtn = '';
    if (entry.type !== 'story') {
        viewBtn = `<button class="action-pill view" data-id="${entry.id}" data-action="full" title="Load Report">📓</button>`;
    }

    return `
        <div class="history-item" data-entry-id="${entry.id}">
            <div class="history-item-header">
                <div class="history-item-content">
                    <div class="history-item-title-pill">${displayName}</div> 
                    <div class="history-item-meta">
                        <span class="history-item-date">${dateStr}</span>
                        ${statusBadge}
                    </div>
                </div>
                <div class="history-item-menu-wrapper">
                    <button class="history-item-menu-btn" data-id="${entry.id}" title="More options">⋮</button>
                    <div class="history-item-menu-dropdown hidden">
                        <button class="history-menu-item edit" data-id="${entry.id}" data-action="edit">
                            <span>✏️</span>
                            <span>Edit Name</span>
                        </button>
                        <button class="history-menu-item delete" data-id="${entry.id}" data-action="delete">
                            <span>🗑️</span>
                            <span>Delete</span>
                        </button>
                    </div>
                </div>
            </div>
            
            <div class="history-item-actions-row">
                ${viewBtn}
            </div>
        </div>
    `;
}

/**
 * Toggle history sidebar
 */
function toggleHistorySidebar() {
    const sidebar = document.getElementById('historySidebar');
    const appLayout = document.querySelector('.app-layout');
    if (sidebar) {
        sidebar.classList.toggle('collapsed');
        const isCollapsed = sidebar.classList.contains('collapsed');
        if (appLayout) appLayout.classList.toggle('sidebar-collapsed', isCollapsed);
        if (showHistoryBtn) showHistoryBtn.classList.toggle('hidden', !isCollapsed);
        localStorage.setItem('historySidebarCollapsed', isCollapsed.toString());
    }
}

/**
 * Initialize history sidebar state from localStorage
 */
function initializeHistorySidebar() {
    const sidebar = document.getElementById('historySidebar');
    const appLayout = document.querySelector('.app-layout');
    const savedState = localStorage.getItem('historySidebarCollapsed');
    if (sidebar && savedState === 'true') {
        sidebar.classList.add('collapsed');
        if (appLayout) appLayout.classList.add('sidebar-collapsed');
        if (showHistoryBtn) showHistoryBtn.classList.remove('hidden');
    } else {
        if (showHistoryBtn) showHistoryBtn.classList.add('hidden');
    }
}

/**
 * Initialize history display on page load
 */
window.addEventListener('DOMContentLoaded', () => {
    displayHistory();
    initializeHistorySidebar();

    if (historyToggleBtn) historyToggleBtn.addEventListener('click', toggleHistorySidebar);
    if (showHistoryBtn) showHistoryBtn.addEventListener('click', toggleHistorySidebar);
    
    // Search functionality
    if (historySearchInput) {
        historySearchInput.addEventListener('input', (e) => {
            historySearchQuery = e.target.value;
            displayHistory();
        });
        
        // Clear search on Escape key
        historySearchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                historySearchInput.value = '';
                historySearchQuery = '';
                displayHistory();
            }
        });
    }

    // History tab switching
    if (historyTabs && historyTabs.length > 0) {
        historyTabs.forEach(btn => {
            btn.addEventListener('click', () => {
                historyTabs.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                activeHistoryTab = btn.dataset.historyType;
                displayHistory();
            });
        });
    }

    // Initialize storyline modal event listeners
    const storylineModalBackdrop = document.getElementById('storylineModalBackdrop');
    const storylineModalCloseBtn = document.getElementById('storylineModalCloseBtn');

    if (storylineModalBackdrop) {
        storylineModalBackdrop.addEventListener('click', hideStorylineModal);
    }
    if (storylineModalCloseBtn) {
        storylineModalCloseBtn.addEventListener('click', hideStorylineModal);
    }

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.history-item-menu-wrapper')) {
            historyContent.querySelectorAll('.history-item-dropdown').forEach(d => d.classList.add('hidden'));
        }
    });
});

/**
 * Tab navigation functionality
 */
function switchTab(tabName) {
    tabButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tabName));
    tabContents.forEach(content => content.classList.toggle('active', content.id === `tab-${tabName}`));
}

tabButtons.forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// ===================================
//
//      CORE ANALYSIS PIPELINE
//
// ===================================

/**
 * This is the "Worker" function for COMPLETE ANALYSIS (Steps 1 & 2 combined).
 */
async function analyzeVideo(job, analysisMode = 'storyline', onProgressCallback = null, caseName = null) {
    return new Promise((resolve, reject) => {
        const formData = new FormData();
        if (job.type === 'file') {
            formData.append('video', job.data);
        } else {
            formData.append('url', job.data);
        }
        formData.append('model', 'gemini-2.5-pro'); // Default model
        formData.append('analysisMode', analysisMode);
        if (caseName) {
            formData.append('caseName', caseName);
        }

        const xhr = new XMLHttpRequest();
        const isBatchJob = typeof onProgressCallback === 'function';
        const isFile = job.type === 'file';

        xhr.open('POST', '/verify', true);
        let lastStreamLength = 0;

        if (!isBatchJob) {
            showUploadModal(job.name || (job.data && job.data.name) || 'Uploading…');
        }

        // Track analysis progress (persists across progress events)
        let analysisProgress = 0;
        let currentStep = 0; // 0 = waiting, 1 = triage, 2 = clips, 3 = research, 4 = final
        
        xhr.onprogress = () => {
            const currentText = xhr.responseText;
            const newText = currentText.substring(lastStreamLength);
            lastStreamLength = currentText.length;

            let simpleStatus = "";

            if (newText.includes('Waiting for video to be processed') || newText.includes('Downloading YouTube video') || newText.includes('Download complete')) {
                if (newText.includes('Downloading YouTube video')) {
                    simpleStatus = 'Downloading YouTube video...';
                } else if (newText.includes('Download complete')) {
                    simpleStatus = 'Download complete. Preparing analysis...';
                } else {
                    simpleStatus = 'Server is Processing Video...';
                }
                analysisProgress = 5; // Initial processing
                if (!isBatchJob) {
                    // This is the server-side "Process" step
                    setUploadCheckpoint(1, 'completed');
                    setUploadCheckpoint(2, 'active');
                    showIndeterminateProgress(simpleStatus);
                    if (uploadModalFilename) uploadModalFilename.textContent = simpleStatus;
                }
            } else if (newText.includes('Step 1:') || newText.includes('Research & Triage')) {
                simpleStatus = 'Analyzing Storyline...';
                currentStep = 1;
                analysisProgress = 10; // Step 1 starts at 10%
                if (!isBatchJob) {
                    // This is the "Analyze" step (Step 1: Research & Triage)
                    setUploadCheckpoint(2, 'completed');
                    setUploadCheckpoint(3, 'active');
                    updateAnalysisProgress(analysisProgress, simpleStatus);
                    if (uploadModalFilename) uploadModalFilename.textContent = simpleStatus;
                }
            } else if (newText.includes('Triage research OK') || newText.includes('Triage cache hit')) {
                // Step 1 progressing
                analysisProgress = Math.min(analysisProgress + 5, 20);
                if (!isBatchJob && currentStep === 1) {
                    updateAnalysisProgress(analysisProgress, 'Researching case details...');
                }
            } else if (newText.includes('Step 1 PASS') || newText.includes('Step 1 FAIL')) {
                // Step 1 complete
                analysisProgress = 20;
                if (!isBatchJob) {
                    updateAnalysisProgress(analysisProgress, 'Triage complete. Starting video analysis...');
                }
            } else if (newText.includes('Step 3:') || newText.includes('Analyzing clips')) {
                simpleStatus = 'Analyzing Clips...';
                currentStep = 2;
                analysisProgress = 25; // Step 3 starts at 25%
                if (!isBatchJob) {
                    updateAnalysisProgress(analysisProgress, simpleStatus);
                    if (uploadModalFilename) uploadModalFilename.textContent = simpleStatus;
                }
            } else if (newText.includes('FOUND:')) {
                // Clips being found - increment progress
                if (currentStep === 2 && analysisProgress < 60) {
                    analysisProgress = Math.min(analysisProgress + 3, 60);
                    if (!isBatchJob) {
                        // Count FOUND: in the entire response, not just newText
                        const allFound = currentText.match(/FOUND:/g);
                        const clipsFound = allFound ? allFound.length : 0;
                        updateAnalysisProgress(analysisProgress, `Found ${clipsFound} clip types...`);
                    }
                }
            } else if (newText.includes('Step 3 Complete')) {
                // Step 3 complete
                analysisProgress = 60;
                if (!isBatchJob) {
                    updateAnalysisProgress(analysisProgress, 'Video analysis complete. Researching external sources...');
                }
            } else if (newText.includes('Step 4:') || newText.includes('Starting research') || (newText.includes('Research') && newText.includes('for:'))) {
                simpleStatus = 'Researching Case...';
                currentStep = 3;
                analysisProgress = 65; // Step 4 starts at 65%
                if (!isBatchJob) {
                    updateAnalysisProgress(analysisProgress, simpleStatus);
                    if (uploadModalFilename) uploadModalFilename.textContent = simpleStatus;
                }
            } else if (newText.includes('Research OK') || newText.includes('Research cache hit')) {
                // Research progressing
                analysisProgress = Math.min(analysisProgress + 5, 85);
                if (!isBatchJob && currentStep === 3) {
                    updateAnalysisProgress(analysisProgress, 'Gathering external footage and articles...');
                }
            } else if (newText.includes('FINAL DECISION')) {
                // Final decision step
                currentStep = 4;
                analysisProgress = 90;
                if (!isBatchJob) {
                    updateAnalysisProgress(analysisProgress, 'Making final decision...');
                }
            } else if (newText.includes('Analysis complete') || newText.match(/\{[\s\S]*"final_decision"[\s\S]*\}/)) {
                // Analysis complete
                analysisProgress = 100;
                if (!isBatchJob) {
                    updateAnalysisProgress(analysisProgress, 'Analysis complete!');
                }
            }

            if (onProgressCallback && simpleStatus) {
                onProgressCallback(simpleStatus);
            }
        };

        if (isFile) {
            let lastLoaded = 0;
            let lastTime = Date.now();
            let smoothedSpeed = 0;
            
            if (!isBatchJob) {
                xhr.upload.addEventListener('progress', (e) => {
                    if (e.lengthComputable) {
                        const now = Date.now();
                        const timeDelta = (now - lastTime) / 1000;
                        
                        // Calculate real-time upload speed
                        if (timeDelta > 0.1) {
                            const bytesDelta = e.loaded - lastLoaded;
                            const instantSpeed = (bytesDelta / 1024 / 1024) / timeDelta;
                            smoothedSpeed = smoothedSpeed === 0 ? instantSpeed : (smoothedSpeed * 0.7 + instantSpeed * 0.3);
                            lastLoaded = e.loaded;
                            lastTime = now;
                        }
                        
                        // Calculate upload progress
                        const percentComplete = (e.loaded / e.total) * 100;
                        const loadedMB = e.loaded / 1024 / 1024;
                        const totalMB = e.total / 1024 / 1024;
                        const displaySpeed = smoothedSpeed > 0 ? smoothedSpeed : 0;
                        
                        // Update upload modal with real-time statistics
                        updateUploadModal(percentComplete, loadedMB, totalMB, displaySpeed);
                        
                        if (percentComplete >= 100) {
                            // Upload is complete - transition to server processing mode
                            setUploadCheckpoint(1, 'completed');
                            setUploadCheckpoint(2, 'active');
                            showIndeterminateProgress('Upload complete. Processing on server...');
                            if (uploadModalFilename) uploadModalFilename.textContent = 'Upload complete. Processing on server...';
                        }
                    } else {
                        // If length is not computable, still show that upload is in progress
                        if (uploadModalFilename) uploadModalFilename.textContent = 'Uploading...';
                    }
                });
            }
        } else {
             // For YouTube URLs, there is no "Upload" stage.
             // We wait for the "onprogress" event to tell us the state.
             if (!isBatchJob) {
                 // Immediately complete "Upload" step and move to "Process" for YouTube
                 setUploadCheckpoint(1, 'completed');
                 setUploadCheckpoint(2, 'active');
                 showIndeterminateProgress('Requesting YouTube video...', { keepStatsHidden: true });
                 if (uploadModalFilename) uploadModalFilename.textContent = 'Requesting YouTube video...';
             }
        }

        xhr.onload = () => {
            if (!isBatchJob) {
                setUploadCheckpoint(3, 'completed');
                if (uploadModalFilename) uploadModalFilename.textContent = 'Analysis Complete!';
                if (uploadModalBar) uploadModalBar.classList.remove('indeterminate');
                setTimeout(() => {
                    hideUploadModal(); 
                }, 1000);
            }

            if (xhr.status >= 200 && xhr.status < 300) {
                const fullResponse = xhr.responseText;
                try {
                    const jsonMatch = fullResponse.match(/\{[\s\S]*\}/);
                    if (!jsonMatch) throw new Error('No JSON object found in response.');
                    const aiData = JSON.parse(jsonMatch[0]);
                    resolve({ status: 'COMPLETE', data: aiData });
                } catch (e) {
                    if (!isBatchJob) {
                         if (uploadModalFilename) uploadModalFilename.textContent = 'Error: Invalid data from server.';
                         setTimeout(hideUploadModal, 3000);
                    }
                    reject(new Error('AI returned invalid data'));
                }
            } else {
                 if (!isBatchJob) {
                     if (uploadModalFilename) uploadModalFilename.textContent = `Error: ${xhr.status} ${xhr.statusText}`;
                     setTimeout(hideUploadModal, 3000);
                 }
                reject(new Error(`Server error: ${xhr.status} ${xhr.statusText}`));
            }
        };

        xhr.onerror = () => {
            if (!isBatchJob) {
                if (uploadModalFilename) uploadModalFilename.textContent = 'Error: Network request failed.';
                setTimeout(hideUploadModal, 3000);
            }
            reject(new Error('Network request failed.'));
        };

        xhr.send(formData);
    });
}


/**
 * Adds a video to the approved list
 * LOGIC: Hides "Straightforward", "Oversaturated", "Other". 
 * Only shows "Twisted" or "Disturbing".
 */
function addVideoToApprovedList(item, peaks = [], passReason, research = null, classification = null, narrativeType = null) {
    const videoName = item.name || item.videoSource;
    noApproved.style.display = 'none';
    const li = document.createElement('li');
    li.className = 'approved-video-item';

    // --- STRICT FILTER (Approved List) ---
    let tagsHtml = '<div class="classification-tags">';
    
    // 1. Show "Twisted"
    if (narrativeType === 'Twisted') {
        tagsHtml += `<span class="classification twisted">Twisted</span>`;
    }
    
    // 2. Show "Disturbing"
    if (classification === 'Disturbing') {
        tagsHtml += `<span class="classification disturbing">Disturbing</span>`;
    }

    // 3. Show "Survival"
    if (classification === 'Survival') {
        tagsHtml += `<span class="classification survival">Survival</span>`;
    }

    // 4. NEW: Mystery (Approved cases often fall here)
    if (classification === 'Mystery') {
        tagsHtml += `<span class="classification mystery">Mystery</span>`;
    }
    
    tagsHtml += '</div>';

    let peaksHtml = '';
    if (peaks && peaks.length > 0) {
        peaksHtml = '<div class="peak-moments"><strong>Peak Moments:</strong><ul>';
        peaks.forEach(peak => {
            peaksHtml += `<li>${peak.timestamp} - ${peak.description}</li>`;
        });
        peaksHtml += '</ul></div>';
    } else {
        peaksHtml = '<div class="peak-moments"><strong>Peak Moments:</strong><ul><li>No peak moments found.</li></ul></div>';
    }

    // Build research HTML
    let researchHTML = '';
    if (research) {
        researchHTML = `
            <div class="research-section">
                <strong>Case Name:</strong> ${research.case_name || 'Not Found'}
                ${(research.other_footage_links && research.other_footage_links.length > 0) ? `<strong class="research-subtitle">Other Footage:</strong><ul class="research-list">${research.other_footage_links.slice(0, 2).map(link => `<li><a href="${link.url}" target="_blank">${link.title}</a></li>`).join('')}</ul>` : ''}
                ${(research.other_channels && research.other_channels.length > 0) ? `<strong class="research-subtitle">Other Channels:</strong><ul class="research-list">${research.other_channels.slice(0, 2).map(link => `<li><a href="${link.url}" target="_blank">${link.title}</a></li>`).join('')}</ul>` : ''}
                ${(research.news_article_links && research.news_article_links.length > 0) ? `<strong class="research-subtitle">News Articles:</strong><ul class="research-list">${research.news_article_links.slice(0, 2).map(link => `<li><a href="${link.url}" target="_blank">${link.title}</a></li>`).join('')}</ul>` : ''}
            </div>
        `;
    }

    li.innerHTML = `
        <div class="video-name">${videoName}</div>
        ${tagsHtml}
        <div class="clips-found">${passReason}</div>
        ${researchHTML}
        ${peaksHtml}
    `;
    approvedList.appendChild(li);
}

/**
 * Adds a video to the rejected list
 * LOGIC: Shows ALL tags (Straightforward, Oversaturated, etc.)
 * so the user knows exactly why it was rejected.
 */
function addVideoToRejectedList(item, rejectionReason, research = null, storyline = null, classification = null, narrativeType = null) {
    const videoName = item.name || item.videoSource;
    noRejected.style.display = 'none';
    const li = document.createElement('li');
    li.className = 'rejected-video-item';

    // --- SHOW ALL TAGS (Rejected List) ---
    let tagsHtml = '<div class="classification-tags">';
    
    // 1. Narrative Type (Show everything: Twisted, Straightforward, Oversaturated)
    if (narrativeType) {
        let styleClass = 'other'; // Default grey
        
        if (narrativeType === 'Twisted') styleClass = 'twisted';
        else if (narrativeType === 'Straightforward') styleClass = 'straightforward';
        else if (narrativeType === 'Oversaturated') styleClass = 'oversaturated';
        
        tagsHtml += `<span class="classification ${styleClass}">${narrativeType}</span>`;
    }
    
    // 2. Classification (Show everything: Disturbing, Survival, Mystery, Other)
    if (classification) {
        let styleClass = 'other';
        if (classification === 'Disturbing') styleClass = 'disturbing';
        if (classification === 'Survival') styleClass = 'survival';
        if (classification === 'Mystery') styleClass = 'mystery';
        
        tagsHtml += `<span class="classification ${styleClass}">${classification}</span>`;
    }
    tagsHtml += '</div>';

    let storylineHTML = '';
    if (storyline) {
        storylineHTML = `
            <div class="storyline">
                <strong>Summary:</strong> ${storyline}
            </div>
        `;
    }

    let researchHTML = '';
    if (research) {
        researchHTML = `
            <div class="research-section">
                <strong>Case Name:</strong> ${research.case_name || 'Not Found'}
                ${(research.other_footage_links && research.other_footage_links.length > 0) ? `<strong class="research-subtitle">Other Footage:</strong><ul class="research-list">${research.other_footage_links.slice(0, 2).map(link => `<li><a href="${link.url}" target="_blank">${link.title}</a></li>`).join('')}</ul>` : ''}
                ${(research.other_channels && research.other_channels.length > 0) ? `<strong class="research-subtitle">Other Channels:</strong><ul class="research-list">${research.other_channels.slice(0, 2).map(link => `<li><a href="${link.url}" target="_blank">${link.title}</a></li>`).join('')}</ul>` : ''}
                ${(research.news_article_links && research.news_article_links.length > 0) ? `<strong class="research-subtitle">News Articles:</strong><ul class="research-list">${research.news_article_links.slice(0, 2).map(link => `<li><a href="${link.url}" target="_blank">${link.title}</a></li>`).join('')}</ul>` : ''}
            </div>
        `;
    }

    li.innerHTML = `
        <div class="video-name">${videoName}</div>
        ${tagsHtml}
        ${storylineHTML}
        <div class="rejection-reason">${rejectionReason}</div>
        ${researchHTML}
    `;
    rejectedList.appendChild(li);
}

/**
 * Clears both approved and rejected lists
 */
function clearResultsLists() {
    approvedList.innerHTML = '';
    rejectedList.innerHTML = '';
    noApproved.style.display = 'block';
    noRejected.style.display = 'block';
    updateResultsOverview(0, 0, 0);
}

function updateResultsOverview(approvedCount, rejectedCount, totalClips = 0) {
    const totalApproved = document.getElementById('total-approved-count');
    const totalRejected = document.getElementById('total-rejected-count');
    const totalClipsFound = document.getElementById('total-clips-found');
    const approvedBadge = document.getElementById('approved-badge');
    const rejectedBadge = document.getElementById('rejected-badge');

    if (totalApproved) totalApproved.textContent = approvedCount.toString();
    if (totalRejected) totalRejected.textContent = rejectedCount.toString();
    if (totalClipsFound) totalClipsFound.textContent = totalClips.toString();
    if (approvedBadge) approvedBadge.textContent = approvedCount.toString();
    if (rejectedBadge) rejectedBadge.textContent = rejectedCount.toString();
}

/**
 * Handles the form submission - Simplified Single-Call Pipeline
 */
// Simple log function for console output
function log(message) {
    console.log(message);
}

// --- 2. RENDER TRIAGE UI ---
function addTriageCard(job, aiData) {
    if (!triageList) return;
    
    // Remove empty state if present
    const emptyState = triageList.querySelector('.empty-state');
    if (emptyState) emptyState.remove();
    
    const isProceed = aiData.decision === 'PROCEED';
    const card = document.createElement('div');
    card.className = `triage-card ${isProceed ? 'selected' : ''}`; 
    card.dataset.id = job.id;
    
    const checked = isProceed ? 'checked' : '';

    // 1. Create the Case Name HTML
    const caseNameHtml = aiData.case_name 
        ? `<div style="font-weight: 800; color: var(--brand); margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1px solid var(--border); padding-bottom: 4px;">CASE: ${aiData.case_name}</div>` 
        : '';

    // 2. Inject it inside the 'triage-story' div
    card.innerHTML = `
        <div class="triage-header">
            <input type="checkbox" class="triage-checkbox" ${checked}>
            <div class="triage-title">${job.name}</div>
            <span class="triage-badge ${isProceed ? 'proceed' : 'reject'}">${aiData.decision || 'UNKNOWN'}</span>
        </div>
        
        <div class="triage-story">
            ${caseNameHtml} <strong>${aiData.narrative_type || 'N/A'}:</strong> ${aiData.storyline || 'No storyline available'}
        </div>
        
        <div class="triage-meta">
            Reason: ${aiData.reason ? (aiData.reason.length > 60 ? aiData.reason.substring(0, 60) + '...' : aiData.reason) : 'N/A'}
        </div>
        <button class="btn btn-secondary triage-view-storyline" style="margin-top: 8px; width: 100%;" data-job-id="${job.id}">
            View Full Storyline
        </button>
    `;
    
    // Store data for modal
    card.dataset.storyline = aiData.storyline || '';
    card.dataset.reason = aiData.reason || '';
    card.dataset.narrativeType = aiData.narrative_type || 'N/A';
    card.dataset.classification = aiData.classification || 'N/A';
    card.dataset.decision = aiData.decision || 'UNKNOWN';
    // Store case name in dataset too
    card.dataset.caseName = aiData.case_name || '';

    // ... (Rest of the event listeners remain the same) ...
    card.addEventListener('click', (e) => {
        if (e.target.type !== 'checkbox' && !e.target.classList.contains('triage-view-storyline')) {
            const cb = card.querySelector('.triage-checkbox');
            cb.checked = !cb.checked;
            card.classList.toggle('selected', cb.checked);
            updateProceedButton();
        }
    });

    const checkbox = card.querySelector('.triage-checkbox');
    checkbox.addEventListener('change', () => {
        card.classList.toggle('selected', checkbox.checked);
        updateProceedButton();
    });

    const viewStorylineBtn = card.querySelector('.triage-view-storyline');
    if (viewStorylineBtn) {
        viewStorylineBtn.addEventListener('click', (e) => {
            e.stopPropagation(); 
            // Pass the new case name to the modal
            showStorylineModal(aiData.case_name || job.name, aiData);
        });
    }

    triageList.appendChild(card);
    updateProceedButton();
}

function updateProceedButton() {
    if (!proceedBtn) return;
    const count = document.querySelectorAll('.triage-checkbox:checked').length;
    proceedBtn.textContent = `Proceed to Deep Analysis (${count})`;
    proceedBtn.disabled = count === 0;
}

// --- Storyline Modal Functions ---
function showStorylineModal(videoName, aiData) {
    const modal = document.getElementById('storylineModal');
    if (!modal) return;

    // ... (element selection remains) ...
    const videoNameEl = document.getElementById('storylineModalVideoName');
    const narrativeTypeEl = document.getElementById('storylineModalNarrativeType');
    const classificationEl = document.getElementById('storylineModalClassification');
    const decisionEl = document.getElementById('storylineModalDecision');
    const storylineEl = document.getElementById('storylineModalStoryline');
    const reasonEl = document.getElementById('storylineModalReason');
    const caseNameCardValue = document.getElementById('storylineModalCaseName'); // Assuming this ID is available
    
    // --- Display Logic ---
    if (caseNameCardValue) {
        // Set the dedicated Case Name Card value
        caseNameCardValue.textContent = aiData.case_name || 'N/A'; 
    }
    
    if (videoNameEl) {
        const displayName = videoName || 'Unknown Video';
        videoNameEl.textContent = displayName.length > 60 ? displayName.substring(0, 57) + '...' : displayName;
    }
    
    if (narrativeTypeEl) {
        narrativeTypeEl.textContent = aiData.narrative_type || 'N/A';
        narrativeTypeEl.className = '';
    }
    
    if (classificationEl) {
        const classification = aiData.classification || 'N/A';
        classificationEl.innerHTML = `<span class="classification ${classification.toLowerCase()}">${classification}</span>`;
    }
    
    if (decisionEl) {
        const decision = aiData.decision || 'UNKNOWN';
        const decisionClass = (decision === 'PROCEED') ? 'proceed' : 'reject';
        decisionEl.innerHTML = `<span class="triage-badge ${decisionClass}">${decision}</span>`;
    }
    
    if (storylineEl) {
        const storyline = aiData.storyline || 'No storyline available';
        // Add Case Name to the modal text itself (as requested)
        const caseNameHeader = aiData.case_name 
            ? `<h3 style="color: var(--brand); margin-top: 0;">CASE: ${aiData.case_name}</h3>` 
            : '';

        storylineEl.innerHTML = caseNameHeader + storyline;
    }

    if (reasonEl) {
        const reason = aiData.reason || 'N/A';
        reasonEl.textContent = reason;
    }

    // ... (rest of the modal element population, e.g., narrative type, decision)

    // Show modal
    modal.classList.remove('hidden');
}

function hideStorylineModal() {
    const modal = document.getElementById('storylineModal');
    if (modal) modal.classList.add('hidden');
}


// --- 3. PROCEED TO STEP 2 (Deep Analysis) ---
if (proceedBtn) {
    proceedBtn.addEventListener('click', async () => {
        const selectedIds = Array.from(document.querySelectorAll('.triage-checkbox:checked'))
                                 .map(cb => cb.closest('.triage-card').dataset.id);
        
        if (selectedIds.length === 0) return;

        proceedBtn.disabled = true;
        proceedBtn.textContent = 'Processing Deep Analysis...';
        
        // Clear previous final results
        if (approvedList) approvedList.innerHTML = ''; 
        if (rejectedList) rejectedList.innerHTML = '';
        clearResultsLists();

        let totalApproved = 0;
        let totalRejected = 0;
        let totalClips = 0;

        for (let id of selectedIds) {
            const job = currentTriageJobs.find(j => j.id === id);
            if (!job) continue;

            try {
                // Call Server: Mode = deep_analysis
                // Pass case name if available from Step 1
                const result = await analyzeVideo(job, 'deep_analysis', null, job.aiData?.recommended_search_query);
                
                if (result.status === 'COMPLETE' && result.data) {
                    const finalData = result.data;
                    
                    // Merge storyline data + footage data
                    const fullRecord = { ...job.aiData, ...finalData };
                    
                    // Render to Final Results Tab
                    if (finalData.final_decision === 'PASS') {
                        totalApproved++;
                        const totalClipsFound = Object.keys(VERIFICATION_CATEGORIES).length;
                        const passReason = finalData.reason || `All ${totalClipsFound} clips found or researched.`;
                        addVideoToApprovedList(job, finalData.peaks || [], passReason, finalData.research_findings, fullRecord.classification, fullRecord.narrative_type);
                        totalClips += totalClipsFound;
                    } else {
                        totalRejected++;
                        const reason = finalData.reason || 'Failed final verification';
                        
                        // Combine Case Name + Storyline
                        const casePrefix = fullRecord.case_name ? `[CASE: ${fullRecord.case_name}] ` : '';
                        const finalStoryline = casePrefix + fullRecord.storyline;

                        addVideoToRejectedList(
                            job, 
                            reason, 
                            finalData.research_findings, 
                            finalStoryline, // Passing the combined string here
                            fullRecord.classification, 
                            fullRecord.narrative_type
                        );
                    }
                    
                    // Save to Full Analysis History
                    saveVideoToHistory(job, fullRecord, 'full');
                }
            } catch (e) {
                console.error(e);
                totalRejected++;
                addVideoToRejectedList(job, `Analysis failed: ${e.message}`, null, 'Analysis error', null, null);
                saveVideoToHistory(job, { status: 'FAIL', reason: e.message }, 'error');
            }
        }

        proceedBtn.disabled = false;
        proceedBtn.textContent = 'Proceed to Deep Analysis';
        updateResultsOverview(totalApproved, totalRejected, totalClips);
        switchTab('results');
        displayHistory();
    });
}

// --- 1. INITIAL SUBMISSION (Step 1: Storyline Analysis) ---
form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitBtn.disabled) return;

    // Gather Jobs
    const jobs = [];
    let jobCounter = 0;
    
    // INSERT THIS BLOCK TO CHECK FOR CSV JOBS
    if (window.csvJobs && window.csvJobs.length > 0) {
        // Merge CSV jobs into the main job list
        window.csvJobs.forEach(j => jobs.push(j));
        window.csvJobs = null; // Clear after adding
    }
    
    if (fileInput.files && fileInput.files.length > 0) {
        const maxFiles = Math.min(fileInput.files.length, 50);
        for (let i = 0; i < maxFiles; i++) {
            const file = fileInput.files[i];
            const blobUrl = URL.createObjectURL(file);
            jobs.push({
                id: `job-${Date.now()}-${jobCounter++}`,
                type: 'file',
                data: file,
                name: file.name,
                previewUrl: blobUrl
            });
        }
    }
    
    if (urlInput.value.trim()) {
        urlInput.value.trim().split('\n').forEach(u => {
            if (u.trim()) {
                jobs.push({
                    id: `job-${Date.now()}-${jobCounter++}`,
                    type: 'url',
                    data: u.trim(),
                    name: u.trim(),
                    previewUrl: toYouTubeEmbed(u.trim())
                });
            }
        });
    }

    if (jobs.length === 0) {
        alert('Please select a file or enter a URL to test.');
        return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = `Analyzing Batch (0/${jobs.length})...`;
    
    currentTriageJobs = [];
    if (triageList) triageList.innerHTML = '';

    // 1. SHOW THE BATCH DASHBOARD
    showBatchModal(); 

    let completedCount = 0;

    // 2. PROCESS JOBS SEQUENTIALLY
    for (let i = 0; i < jobs.length; i++) {
        const job = jobs[i];
        const currentNum = i + 1;
        
        // Reset checkpoints for new video
        batchCheckpoints.forEach(cp => { if (cp) cp.classList.remove('active', 'completed'); });
        
        // Load video into player for progress tracking
        if (job.type === 'file' && job.previewUrl) {
            showVideoPlayer(job.previewUrl, false);
            // Auto-play video for batch analysis to track progress
            if (player) {
                player.addEventListener('loadedmetadata', () => {
                    // Auto-play when metadata is loaded
                    player.play().catch(err => {
                        console.log('Auto-play prevented:', err);
                        // If auto-play fails, user can manually play
                    });
                }, { once: true });
            }
        } else if (job.type === 'url' && job.previewUrl) {
            showVideoPlayer(job.previewUrl, true);
            // YouTube videos can't be tracked, so use status-based checkpoints
        }
        
        // Update status to "Starting"
        updateBatchProgress(completedCount, jobs.length, job.name, "Starting analysis...", currentNum);

        try {
            // PASS A CALLBACK FUNCTION! 
            // This tells analyzeVideo to NOT show the single popup, 
            // but instead update our Batch Modal.
            const result = await analyzeVideo(
                job, 
                'storyline_only', 
                (status) => updateBatchProgress(completedCount, jobs.length, job.name, status, currentNum), 
                job.caseNameHint // <--- PASS THE HINT HERE
            );
            
            if (result.status === 'COMPLETE' && result.data) {
                const aiData = result.data;
                job.aiData = aiData;
                currentTriageJobs.push(job);
                
                addTriageCard(job, aiData);
                saveVideoToHistory(job, aiData, 'story');
            }
        } catch (err) {
            console.error(err);
            // You might want to add a "Failed" card here so you know it failed
        }

        completedCount++;
        // Update status to "Complete" before moving to next
        updateBatchProgress(completedCount, jobs.length, job.name, "Analysis Complete", currentNum);
        submitBtn.textContent = `Analyzing Batch (${completedCount}/${jobs.length})...`;
        
        // Mark all checkpoints as completed when video analysis finishes
        batchCheckpoints.forEach(cp => {
            if (cp) {
                cp.classList.add('completed');
                cp.classList.remove('active');
            }
        });
    }

    // 3. FINISH
    hideBatchModal();
    submitBtn.disabled = false;
    submitBtn.textContent = 'Analyze Storylines';
    switchTab('triage');
    displayHistory();
});


// --- NEW: Details Modal Logic ---
if (detailsModal) {
    function openDetailsModal(job) {
        if (!job || !job.aiData) {
            console.error('No job data to display in modal');
            return;
        }
        
        const aiData = job.aiData;
        
        document.getElementById('modalTitle').textContent = job.name;
        
        const playerContainer = document.getElementById('modalVideoPlayer');
        if (job.type === 'file') {
            playerContainer.innerHTML = `<video src="${job.previewUrl}" controls playsinline></video>`;
        } else {
            playerContainer.innerHTML = `<iframe src="${job.previewUrl}" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
        }
        
        const classificationEl = document.getElementById('modalClassification');
        classificationEl.textContent = aiData.classification;
        classificationEl.className = `classification ${aiData.classification.toLowerCase()}`;
        
        document.getElementById('modalStoryline').textContent = aiData.storyline;
        
        const reasonEl = document.getElementById('modalReason');
        reasonEl.textContent = aiData.reason;
        if (aiData.decision === 'PASS') {
            reasonEl.style.color = 'var(--ok)';
        } else {
            reasonEl.style.color = 'var(--err)';
        }

        detailsModal.classList.remove('hidden');
    }

    function closeDetailsModal() {
        detailsModal.classList.add('hidden');
        document.getElementById('modalVideoPlayer').innerHTML = ''; // Stop video
    }

    // Global click listener for the "View Details" buttons
    document.addEventListener('click', (e) => {
        if (e.target.classList.contains('btn-details')) {
            const jobId = e.target.dataset.jobId;
            // Find in the pre-check list
            const job = window.preCheckJobs.find(j => j.id === jobId);
            
            if (job) {
                openDetailsModal(job);
            }
        }
    });

    modalCloseBtn.addEventListener('click', closeDetailsModal);
    modalBackdrop.addEventListener('click', closeDetailsModal);
}

// Test Storyline Filter Button Handler
if (testBtn) {
    testBtn.addEventListener('click', async () => {
        if (submitBtn.disabled) return;

        const jobs = [];
        let jobCounter = 0;

        // 1. Get the FIRST job (file or URL)
        if (fileInput.files && fileInput.files.length > 0) {
            const file = fileInput.files[0];
            const blobUrl = URL.createObjectURL(file);
            jobs.push({
                id: `job-${Date.now()}-${jobCounter++}`,
                type: 'file',
                data: file,
                name: file.name,
                previewUrl: blobUrl
            });
        } else if (urlInput.value.trim()) {
            const url = urlInput.value.trim().split('\n')[0].trim();
            if (url.length > 0) {
                jobs.push({
                    id: `job-${Date.now()}-${jobCounter++}`,
                    type: 'url',
                    data: url,
                    name: url,
                    previewUrl: toYouTubeEmbed(url)
                });
            }
        }

        if (jobs.length === 0) {
            alert('Please select a file or enter a URL to test.');
            return;
        }

        const job = jobs[0];
        log(`[Notice] Starting Storyline Test for: ${job.name}...\n`);

        // 2. Disable buttons and show a simple modal
        submitBtn.disabled = true;
        testBtn.disabled = true;
        showUploadModal(job.name);
        setUploadCheckpoint(1, 'completed'); // Skip upload
        setUploadCheckpoint(2, 'completed'); // Skip process
        setUploadCheckpoint(3, 'active');    // Show "Analyze"
        if (uploadModalFilename) uploadModalFilename.textContent = 'Testing Storyline Filter...';

        try {
            // 3. Call analyzeVideo with the new 'test_storyline' mode
            const result = await analyzeVideo(job, 'test_storyline', null);
            
            if (result.status === 'COMPLETE' && result.data) {
                // 4. Show the new Test Result Modal
                hideUploadModal();
                testResultJson.textContent = JSON.stringify(result.data, null, 2); // Pretty-print the JSON
                testResultModal.classList.remove('hidden');

                // --- NEW: SAVE TO HISTORY PERMANENTLY ---
                const aiData = result.data;
                
                // Determine status based on the Triage Decision ("PROCEED" = PASS, "REJECT" = FAIL)
                const isPass = aiData.decision === 'PROCEED';
                const status = isPass ? 'PASS' : 'FAIL';
                
                // Add a tag to the name so we know it was a Storyline Test in the history
                const historyJob = { ...job, name: `[Story Test] ${job.name}` };

                // Save it!
                saveVideoToHistory(historyJob, { ...aiData, status: status }, 'test_storyline');
                log(`[History] Saved storyline test result for: ${job.name}`);
                // ----------------------------------------
            } else {
                throw new Error(result.reason || 'Unknown analysis error');
            }
        } catch (error) {
            hideUploadModal();
            log(`[Error] Test failed: ${error.message}\n`);
            alert(`Test failed: ${error.message}`);
        } finally {
            submitBtn.disabled = false;
            testBtn.disabled = false;
        }
    });

    // Add listeners for the new modal
    if (testModalCloseBtn) {
        testModalCloseBtn.addEventListener('click', () => testResultModal.classList.add('hidden'));
    }
    if (testModalBackdrop) {
        testModalBackdrop.addEventListener('click', () => testResultModal.classList.add('hidden'));
    }
}
