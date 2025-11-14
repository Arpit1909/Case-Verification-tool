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
const modelSelect = document.getElementById('modelSelect');
const submitBtn = document.getElementById('submitBtn');
const approvedList = document.getElementById('approvedList');
const rejectedList = document.getElementById('rejectedList');
const noApproved = document.getElementById('noApproved');
const noRejected = document.getElementById('noRejected');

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

// Global job storage
window.preCheckJobs = []; // For jobs that fail pre-check

const uploadModal = document.getElementById('uploadModal');
const uploadModalFilename = document.getElementById('uploadModalFilename');
const uploadModalBar = document.getElementById('uploadModalBar');
const uploadModalPercent = document.getElementById('uploadModalPercent');
const uploadModalCounts = document.getElementById('uploadModalCounts');
const uploadModalRemaining = document.getElementById('uploadModalRemaining');
const uploadModalSpeed = document.getElementById('uploadModalSpeed');
const uploadModalStats = document.getElementById('uploadModalStats'); // <-- ADD THIS LINE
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
    if (uploadModalFilename) uploadModalFilename.textContent = filename || 'Preparing Upload…';
    if (uploadModalBar) {
        uploadModalBar.style.width = '0%';
        uploadModalBar.classList.remove('indeterminate'); // <-- NEW: Remove animation
    }
    if (uploadModalStats) uploadModalStats.style.display = 'grid'; // <-- NEW: Show stats
    // Initialize upload statistics with proper formatting
    if (uploadModalPercent) uploadModalPercent.textContent = '0%';
    if (uploadModalCounts) uploadModalCounts.textContent = '0.00 MB / 0.00 MB';
    if (uploadModalRemaining) uploadModalRemaining.textContent = 'Remaining: 0.00 MB';
    if (uploadModalSpeed) uploadModalSpeed.textContent = 'Speed: 0.00 MB/s';
}

function updateUploadModal(percent, loadedMB, totalMB, speed) {
    if (!uploadModal || uploadModal.classList.contains('hidden')) return;
    
    // Ensure stats are visible during upload
    if (uploadModalStats) uploadModalStats.style.display = 'grid';
    
    if (uploadModalFilename) uploadModalFilename.textContent = 'Uploading...';
    if (uploadModalBar) {
        uploadModalBar.style.width = `${percent}%`;
        uploadModalBar.classList.remove('indeterminate'); // Remove animation during upload
    }
    
    // Update all upload statistics in real-time
    if (uploadModalPercent) uploadModalPercent.textContent = `${Math.round(percent)}%`;
    if (uploadModalCounts) uploadModalCounts.textContent = `${loadedMB.toFixed(2)} MB / ${totalMB.toFixed(2)} MB`;
    
    const remaining = Math.max(totalMB - loadedMB, 0);
    if (uploadModalRemaining) uploadModalRemaining.textContent = `Remaining: ${remaining.toFixed(2)} MB`;
    
    // Show real-time upload speed
    if (uploadModalSpeed) {
        if (speed > 0) {
            uploadModalSpeed.textContent = `Speed: ${speed.toFixed(2)} MB/s`;
        } else {
            uploadModalSpeed.textContent = `Speed: Calculating...`;
        }
    }
}

/**
 * Updates the modal with analysis progress percentage
 * Replaces upload stats with analysis progress
 */
function updateAnalysisProgress(percent, statusText) {
    if (!uploadModal || uploadModal.classList.contains('hidden')) return;
    
    // Update progress bar with actual percentage
    if (uploadModalBar) {
        uploadModalBar.style.width = `${percent}%`;
        uploadModalBar.classList.remove('indeterminate'); // Remove animation, use actual percentage
    }
    
    // Replace upload stats with analysis progress
    if (uploadModalPercent) uploadModalPercent.textContent = `${Math.round(percent)}%`;
    if (uploadModalCounts) uploadModalCounts.textContent = statusText || 'Analyzing...';
    if (uploadModalRemaining) uploadModalRemaining.textContent = `Progress: ${Math.round(percent)}%`;
    if (uploadModalSpeed) uploadModalSpeed.textContent = `Analysis in progress...`;
    
    // Keep stats visible during analysis
    if (uploadModalStats) uploadModalStats.style.display = 'grid';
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

    if (batchModalTitle) batchModalTitle.textContent = `⚡ Processing Batch…`;
    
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
    if (status) {
        if (status.includes('Starting job') || status.includes('Research & Triage') || status.includes('Triage')) {
            // Reset for new job
            batchCheckpoints.forEach(cp => { if (cp) cp.classList.remove('active', 'completed'); });
            if (batchTriageStep) batchTriageStep.classList.add('active');
        } else if (status.includes('Analyzing Clips') || status.includes('Step 3:')) {
            if (batchTriageStep) batchTriageStep.classList.add('completed');
            if (batchAnalyzeStep) batchAnalyzeStep.classList.add('active');
        } else if (status.includes('Researching Case') || status.includes('Starting research') || status.includes('external links')) {
             // This is "Step 4: Research for Links"
            if (batchTriageStep) batchTriageStep.classList.add('completed');
            if (batchAnalyzeStep) batchAnalyzeStep.classList.add('completed');
            if (batchLinksStep) batchLinksStep.classList.add('active');
        }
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
    } else {
        if (!source) return;
        player.src = source;
        player.style.display = 'block';
        ytFrame.style.display = 'none';
        ytFrame.src = '';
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
}

// Event Listeners for main player
fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files[0]) {
        const file = fileInput.files[0];
        const fileURL = URL.createObjectURL(file);
        showVideoPlayer(fileURL, false);
        urlInput.value = '';
    }
});

urlInput.addEventListener('input', () => {
    const firstUrl = urlInput.value.split('\n')[0].trim();
    const embedUrl = toYouTubeEmbed(firstUrl);
    if (embedUrl) {
        showVideoPlayer(embedUrl, true);
        fileInput.value = '';
    } else {
        if (!fileInput.files[0]) hideVideoPlayer();
    }
});


// ===================================
//
//        HISTORY SYSTEM (NEW)
//
// ===================================

/**
 * Saves a SINGLE VIDEO result to history
 */
function saveVideoToHistory(job, result, step) {
    const history = getHistory();
    
    // Determine the result data
    const isApproved = (result.status === 'PASS');
    const aiData = (result.status === 'COMPLETE') ? result.data : result;
    const isStep1 = (step === 'step1');

    const entry = {
        id: String(job.id),
        date: new Date().toISOString(),
        videoSource: job.name, // Use the video name as the title
        videoData: job.type === 'file' ? job.previewUrl : job.data, // Store the blob or YT URL
        videoType: job.type,
        model: modelSelect.value,
        
        isBatch: false, // This is a single video entry
        approved: isApproved,
        stepFailed: !isApproved ? step : null,
        
        // Rich result data
        storyline: aiData.storyline || (isStep1 ? aiData.reason : 'N/A'),
        classification: aiData.classification || 'N/A',
        narrative_type: aiData.narrative_type || 'N/A',
        peaks: isApproved ? (aiData.peaks || []) : [],
        rejectionReason: !isApproved ? (aiData.reason || 'Unknown error') : null,
        research_findings: aiData.research_findings || null
    };

    // Remove old entry if it exists, then add new one
    const existingIndex = history.findIndex(e => e.id === entry.id);
    if (existingIndex > -1) {
        history.splice(existingIndex, 1);
    }

    history.unshift(entry);
    if (history.length > 50) history.pop(); // Keep last 50
    localStorage.setItem('verificationHistory', JSON.stringify(history));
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
        // Re-create the approved item
        const totalClips = Object.keys(VERIFICATION_CATEGORIES).length;
        const passReason = `<strong>Clips Found:</strong> All ${totalClips} required clips found`;
        addVideoToApprovedList({ name: entry.videoSource }, entry.peaks, passReason, entry.research_findings);
        updateResultsOverview(1, 0, entry.peaks.length > 0 ? totalClips : 0);
    } else {
        // Re-create the rejected item
        addVideoToRejectedList({ name: entry.videoSource }, entry.rejectionReason, entry.research_findings, entry.storyline);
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

    if (history.length === 0) {
        historyContent.innerHTML = '<p class="history-empty">No verification history yet.</p>';
        return;
    }

    historyContent.innerHTML = '';
    historyContent.innerHTML = '<div class="history-section-header">Recent</div>';
    history.forEach(entry => {
        const entryHtml = createHistoryItemHTML(entry);
        historyContent.insertAdjacentHTML('beforeend', entryHtml);
    });

    historyContent.querySelectorAll('.history-item').forEach(item => {
        item.addEventListener('click', (e) => {
            if (e.target.closest('.history-item-menu-wrapper')) return;
            historyContent.querySelectorAll('.history-item').forEach(i => i.classList.remove('active'));
            item.classList.add('active');
            const entryId = item.dataset.entryId;
            const entry = getHistory().find(e => String(e.id) === entryId);
            if (entry) loadHistoryEntry(entry);
        });
    });

    historyContent.querySelectorAll('.history-item-menu').forEach(menuBtn => {
        menuBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const dropdown = menuBtn.nextElementSibling;
            const allDropdowns = historyContent.querySelectorAll('.history-item-dropdown');
            allDropdowns.forEach(d => { if (d !== dropdown) d.classList.add('hidden'); });
            dropdown.classList.toggle('hidden');
        });
    });

    historyContent.querySelectorAll('.history-dropdown-item').forEach(item => {
        item.addEventListener('click', (e) => {
            e.stopPropagation();
            const action = item.dataset.action;
            const entryId = item.closest('.history-item').dataset.entryId;
            if (action === 'delete') {
                if (confirm('Are you sure you want to delete this history entry?')) {
                    deleteHistoryEntry(entryId);
                }
            }
            item.closest('.history-item-dropdown').classList.add('hidden');
        });
    });
}

/**
 * Creates HTML for a history item
 */
function createHistoryItemHTML(entry) {
    const date = new Date(entry.date);
    const dateStr = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

    let title = entry.videoSource || 'Unknown';
    if (title.length > 35) title = title.substring(0, 32) + '...';

    const escapeHtml = (text) => {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    };

    let statusBadge;
    if (entry.isBatch) { // Keep this logic for any old batch items
        statusBadge = `<span class="history-item-status-badge batch">Batch (${entry.approvedCount}/${entry.approvedCount + entry.rejectedCount})</span>`;
    } else {
        // New per-video entry
        const statusClass = entry.approved ? 'approved' : 'rejected';
        const statusText = entry.approved ? 'Approved' : 'Rejected';
        statusBadge = `<span class="history-item-status-badge ${statusClass}">${statusText}</span>`;
    }

    return `
        <div class="history-item" data-entry-id="${String(entry.id)}">
            <div class="history-item-content">
                <div class="history-item-title">${escapeHtml(title)}</div>
                <div class="history-item-meta">
                    ${statusBadge}
                    <span>•</span>
                    <span>${escapeHtml(dateStr)}</span>
                </div>
            </div>
            <div class="history-item-menu-wrapper">
                <div class="history-item-menu">⋮</div>
                <div class="history-item-dropdown hidden">
                    <button class="history-dropdown-item" data-action="delete">
                        <span>🗑️</span>
                        <span>Delete</span>
                    </button>
                </div>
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
async function analyzeVideo(job, analysisMode = 'storyline', onProgressCallback = null) {
    return new Promise((resolve, reject) => {
        const formData = new FormData();
        if (job.type === 'file') {
            formData.append('video', job.data);
        } else {
            formData.append('url', job.data);
        }
        formData.append('model', modelSelect.value);
        formData.append('analysisMode', analysisMode);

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
                simpleStatus = 'Server is Processing Video...';
                analysisProgress = 5; // Initial processing
                if (!isBatchJob) {
                    // This is the server-side "Process" step
                    setUploadCheckpoint(1, 'completed');
                    setUploadCheckpoint(2, 'active');
                    updateAnalysisProgress(analysisProgress, simpleStatus);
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
                            // Upload is complete - transition to analysis mode
                            setUploadCheckpoint(1, 'completed');
                            setUploadCheckpoint(2, 'active');
                            // Switch to analysis progress mode (this will hide upload stats)
                            updateAnalysisProgress(5, 'Upload complete. Waiting for server...');
                            if (uploadModalFilename) uploadModalFilename.textContent = 'Upload complete. Waiting for server...';
                        }
                    } else {
                        // If length is not computable, still show that upload is in progress
                        if (uploadModalStats) uploadModalStats.style.display = 'grid';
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
                 if (uploadModalStats) uploadModalStats.style.display = 'none'; // Hide stats (no upload)
                 if (uploadModalBar) {
                     uploadModalBar.style.width = '0%';
                     uploadModalBar.classList.remove('indeterminate'); // Will be set when processing starts
                 }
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
 */
function addVideoToApprovedList(item, peaks = [], passReason, research = null) {
    const videoName = item.name || item.videoSource;
    noApproved.style.display = 'none';
    const li = document.createElement('li');
    li.className = 'approved-video-item';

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

    // Build research HTML if research data exists
    let researchHTML = '';
    if (research) {
        researchHTML = `
            <div class="research-section">
                <strong>Case Name:</strong> ${research.case_name || 'Not Found'}
                
                ${(research.other_footage_links && research.other_footage_links.length > 0) ? `
                    <strong class="research-subtitle">Other Footage:</strong>
                    <ul class="research-list">
                        ${research.other_footage_links.slice(0, 2).map(link => `<li><a href="${link.url}" target="_blank">${link.title}</a></li>`).join('')}
                    </ul>
                ` : ''}
                
                ${(research.other_channels && research.other_channels.length > 0) ? `
                    <strong class="research-subtitle">Other Channels:</strong>
                    <ul class="research-list">
                        ${research.other_channels.slice(0, 2).map(link => `<li><a href="${link.url}" target="_blank">${link.title}</a></li>`).join('')}
                    </ul>
                ` : ''}
                
                ${(research.news_article_links && research.news_article_links.length > 0) ? `
                    <strong class="research-subtitle">News Articles:</strong>
                    <ul class="research-list">
                        ${research.news_article_links.slice(0, 2).map(link => `<li><a href="${link.url}" target="_blank">${link.title}</a></li>`).join('')}
                    </ul>
                ` : ''}
            </div>
        `;
    }

    li.innerHTML = `
        <div class="video-name">${videoName}</div>
        <div class="clips-found">${passReason}</div>
        ${researchHTML}
        ${peaksHtml}
    `;
    approvedList.appendChild(li);
}

/**
 * Adds a video to the rejected list
 */
function addVideoToRejectedList(item, rejectionReason, research = null, storyline = null) {
    const videoName = item.name || item.videoSource;
    noRejected.style.display = 'none';
    const li = document.createElement('li');
    li.className = 'rejected-video-item';

    // Build storyline HTML if available
    let storylineHTML = '';
    if (storyline) {
        storylineHTML = `
            <div class="storyline">
                <strong>Summary:</strong> ${storyline}
            </div>
        `;
    }

    // Build research HTML if research data exists
    let researchHTML = '';
    if (research) {
        researchHTML = `
            <div class="research-section">
                <strong>Case Name:</strong> ${research.case_name || 'Not Found'}
                
                ${(research.other_footage_links && research.other_footage_links.length > 0) ? `
                    <strong class="research-subtitle">Other Footage:</strong>
                    <ul class="research-list">
                        ${research.other_footage_links.slice(0, 2).map(link => `<li><a href="${link.url}" target="_blank">${link.title}</a></li>`).join('')}
                    </ul>
                ` : ''}
                
                ${(research.other_channels && research.other_channels.length > 0) ? `
                    <strong class="research-subtitle">Other Channels:</strong>
                    <ul class="research-list">
                        ${research.other_channels.slice(0, 2).map(link => `<li><a href="${link.url}" target="_blank">${link.title}</a></li>`).join('')}
                    </ul>
                ` : ''}
                
                ${(research.news_article_links && research.news_article_links.length > 0) ? `
                    <strong class="research-subtitle">News Articles:</strong>
                    <ul class="research-list">
                        ${research.news_article_links.slice(0, 2).map(link => `<li><a href="${link.url}" target="_blank">${link.title}</a></li>`).join('')}
                    </ul>
                ` : ''}
            </div>
        `;
    }

    li.innerHTML = `
        <div class="video-name">${videoName}</div>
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

form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitBtn.disabled) return;

    const model = modelSelect.value;
    const jobs = [];
    let jobCounter = 0;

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
        const urls = urlInput.value.trim().split('\n')
            .map(url => url.trim())
            .filter(url => url.length > 0)
            .slice(0, 100);

        urls.forEach(url => {
            jobs.push({
                id: `job-${Date.now()}-${jobCounter++}`,
                type: 'url',
                data: url,
                name: url,
                previewUrl: toYouTubeEmbed(url)
            });
        });
    }

    if (jobs.length === 0) {
        alert('Please select at least one video file or enter at least one YouTube URL.');
        return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = '⏳ Processing...';
    
    // Clear all lists
    clearResultsLists();

    const totalJobs = jobs.length;
    let totalApproved = 0;
    let totalRejected = 0;
    let totalClips = 0;

    log(`[Notice] Starting batch processing: ${totalJobs} video(s), Model: ${model}\n`);

    try {
        if (totalJobs > 1) {
            // --- BATCH WORKFLOW (2+ jobs) ---
            showBatchModal();

            for (let i = 0; i < totalJobs; i++) {
                const job = jobs[i];
                const currentJobNumber = i + 1; // This is 1, 2, 3, 4, 5...
                const jobsCompleted = i;      // This is 0, 1, 2, 3, 4...

                log(`[Notice] Running job ${currentJobNumber}/${totalJobs}: ${job.name}\n`);
                
                // FIX 1: Pass 'jobsCompleted' (i) and 'currentJobNumber' (i + 1)
                const onProgressCallback = (statusText) => {
                    updateBatchProgress(jobsCompleted, totalJobs, job.name, statusText, currentJobNumber);
                };
                
                // FIX 2: Pass 'jobsCompleted' (i) and 'currentJobNumber' (i + 1)
                updateBatchProgress(jobsCompleted, totalJobs, job.name, "Starting job...", currentJobNumber);

                try {
                    const result = await analyzeVideo(job, 'automate', onProgressCallback);
                    
                    if (result.status === 'COMPLETE' && result.data) {
                        const aiData = result.data;
                        job.aiData = aiData;
                        
                        if (aiData.final_decision === 'PASS') {
                            totalApproved++;
                            const totalClipsFound = Object.keys(VERIFICATION_CATEGORIES).length;
                            const passReason = aiData.reason || `All ${totalClipsFound} clips found or researched.`;
                            addVideoToApprovedList(job, aiData.peaks || [], passReason, aiData.research_findings);
                            totalClips += totalClipsFound;
                            saveVideoToHistory(job, { ...aiData, status: 'PASS' }, 'complete');
                        } else {
                            totalRejected++;
                            const reason = aiData.reason || 'Failed final verification';
                            addVideoToRejectedList(job, reason, aiData.research_findings, aiData.storyline);
                            saveVideoToHistory(job, { ...aiData, status: 'FAIL' }, 'complete');
                        }
                    } else {
                        throw new Error(result.reason || 'Unknown analysis error');
                    }
                } catch (error) {
                    log(`[Error] Job ${currentJobNumber} failed: ${job.name}. Reason: ${error.message}\n`);
                    totalRejected++;
                    addVideoToRejectedList(job, `Analysis failed: ${error.message}`, null, 'Analysis error');
                    saveVideoToHistory(job, { status: 'FAIL', reason: error.message }, 'error');
                }
            }
            
            // FIX 3: Add a final "Complete" step before hiding
            updateBatchProgress(totalJobs, totalJobs, "Batch Complete", "Finishing up...", totalJobs);
            await new Promise(resolve => setTimeout(resolve, 800)); // Wait a moment
            
            hideBatchModal();
            log(`--- BATCH COMPLETE ---`);
            log(`Approved: ${totalApproved}, Rejected: ${totalRejected}\n`);
            updateResultsOverview(totalApproved, totalRejected, totalClips);
            switchTab('results');

        } else {
            // --- SINGLE JOB WORKFLOW (1 job) ---
            const job = jobs[0];
            log(`[Notice] Running single analysis for: ${job.name}...\n`);

            try {
                const result = await analyzeVideo(job, 'automate', null);
                
                if (result.status === 'COMPLETE' && result.data) {
                    const aiData = result.data;
                    job.aiData = aiData;
                    
                    if (aiData.final_decision === 'PASS') {
                        totalApproved++;
                        const totalClipsFound = Object.keys(VERIFICATION_CATEGORIES).length;
                        const passReason = aiData.reason || `All ${totalClipsFound} clips found or researched.`;
                        addVideoToApprovedList(job, aiData.peaks || [], passReason, aiData.research_findings);
                        totalClips += totalClipsFound;
                        saveVideoToHistory(job, { ...aiData, status: 'PASS' }, 'complete');
                    } else {
                        totalRejected++;
                        const reason = aiData.reason || 'Failed final verification';
                        addVideoToRejectedList(job, reason, aiData.research_findings, aiData.storyline);
                        saveVideoToHistory(job, { ...aiData, status: 'FAIL' }, 'complete');
                    }
                } else {
                    throw new Error(result.reason || 'Unknown analysis error');
                }
                
                log(`--- SINGLE COMPLETE ---`);
                updateResultsOverview(totalApproved, totalRejected, totalClips);
                switchTab('results');

            } catch (error) {
                log(`[Error] Single job failed: ${error.message}\n`);
                addVideoToRejectedList(jobs[0], `Analysis failed: ${error.message}`, null, 'Analysis error');
                updateResultsOverview(0, 1, 0);
                switchTab('results');
                saveVideoToHistory(jobs[0], { status: 'FAIL', reason: error.message }, 'error');
            }
        }
    } catch (err) {
        log(`[Error] Batch processing failed: ${err.message}\n`);
        hideBatchModal();
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Start Analysis';
    }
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
