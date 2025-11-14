import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import fsp from 'fs/promises';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { GoogleAIFileManager } from '@google/generative-ai/server';
import { lookup as mimeLookup } from 'mime-types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

// Environment Variables:
// - GEMINI_API_KEY: Required. Main Google AI API key
// - GOOGLE_API_KEY_RESEARCH: Optional. Separate key dedicated for Search Grounding
// - SEARCH_MODEL: Optional. Model to use for research (default: gemini-2.5-flash)
// - RESEARCH_MIN_GAP_MS: Optional. Minimum gap between research calls in ms (default: 12000)
// - RESEARCH_JITTER_MS: Optional. Random jitter to add to gap (+/- ms, default: 3000)
// - RESEARCH_MAX_ATTEMPTS: Optional. Max retry attempts for research (default: 5)

// Validate required API keys
if (!GEMINI_API_KEY) {
  console.error('❌ ERROR: Missing GEMINI_API_KEY in .env file.');
  console.error('Please add: GEMINI_API_KEY=your_api_key_here');
  process.exit(1);
}

console.log('✅ Gemini API Key loaded successfully');
console.log('✅ Google Search (via Gemini grounding) enabled');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public'))); // Serve HTML/CSS/JS

// --- File Storage ---
const uploadDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'uploads-'));
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/[^\w.-]/g, '_');
    cb(null, `${Date.now()}-${safeName}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 2 * 1024 * 1024 * 1024 } }); // 2GB limit

// ==== Research quota smoothing (strict) ====
const RESEARCH_MIN_GAP_MS   = Number(process.env.RESEARCH_MIN_GAP_MS || 12000); // 12s base
const RESEARCH_JITTER_MS    = Number(process.env.RESEARCH_JITTER_MS || 3000);   // +/- 3s
const RESEARCH_MAX_ATTEMPTS = Number(process.env.RESEARCH_MAX_ATTEMPTS || 5);   // 5 tries
const SEARCH_MODEL          = process.env.SEARCH_MODEL || 'gemini-2.5-pro';

// in-memory cache and queue
const researchCache = new Map(); // key: normalized caseQuery
let lastResearchAt = 0;

// serialize to exactly one research call at a time
let researchLock = Promise.resolve();
function withResearchLock(fn) {
  const run = async () => fn().catch(e => { throw e; });
  researchLock = researchLock.then(run, run);
  return researchLock;
}
async function throttleResearch() {
  const baseWait = Math.max(0, lastResearchAt + RESEARCH_MIN_GAP_MS - Date.now());
  const jitter   = Math.floor((Math.random()*2 - 1) * RESEARCH_JITTER_MS);
  const waitFor  = Math.max(0, baseWait + jitter);
  if (waitFor) await new Promise(r => setTimeout(r, waitFor));
  lastResearchAt = Date.now();
}

// --- Gemini AI Setup ---
const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);
const fileManager = new GoogleAIFileManager(GEMINI_API_KEY);

// Main model client (video/watch/etc) stays as-is
// Add a dedicated research client:
const genAIResearch = new GoogleGenerativeAI(
  process.env.GOOGLE_API_KEY_RESEARCH || process.env.GOOGLE_API
    || process.env.GEMINI_API_KEY // last fallback
);

// Log tail of the research key once on startup to verify split
(function logResearchKeyTail(){
  const k = process.env.GOOGLE_API_KEY_RESEARCH || process.env.GOOGLE_API || process.env.GEMINI_API_KEY || '';
  const tail = k ? k.slice(-6) : 'none';
  console.log(`[Boot] Research API key tail: ${tail}`);
})();

// --- Google Search Grounding Tool Configuration ---
const googleSearchTool = {
  google_search: {} // Enable with default settings
};

// Helper functions for research
function buildCombinedQuery(caseQuery, includeFootage = true) {
  // Common instructions for the JSON format
  const jsonFormatInstructions = `

CRITICAL: You MUST return ONLY a single, valid JSON object. Do not include markdown \`\`\`json.

The JSON object must have 3 keys: "footage_links", "documentary_links", and "news_links".

Each key must be an array of objects, with each object having a "title" and "url".

Limit each array to a maximum of 3 links.

Example Format:

{
  "footage_links": [
    { "title": "CCTV Footage of Incident", "url": "https://youtu.be/..." },
    { "title": "Bodycam Video", "url": "https://www.example.com/bodycam" }
  ],
  "documentary_links": [
    { "title": "48 Hours Episode", "url": "https://youtu.be/..." }
  ],
  "news_links": [
    { "title": "Case Summary Article", "url": "https://www.news.com/article" }
  ]
}`;

  if (!includeFootage) {
    // If clips are already in the video, ask for documentaries and news only
    return `Search Google for information about: "${caseQuery}"

I need you to find links for:

1. DOCUMENTARIES: 3 links to **publicly playable** YouTube channels or documentary videos about this case.

2. NEWS: 3 links to news articles or reports **summarizing the case**. These links should be about the **story, investigation, or trial**, NOT just links to raw footage.

${jsonFormatInstructions}`;
  } else {
    // If clips are NOT in the video, ask for full list including footage
    return `Search Google for information about: "${caseQuery}"

I need you to find links for:

1. FOOTAGE: 3 links to **publicly playable** videos showing CCTV, bodycam, dashcam, or 911 call recordings. **Verify the URL is a direct link to a video, NOT a channel.**

2. DOCUMENTARIES: 3 links to **publicly playable** YouTube channels or documentary videos about this case.

3. NEWS: 3 links to news articles or reports **summarizing the case**. These links should be about the **story, investigation, or trial**, NOT just links to raw footage.

${jsonFormatInstructions}`;
  }
}

function parseResearchResult(researchText) {
  console.log('[DEBUG] Raw research response length:', researchText.length);
  
  let jsonData;
  try {
    // Find the JSON block
    const jsonMatch = researchText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('No JSON object found in AI response.');
    }
    jsonData = JSON.parse(jsonMatch[0]);
    console.log('[DEBUG] Successfully parsed JSON response.');
  } catch (e) {
    console.error('[DEBUG] Failed to parse JSON, returning empty:', e.message);
    console.error('[DEBUG] Raw response was:', researchText);
    return {
      other_footage_links: [],
      other_channels: [],
      news_article_links: []
    };
  }

  // The AI returns "footage_links", but the rest of the app expects "other_footage_links"
  // We map them here to match the old format.
  const footageLinks = jsonData.footage_links || [];
  const docLinks = jsonData.documentary_links || [];
  const newsLinks = jsonData.news_links || [];
  
  console.log('[DEBUG] Final counts - Footage:', footageLinks.length, 'Channels:', docLinks.length, 'News:', newsLinks.length);

  return {
    other_footage_links: footageLinks,
    other_channels: docLinks,
    news_article_links: newsLinks
  };
}

// --- PROMPT TEMPLATES ---

// Prompt for full analysis (Step 2) - finds clips and peak moments
const PROMPT_CLIPS_AND_PEAKS = `You are a forensic video and audio analyst. Your job is to analyze the provided video's full stream (both audio and video) from start to finish to find all instances of 7 specific media types.

**CRITICAL INSTRUCTIONS:**
- You MUST analyze all information, including **visual frames, scenes, settings, audio, speech, and sounds**.
- Watch the ENTIRE video and listen to all audio carefully.
- Identify categories based on **multimodal evidence**:
  * **Visuals:** Camera perspective (bodycam, dashcam), settings (interview, crime scene), text on screen (CCTV).
  * **Audio:** Specific speech (911 operator, phone call), sounds (gunshots, shouting), radio chatter (bodycam).
- As soon as you identify ANY of the 7 categories below, immediately output: FOUND: [CATEGORY_NAME]
- Output each FOUND message on a separate line.
- Additionally, identify "Peak Moments" (emotional peaks, action, significant sounds) with their timestamps.
- For peak moments, output: PEAK: [HH:MM:SS] - [Description]
- Output FOUND and PEAK messages as you identify them.
- Do NOT output summaries, explanations, or MISSING lists. Do NOT output any other text.

**The 7 categories to identify (using AUDIO and VIDEO):**
1.  **911 Call:** Listen for the distinct audio of an emergency call (operator's voice, caller in distress, sirens).
2.  **Bodycam:** Identify first-person, shaky camera footage, and/or listen for police radio chatter and officer commands.
3.  **CCTV:** Recognize fixed, static camera angles (often high up), timestamp text, or silent/low-quality audio.
4.  **Investigation:** Look for visuals of a crime scene (tape, evidence markers) AND/OR listen for detective/forensic discussions.
5.  **Interview:** Identify a formal, sit-down interview setup (e.g., news, documentary, or police questioning) AND listen for a clear question-and-answer format.
6.  **Dashcam:** Look for visuals from a vehicle's dashboard-mounted camera, often showing the road, which may include in-car audio or police radio.
7.  **Audio Call:** Listen for any non-911 phone call or audio recording used as evidence, often played over a static image or B-roll.

**Example Output:**
FOUND: CCTV
PEAK: 00:05:23 - Suspect begins shouting
FOUND: 911 Call
FOUND: Dashcam
PEAK: 00:12:45 - Visual of a person crying
PEAK: 00:18:30 - Clear audio of a gunshot

Start analyzing the full video and audio stream now.`;

// Prompt for Step 1: Research & Triage (Hard Reject)
const PROMPT_RESEARCH_AND_REJECT_JSON = () => `You are a senior content researcher and screener for a true crime studio.

CRITICAL TASK:
1.  You will be given a search query (e.g., from a filename).
2.  Use the google_search tool to find 3-5 news articles or summaries about that case.
3.  Read and synthesize those articles to understand the full case.
4.  Learn the "Guiding Examples" below to understand my taste.
5.  Classify the case's NARRATIVE TYPE and its CLASSIFICATION based on your research.
6.  Make a TRIAGE DECISION based on the NARRATIVE TYPE.
7.  Return ONLY a single, valid JSON object.

---
Guiding Examples (Learn these patterns)
---

A. "Twisted" (You will "PROCEED" on these)
   -   The Case of Jennifer Pan: "Twisted" narrative. Deep psychological manipulation, family deception, and a complex hidden life.
   -   The Case of Dalia Dippolito: "Twisted" psychology. A bizarre murder-for-hire plot, manipulation, and deception caught on camera.
   -   The Case of Matthew Mollicone: "Twisted" narrative. This is a key example. Although the motive is a "Straightforward" love triangle, the narrative itself is "Twisted" because it involves a dramatic, face-to-face confrontation and shootout. We PROCEED on cases with common motives *only if* the narrative action is a dramatic, in-the-moment event (like a shootout).

B. "Straightforward" (You will "REJECT" these)
   -   The Case of Jim Craig (The Dentist): "Straightforward" motive. The core motive (affair, life insurance money) and "boring" method (poison) make this a common trope.
   -   The Case of Chan Park (Kevin Hackett): "Straightforward" motive. Although the *method* is bizarre (hostage, lying in wait, stabbing), the *motive* is a simple family dispute (nagging mom). We REJECT cases where the motive is simple, even if the method is twisted.
   -   **[NEW]** The Case of Shanda Sharer: "Straightforward" motive. This is a key example. Although the *method* is extremely "Twisted" and "Disturbing" (involving torture and multiple perpetrators), the *core motive* is simple jealousy over a relationship. We REJECT cases that are driven by a simple, straightforward motive, regardless of how brutal or complex the *method* is.
   -   Simple Robbery/Motive: Any case that is a simple "robbery gone wrong," "gang dispute," or "clear-cut argument" with a simple police investigation.
   -   Simple Confrontation: A "crime of passion" or confrontation that is *not* a dramatic, action-filled narrative (e.g., a simple fight that ends in a single stabbing).

C. "Oversaturated" (You will "REJECT" these)
   -   The Case of Chris Watts: "Oversaturated." Globally famous (Netflix doc). A common, heavily-covered trope.
   -   The Case of Scott Peterson: "Oversaturated." Globally famous media circus.
   -   The Case of Casey Anthony: "Oversaturated." Globally famous media circus.
   -   The Case of Gypsy Rose Blanchard: "Oversaturated." Extremely "Twisted," but so globally famous it is no longer a "hidden gem."

D. "Disturbing" Classification (This is a TAG, not a rejection reason)
   -   RULE: You will tag a case as "Disturbing" if it involves extreme/graphic violence, torture, or crimes against vulnerable victims (e.g., children, elderly).
   -   Example 1 (Disturbing + Twisted): "The Case of Albert Fish". CLASSIFICATION: "Disturbing". NARRATIVE_TYPE: "Twisted". (Why: Involves cannibalism and crimes against children [Disturbing], and deep psychological complexity [Twisted]).
   -   Example 2 (Disturbing + Straightforward): "The Case of Junko Furuta". CLASSIFICATION: "Disturbing". NARRATIVE_TYPE: "Straightforward". (Why: Involves extreme, graphic torture [Disturbing], but the motive is simple gang violence [Straightforward]).
   -   Example 3 (Not Disturbing): "The Case of Dalia Dippolito". CLASSIFICATION: "Other". (Why: While a murder plot, it does not involve graphic violence or the criteria above).

---
Your 5-Step Decision Process
---
1.  Research the case using google_search.
2.  Synthesize the storyline from the articles.
3.  Classify its Narrative Type: "Twisted" | "Straightforward" | "Oversaturated" (using examples A, B, C).
4.  Classify its Classification: "Disturbing" | "Other" (using examples in D).
5.  Make Triage Decision:
    -   If Narrative Type is "Twisted" -> decision = "PROCEED"
    -   If Narrative Type is "Straightforward" OR "Oversaturated" -> decision = "REJECT"

---
Final Output Format
---
{
  "storyline": "One-paragraph summary of the case, synthesized FROM YOUR RESEARCH.",
  "classification": "Disturbing" | "Other",
  "narrative_type": "Twisted" | "Straightforward" | "Oversaturated",
  "decision": "PROCEED" | "REJECT",
  "reason": "Explain your narrative_type classification and triage decision, referencing the examples.",
  "recommended_search_query": "High-quality Google search query for the case."
}

**CRITICAL: Your entire response must be ONLY the raw JSON object, starting with { and ending with }. Do not include \`\`\`json markdown or any other text.**`;

// --- Queue System (to prevent overloading) ---
const CONCURRENCY_LIMIT = 3;
let activeJobs = 0;
const jobQueue = [];

function processQueue() {
  while (activeJobs < CONCURRENCY_LIMIT && jobQueue.length > 0) {
    activeJobs++;
    const job = jobQueue.shift();
    job.res.write('[Notice] Starting analysis...\n');
    job.run()
      .catch(e => job.res.write(`[Error] ${e.message}\n`))
      .finally(() => {
        activeJobs--;
        processQueue();
        if (!job.res.writableEnded) job.res.end();
      });
  }
}

function enqueueJob(run, res) {
  const position = jobQueue.length + activeJobs + 1;
  jobQueue.push({ run, res });
  res.write(`[Notice] Queued. Position: ${position}\n`);
  processQueue();
}

// --- Main Upload Endpoint (CONSOLIDATED) ---
app.post('/verify', upload.single('video'), (req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Accel-Buffering', 'no');

  const { url, model, analysisMode } = req.body;
  const file = req.file;
  const modelName = model || 'gemini-2.0-flash-exp';

  if (!file && !url) {
    return res.status(400).send('[Error] No file or URL provided.');
  }

  enqueueJob(async () => {
    let localPath = null;
    let geminiFile = null;
    let uploadedFileName = null;
    let uploadedMimeType = null;

    try {
      // === UPLOAD PHASE ===
      const DURATION_LIMIT_SECONDS = 3600; 
      
      let viewCount = null;               // <-- NEW
      let isYouTube = !!url;              // <-- NEW
      let duration = 0;                   // <-- NEW

      if (file) {
        localPath = file.path;
        uploadedMimeType = file.mimetype;
        isYouTube = false;                // <-- NEW
        res.write(`[Notice] File "${file.originalname}" uploaded.\n`);
        
        res.write('[Notice] Checking video duration...\n');
        duration = await getLocalVideoDuration(localPath); // <-- MODIFIED

      } else {
        res.write('[Notice] Checking video metadata...\n');
        const metadata = await getYouTubeMetadata(url); // <-- MODIFIED
        
        duration = metadata.duration;       // <-- MODIFIED
        viewCount = metadata.viewCount;     // <-- NEW
        
        res.write(`[Notice] Video has ${viewCount.toLocaleString()} views.\n`); // <-- NEW

        if (duration > DURATION_LIMIT_SECONDS) {
          throw new Error(`Video is ${duration}s long, exceeding limit of ${DURATION_LIMIT_SECONDS}s.`);
        }
        res.write(`[Notice] Video duration (${duration}s) is within limit.\n`);

        res.write('[Notice] Downloading YouTube video...\n');
        localPath = await downloadYouTube(url);
        uploadedMimeType = getMimeType(localPath);
        res.write('[Notice] Download complete.\n');
      }
      
      // This check is for local files (which didn't run the duration check yet)
      if (file && duration > DURATION_LIMIT_SECONDS) { // <-- MODIFIED
          throw new Error(`Video is ${duration}s long, exceeding limit of ${DURATION_LIMIT_SECONDS}s.`);
      }
      if (file) res.write(`[Notice] Video duration (${duration}s) is within limit.\n`); // <-- MODIFIED

      res.write('[Notice] Uploading video to Gemini...\n');
      geminiFile = await fileManager.uploadFile(localPath, { mimeType: uploadedMimeType });
      uploadedFileName = geminiFile.file ? geminiFile.file.name : geminiFile.name;
      let fileState = geminiFile.file ? geminiFile.file.state : geminiFile.state;

      res.write('[Notice] Waiting for video to be processed...\n');
      let activeFile = geminiFile;
      let state = fileState || 'UNKNOWN';

      if (state !== 'ACTIVE') {
        console.log(`[DEBUG] Waiting for file to become ACTIVE. Current state: ${state}`);
        let attempts = 0;
        const maxAttempts = 120; // 10 minutes
        const attemptDelay = 5000; // 5 seconds

        while (state !== 'ACTIVE' && attempts < maxAttempts) {
          if (state === 'FAILED') {
            throw new Error('Gemini file processing failed.');
          }
          await new Promise(r => setTimeout(r, attemptDelay));
          attempts++;
          let f = await fileManager.getFile(uploadedFileName);
          state = f.file ? f.file.state : f.state;
          activeFile = f;
          if (state !== 'ACTIVE') {
            const elapsedMinutes = Math.floor((attempts * attemptDelay) / 60000);
            res.write(`[Notice] Still processing... (state: ${state}, ${elapsedMinutes}m elapsed, ${Math.floor((maxAttempts - attempts) * attemptDelay / 60000)}m remaining)\n`);
          }
        }
        if (state !== 'ACTIVE') {
          throw new Error(`File processing timed out. Final state: ${state}.`);
        }
      }

      res.write('[Notice] Processing state: ACTIVE (ready for analysis)\n');
      const fileUri = activeFile.file ? activeFile.file.uri : activeFile.uri;
      if (!fileUri) {
        throw new Error('Invalid file data. Missing file URI.');
      }

      // === MODE ROUTING ===
      if (analysisMode === 'automate') {
        // --- AUTOMATE MODE: Research-First Workflow (Hard Reject) ---
        res.write(`[Notice] Running in Automate Mode (Research-First Workflow)...\n`);

        // === STEP 1: RESEARCH & TRIAGE (CHEAP) ===
        res.write(`[Notice] Step 1: Research & Triage (Perplexity-Style)...\n`);
        
        const triageQueryName = file ? file.originalname : url;
        const triageQuery = getQueryFromFilename(triageQueryName);
        const caseKey = (triageQuery || '').toLowerCase().trim();
        let aiData = null; // This will hold our AI data

        if (researchCache.has(caseKey)) {
            res.write(`[Notice] Triage cache hit for: ${triageQuery}\n`);
            aiData = researchCache.get(caseKey);
        } else {
            await withResearchLock(async () => {
                if (researchCache.has(caseKey)) {
                    aiData = researchCache.get(caseKey);
                    res.write(`[Notice] Triage cache hit (inside lock) for: ${triageQuery}\n`);
                    return;
                }
                
                await throttleResearch();
                res.write(`[Notice] Starting triage research for: ${triageQuery}\n`);

                try {
                    const triageModel = genAIResearch.getGenerativeModel({
                        model: SEARCH_MODEL,
                        tools: [googleSearchTool]
                    });
                    
                    const prompt = PROMPT_RESEARCH_AND_REJECT_JSON(); // <-- USING NEW PROMPT
                    const result = await triageModel.generateContent(prompt + triageQuery);
                    const responseText = result.response.text();
                    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
                    
                    if (!jsonMatch) throw new Error('No JSON object found from triage model.');
                    
                    aiData = JSON.parse(jsonMatch[0]);
                    researchCache.set(caseKey, aiData); // Cache the triage result
                    res.write(`[Notice] Triage research OK for: ${triageQuery}\n`);

                } catch (err) {
                    res.write(`[Notice] Triage research failed: ${err.message}. Proceeding...\n`);
                    aiData = { decision: 'PROCEED', reason: 'Triage step failed.', storyline: "Triage Failed", classification: "N/A", narrative_type: "N/A" };
                }
            });
        }

        // === STEP 2: THE "HARD GATE" (WITH 5M VIEW RULE) ===  // <-- MODIFIED
        if (aiData.decision === 'REJECT') {
            
            // --- NEW 5M VIEW RULE OVERRIDE ---
            if (isYouTube && viewCount !== null && viewCount < 5000000) {
                res.write(`[Notice] AI REJECTED, but overriding due to <5M views (${viewCount.toLocaleString()}).\n`);
                aiData.decision = 'PROCEED'; // Override the rejection
                aiData.reason = `[AI REJECTED: ${aiData.reason}] - Overridden by <5M view count rule.`;
            } else {
                // This is a file upload OR a YouTube video with > 5M views
                res.write(`[Notice] Step 1 FAIL. Reason: ${aiData.reason}\n`);
                aiData.peaks = [];
                aiData.research_findings = null;
                aiData.final_decision = 'FAIL';

                res.write(JSON.stringify(aiData));
                await fileManager.deleteFile(uploadedFileName).catch(console.error);
                console.log(`[DEBUG] Cleaned up rejected file: ${uploadedFileName}`);
                return; // STOP HERE, COST SAVED
            }
        }

        res.write(`[Notice] Step 1 PASS (${aiData.narrative_type}). Proceeding to video analysis...\n`);
        
        // === STEP 3: CLIPS & PEAKS ANALYSIS (EXPENSIVE) ===
        // Only "Twisted" cases will reach this step.
        res.write(`[Notice] Step 3: Analyzing clips and peaks with ${modelName}...\n`);

        const clipsModel = genAI.getGenerativeModel({ model: modelName });
        const clipsResult = await clipsModel.generateContentStream({
          contents: [{
            parts: [
              { text: PROMPT_CLIPS_AND_PEAKS },
              { fileData: { mimeType: uploadedMimeType, fileUri } }
            ]
          }]
        });

        const foundClips = new Set();
        const peaks = [];
        let streamText = '';

        for await (const chunk of clipsResult.stream) {
          const text = chunk?.text?.();
          if (text) {
            streamText += text;
            const lines = text.split('\n');
            for (const line of lines) {
              const trimmed = line.trim();
              if (trimmed.startsWith('FOUND:')) {
                const category = trimmed.split(':')[1]?.trim();
                if (category) foundClips.add(category);
              }
              if (trimmed.startsWith('PEAK:')) {
                const peakText = trimmed.split('PEAK:')[1]?.trim();
                if (peakText) {
                  const [timestamp, ...rest] = peakText.split(' - ');
                  peaks.push({
                    timestamp: (timestamp || '').trim(),
                    description: rest.join(' - ').trim()
                  });
                }
              }
            }
          }
        }

        const TOTAL_CLIP_CATEGORIES = 7;
        const clipsFoundInVideo = foundClips.size === TOTAL_CLIP_CATEGORIES;
        
        res.write(`[Notice] Step 3 Complete. Found ${foundClips.size}/${TOTAL_CLIP_CATEGORIES} clips. Found ${peaks.length} peaks.\n`);
        aiData.peaks = peaks;

        // === STEP 4: RESEARCH FOR LINKS (CHEAP) ===
        const caseQuery = aiData.recommended_search_query;
        let research_findings = null;
        const step4CaseKey = (caseQuery || 'links').toLowerCase().trim();

        if (!caseQuery || !step4CaseKey) {
          res.write(`[Notice] Research skipped (empty query)\n`);
        } else if (researchCache.has(step4CaseKey)) {
          res.write(`[Notice] Research cache hit for: ${caseQuery}\n`);
          research_findings = researchCache.get(step4CaseKey);
        } else {
          await withResearchLock(async () => {
            if (researchCache.has(step4CaseKey)) {
              research_findings = researchCache.get(step4CaseKey);
              res.write(`[Notice] Research cache hit (inside lock) for: ${caseQuery}\n`);
              return;
            }

            await throttleResearch();
            res.write(`[Notice] Starting research for external links: ${caseQuery}\n`);

            const includeFootage = !clipsFoundInVideo;
            if (!includeFootage) {
              res.write(`[Notice] All clips found in video. Searching only for documentaries and news.\n`);
            }

            let attempts = 0;
            while (attempts < RESEARCH_MAX_ATTEMPTS) {
              attempts++;
              try {
                const researchModel = genAIResearch.getGenerativeModel({
                  model: SEARCH_MODEL,
                  tools: [googleSearchTool],
                });

                const combinedQuery = buildCombinedQuery(caseQuery, includeFootage);
                const result = await researchModel.generateContent(combinedQuery);
                const researchText = result.response.text();

                const { other_footage_links, other_channels, news_article_links } = parseResearchResult(researchText);

                research_findings = {
                  case_name: caseQuery,
                  other_footage_links,
                  other_channels,
                  news_article_links
                };

                researchCache.set(step4CaseKey, research_findings);
                res.write(`[Notice] Research OK for: ${caseQuery}. Found ${other_footage_links.length + other_channels.length + news_article_links.length} links.\n`);
                return;
              } catch (err) {
                const msg = String(err?.message || err);
                const is429 = /429|rate limit/i.test(msg) || (err?.response?.status === 429);
                const suggested = /retry(?:-| )?after[^\d]*(\d+)/i.exec(msg)?.[1];
                let delayMs = suggested ? Number(suggested) * 1000 : 0;
                const backoffs = [5000, 10000, 20000, 40000, 60000];
                delayMs = Math.max(delayMs, backoffs[Math.min(attempts-1, backoffs.length-1)]);
                if (!is429) {
                  res.write(`[Notice] Research failed (non-429) on attempt ${attempts}: ${msg}\n`);
                  break;
                } else if (attempts >= RESEARCH_MAX_ATTEMPTS) {
                  res.write(`[Notice] Research skipped due to API rate limits after ${attempts} attempts.\n`);
                  break;
                } else {
                  res.write(`[Notice] Rate limit (attempt ${attempts}/${RESEARCH_MAX_ATTEMPTS}). Waiting ${Math.round(delayMs/1000)}s...\n`);
                  await new Promise(r => setTimeout(r, delayMs));
                }
              }
            }
          });
        }

        if (!research_findings) {
          research_findings = {
            case_name: caseQuery,
            other_footage_links: [],
            other_channels: [],
            news_article_links: []
          };
        }

        aiData.research_findings = research_findings;

        // === STEP 5: FINAL DECISION (SIMPLIFIED) ===
        // We removed the "good visuals" rule, so the logic is simple.
        // We know the story is "Twisted" (or it would have been rejected).
        // We just need to check if we found footage.
        
        const clipsFoundByResearch = research_findings.other_footage_links.length > 0;
        const hasFootage = clipsFoundInVideo || clipsFoundByResearch;

        if (hasFootage) {
            // Rule 1: Clear Pass (Twisted story + has footage)
            aiData.final_decision = 'PASS';
            // If the reason was overridden, keep it. Otherwise, create a new one.
            aiData.reason = aiData.reason.includes('Overridden') ? aiData.reason : 'Approved: Twisted narrative with all required footage.';
            res.write(`[Notice] FINAL DECISION: PASS (${aiData.reason})\n`);

        } else {
            // Rule 2: Clear Fail (Twisted story + NO footage)
            aiData.final_decision = 'FAIL';
            aiData.reason = aiData.reason.includes('Overridden') ? 
                `[REJECTED: ${aiData.reason}] - Overridden by view count, but REJECTED anyway for lack of footage.` : 
                'Rejected: Twisted narrative but no footage found in video or via research.';
            res.write(`[Notice] FINAL DECISION: FAIL (${aiData.reason})\n`);
        }
        
        // The "For Consideration" list is no longer possible in this workflow.
        // We do not need the old complex logic.
        
        res.write(JSON.stringify(aiData));

      } else if (analysisMode === 'test_storyline') {
        // --- TEST STORYLINE MODE (CHEAP, STEP 1 ONLY) ---
        res.write(`[Notice] Running in Test Storyline Mode...\n`);

        // === STEP 1: RESEARCH & TRIAGE (CHEAP) ===
        res.write(`[Notice] Step 1: Research & Triage (Perplexity-Style)...\n`);
        
        const triageQueryName = file ? file.originalname : url;
        const triageQuery = getQueryFromFilename(triageQueryName);
        const caseKey = (triageQuery || '').toLowerCase().trim();
        let aiData = null;

        // We run this *without* the cache to ensure we are always testing the live prompt
        await withResearchLock(async () => {
            await throttleResearch();
            res.write(`[Notice] Starting triage research for: ${triageQuery}\n`);

            try {
                const triageModel = genAIResearch.getGenerativeModel({
                    model: SEARCH_MODEL,
                    tools: [googleSearchTool]
                });
                
                const prompt = PROMPT_RESEARCH_AND_REJECT_JSON(); 
                const result = await triageModel.generateContent(prompt + triageQuery);
                const responseText = result.response.text();
                const jsonMatch = responseText.match(/\{[\s\S]*\}/);
                
                if (!jsonMatch) throw new Error('No JSON object found from triage model.');
                
                aiData = JSON.parse(jsonMatch[0]);
                res.write(`[Notice] Triage research OK for: ${triageQuery}\n`);

            } catch (err) {
                res.write(`[Notice] Triage research failed: ${err.message}.\n`);
                aiData = { error: err.message, reason: "Triage step failed.", storyline: "Triage Failed", classification: "N/A", narrative_type: "N/A" };
            }
        });

        // --- STOP! ---
        // We do NOT run the "Hard Gate" or Step 3.
        // We just return the raw aiData for the user to debug.
        res.write(`[Notice] Test complete. Returning raw AI data.\n`);
        res.write(JSON.stringify(aiData));

      } else {
        // Only automate mode is supported
        throw new Error(`Unsupported analysis mode: ${analysisMode}. Only 'automate' mode is available.`);
      }

    } catch (error) {
      res.write(`[Error] ${error.message}\n`);
      console.error('Analysis error:', error);
    } finally {
      // Clean up local file
      if (localPath) await fsp.unlink(localPath).catch(console.error);
      
      // Clean up remote file
      if (uploadedFileName) {
        await fileManager.deleteFile(uploadedFileName).catch(console.error);
        console.log(`[DEBUG] Cleaned up file: ${uploadedFileName}`);
      }
      
      if (!res.writableEnded) {
        res.write('[Notice] Analysis complete.\n');
      }
    }
  }, res);
});

// --- Serve HTML Page ---
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// --- Helper Functions ---
const deleteIfExists = async (p) => { if (p) try { await fsp.unlink(p); } catch {} };
const getMimeType = (p) => mimeLookup(path.extname(p)) || 'application/octet-stream';

const spawnPromise = (bin, args) => {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args);
    proc.on('error', reject);
    proc.on('close', code => (code === 0 ? resolve() : reject(new Error(`yt-dlp failed with code ${code}`))));
  });
};

const spawnPromiseWithOutput = (bin, args) => {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args);
    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    proc.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    proc.on('error', reject);
    proc.on('close', code => {
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(new Error(`Process failed with code ${code}: ${stderr.trim()}`));
      }
    });
  });
};

const downloadYouTube = async (url) => {
  // Try different binary names for different platforms
  const bins = process.platform === 'win32' 
    ? ['yt-dlp.exe', 'yt-dlp'] 
    : ['yt-dlp'];
  
  const outPath = path.join(os.tmpdir(), `yt-${Date.now()}.mp4`);
  const args = [
    url,
    '-f', 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/best', // Best MP4
    '--merge-output-format', 'mp4',
    '-o', outPath,
    '--no-playlist'
  ];
  
  let lastError;
  for (const bin of bins) {
    try {
      await spawnPromise(bin, args);
      return outPath; // Success
    } catch (e) {
      lastError = e;
      // Try next binary name
    }
  }
  
  // Try local yt-dlp in project directory
  const localBins = process.platform === 'win32'
    ? [path.join(__dirname, 'yt-dlp.exe'), path.join(__dirname, 'yt-dlp')]
    : [path.join(__dirname, 'yt-dlp')];
  
  for (const localBin of localBins) {
    try {
      await spawnPromise(localBin, args);
      return outPath; // Success
    } catch (e2) {
      lastError = e2;
    }
  }
  
  // All attempts failed
  throw new Error(
    'yt-dlp not found. Please install it:\n' +
    '1. Windows: pip install yt-dlp OR download from https://github.com/yt-dlp/yt-dlp/releases\n' +
    '2. Add yt-dlp to your system PATH\n' +
    '3. Or place yt-dlp.exe in the project folder'
  );
};

const getYouTubeMetadata = async (url) => {
  const bins = process.platform === 'win32' 
    ? ['yt-dlp.exe', 'yt-dlp'] 
    : ['yt-dlp'];
  
  // --dump-json is the key change
  const args = [
    url,
    '--dump-json', // Get all metadata as a single JSON object
    '--skip-download',
    '--no-playlist'
  ];

  let lastError;
  for (const bin of bins) {
    try {
      const output = await spawnPromiseWithOutput(bin, args);
      const metadata = JSON.parse(output); // Parse the JSON output

      const durationInSeconds = metadata.duration || 0;
      const viewCount = metadata.view_count || 0;
      
      return { duration: durationInSeconds, viewCount: viewCount };

    } catch (e) {
      lastError = e;
    }
  }
  
  const localBins = process.platform === 'win32'
    ? [path.join(__dirname, 'yt-dlp.exe'), path.join(__dirname, 'yt-dlp')]
    : [path.join(__dirname, 'yt-dlp')];
  
  for (const localBin of localBins) {
    try {
      const output = await spawnPromiseWithOutput(localBin, args);
      const metadata = JSON.parse(output); // Parse the JSON output

      const durationInSeconds = metadata.duration || 0;
      const viewCount = metadata.view_count || 0;

      return { duration: durationInSeconds, viewCount: viewCount };
    } catch (e2) {
      lastError = e2;
    }
  }

  throw new Error(`Failed to get video metadata: ${lastError?.message || 'Unknown error'}`);
};

const getLocalVideoDuration = async (filePath) => {
  const bins = process.platform === 'win32' 
    ? ['ffprobe.exe', 'ffprobe'] 
    : ['ffprobe'];
  
  const args = [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    filePath
  ];

  let lastError;
  for (const bin of bins) {
    try {
      const output = await spawnPromiseWithOutput(bin, args);
      const durationInSeconds = parseFloat(output);
      if (isNaN(durationInSeconds)) {
        throw new Error('ffprobe output was not a number');
      }
      return durationInSeconds;
    } catch (e) {
      lastError = e;
    }
  }
  
  const localBins = process.platform === 'win32'
    ? [path.join(__dirname, 'ffprobe.exe'), path.join(__dirname, 'ffprobe')]
    : [path.join(__dirname, 'ffprobe')];
  
  for (const localBin of localBins) {
    try {
      const output = await spawnPromiseWithOutput(localBin, args);
      const durationInSeconds = parseFloat(output);
      if (isNaN(durationInSeconds)) {
        throw new Error('ffprobe output was not a number');
      }
      return durationInSeconds;
    } catch (e2) {
      lastError = e2;
    }
  }

  throw new Error(
    'ffprobe not found. Please install FFmpeg (which includes ffprobe) and add it to your system PATH.\n' +
    'Original error: ' + (lastError?.message || 'Unknown error')
  );
};

function getQueryFromFilename(filename) {
    // Remove extension
    let cleanName = filename.replace(/\.[^/.]+$/, "");
    // Remove common junk words and timestamps
    cleanName = cleanName.replace(/(\_|\-)/g, ' ') // replace _ and - with space
                         .replace(/\[[^\]]+\]/g, '') // remove [tags]
                         .replace(/\([^\)]+\)/g, '') // remove (tags)
                         .replace(/\b(full episode|48 hours|documentary|true crime|HD|1080p|720p|mp4|mkv)\b/gi, '')
                         .trim();
    return `true crime case "${cleanName}"`;
}

// --- Start Server ---
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
