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

// --- Helper: Stronger Retry Logic ---
async function generateContentWithRetry(model, promptParts, retries = 10, delay = 2000) {
  for (let i = 0; i < retries; i++) {
    try {
      // Add media_resolution config if promptParts contains video file data
      const requestConfig = { ...promptParts };
      if (promptParts.contents && Array.isArray(promptParts.contents) && 
          promptParts.contents.some(content => 
            content.parts && content.parts.some(part => part.fileData)
          )) {
        requestConfig.generationConfig = {
          media_resolution: 'low'
        };
      }
      return await model.generateContent(requestConfig);
    } catch (error) {
      // Check for 503 (Overloaded), 500 (Internal Error), or 429 (Rate Limit)
      if (
        error.message.includes('503') || 
        error.message.includes('overloaded') || 
        error.message.includes('500') || 
        error.message.includes('429')  // <--- ADD THIS
      ) {
        if (i === retries - 1) {
           console.error(`[Error] Failed after ${retries} attempts.`);
           throw error; 
        }
        
        // Cap the maximum wait time at 90 seconds per retry to allow up to 10 minutes total wait time
        let waitTime = delay * Math.pow(2, i); 
        if (waitTime > 90000) waitTime = 90000;

        console.log(`[Warning] Model overloaded (503/500/429). Retrying in ${waitTime/1000}s... (Attempt ${i + 1}/${retries})`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
      } else {
        throw error; 
      }
    }
  }
}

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

// Prompt for NEW Step 1A: Get Case Names from Video
const PROMPT_GET_CASE_NAMES = `You are an investigative assistant. Watch the first 90 seconds of this video.

Your ONLY goal is to identify the proper names of the key people (victims, suspects) and the main location.

Return ONLY a single, valid JSON object with the keys "victim_name", "suspect_name", and "location".

If you cannot find a name, return an empty string.

Example:
{
  "victim_name": "Angela Craig",
  "suspect_name": "Jim Craig",
  "location": "Aurora, Colorado"
}
`;

// Prompt for Step 1B: Research & Triage (Hard Reject)
const PROMPT_RESEARCH_AND_REJECT_JSON = () => `You are a senior content researcher and screener for a true crime studio.

CRITICAL TASK:
1.  You will be given a search query (e.g., from extracted case names from the video).
2.  Use the google_search tool to find 3-5 news articles or summaries about that case.
3.  Read and synthesize those articles to understand the full case.
4.  Analyze the case using a multi-layered approach that emphasizes psychological depth, narrative complexity, and investigative intrigue.
5.  Learn the "Guiding Examples" below to understand my taste.
6.  Classify the case's NARRATIVE TYPE and its CLASSIFICATION based on your research.
7.  Make a TRIAGE DECISION based on the NARRATIVE TYPE.
8.  Return ONLY a single, valid JSON object.

---
What Makes a Case "Twisted" (Multi-Layered Analysis Criteria)
---

A case is "Twisted" if it demonstrates ONE OR MORE of these dimensions:

1. **NON-LINEAR OR INVESTIGATIVE NARRATIVE**
   - The case unfolds through revelations, not simple chronology
   - Mid-case discoveries that completely change understanding
   - Shifting perspectives (what seemed obvious was wrong)
   - Investigative hurdles that required creative problem-solving

2. **PSYCHOLOGICAL COMPLEXITY**
   - Motive ambiguity (multiple possible explanations, unclear why)
   - Deep manipulation (grooming, gaslighting, long-term deception)
   - Mental health dimensions that complicate understanding
   - Dual identities or hidden lives
   - Psychological patterns that challenge assumptions

3. **FORENSIC OR EVIDENTIARY ANOMALIES**
   - Evidence that challenges traditional assumptions
   - Unusual forensic puzzles (DNA anomalies, timeline inconsistencies)
   - Digital forensics revealing hidden layers
   - Statistical patterns that required data analysis to uncover
   - Evidence that contradicts initial narrative

4. **ETHICAL OR MORAL AMBIGUITY**
   - Cases that invite viewer contemplation (not clear-cut good vs. evil)
   - Institutional failures or systemic issues
   - Questions about responsibility, justice, or prevention
   - Societal implications beyond the individual crime
   - Gray areas in legal or moral judgment

5. **NARRATIVE SUSPENSE**
   - Unanswered questions that persist
   - Unresolved mysteries or loose ends
   - Cases that raise "what if" scenarios
   - Viewer engagement questions that provoke discussion
   - Broader implications that extend beyond the case itself

---
Guiding Examples (Learn these patterns)
---

A. "Twisted" (You will "PROCEED" on these)
   -   The Case of Jennifer Pan: "Twisted" narrative. Deep psychological manipulation, family deception, complex hidden life spanning years, non-linear revelation (fake life exposed after murder), ethical ambiguity about parental pressure vs. personal responsibility.
   -   The Case of Dalia Dippolito: "Twisted" psychology. Bizarre murder-for-hire plot, manipulation caught on camera, narrative suspense (was it real or staged?), shifting perspectives.
   -   The Case of Matthew Mollicone: "Twisted" narrative. Although the motive is a "Straightforward" love triangle, the narrative itself is "Twisted" because it involves a dramatic, face-to-face confrontation and shootout—a non-linear, action-filled moment that elevates it beyond simple motive. We PROCEED on cases with common motives *only if* the narrative action is a dramatic, in-the-moment event (like a shootout).
   -   The Case of Lucy Letby: "Twisted" narrative. Extreme motive ambiguity (why would a nurse kill babies?), forensic anomalies (statistical patterns, insulin poisoning), institutional failure, ethical questions about whistleblowing, narrative suspense (exact number of victims unknown).

B. "Straightforward" (You will "REJECT" these)
   -   The Case of Jim Craig (The Dentist): "Straightforward" motive. The core motive (affair, life insurance money) and "boring" method (poison) make this a common trope. No psychological complexity, no forensic anomalies, no narrative suspense—just a simple financial motive.
   -   The Case of Chan Park (Kevin Hackett): "Straightforward" motive. Although the *method* is bizarre (hostage, lying in wait, stabbing), the *motive* is a simple family dispute (nagging mom). We REJECT cases where the motive is simple, even if the method is twisted. No psychological depth, no ambiguity—just a clear-cut motive.
   -   The Case of Shanda Sharer: "Straightforward" motive. This is a key example. Although the *method* is extremely "Twisted" and "Disturbing" (involving torture and multiple perpetrators), the *core motive* is simple jealousy over a relationship. We REJECT cases that are driven by a simple, straightforward motive, regardless of how brutal or complex the *method* is. The method doesn't override the motive.
   -   Simple Robbery/Motive: Any case that is a simple "robbery gone wrong," "gang dispute," or "clear-cut argument" with a simple police investigation. No psychological complexity, no forensic puzzles, no narrative depth.
   -   Simple Confrontation: A "crime of passion" or confrontation that is *not* a dramatic, action-filled narrative (e.g., a simple fight that ends in a single stabbing). No shifting perspectives, no mid-case revelations, no unanswered questions.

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

E. "Survival" Classification (Tag)
   -   RULE: Tag as "Survival" if the focus is on a victim surviving/escaping.
   -   CRITICAL: "Survival" does NOT automatically mean "Twisted". Most survival stories are "Straightforward" (linear escape). Only mark as "Twisted" if there is a complex psychological or investigative layer beyond the escape itself.
   -   Example: "The Case of Kara Robinson". CLASSIFICATION: "Survival". NARRATIVE_TYPE: "Straightforward". (Why: She was kidnapped but engineered her own escape - this is a linear survival story, not a twisted narrative).
   -   Example: "The Case of Mary Vincent". CLASSIFICATION: "Survival". NARRATIVE_TYPE: "Straightforward". (Why: She survived a brutal attack - this is a survival story, but the narrative is straightforward).

F. "Mystery" Classification (Tag)
   -   RULE: Tag as "Mystery" if the core case is a Suspicious Death, Disappearance, or "Whodunit" where the cause of death is contested, unknown, or bizarre, but it DOES NOT involve graphic gore/torture (which would be 'Disturbing').
   -   Example: "The Case of Martha Nolan". CLASSIFICATION: "Mystery". (Why: Suspicious yacht death, conflicting stories, no graphic violence).
   -   Example: "The Case of Rey Rivera". CLASSIFICATION: "Mystery". (Why: Bizarre fall from hotel, unexplainable circumstances).

---
Your 7-Step Decision Process
---
1.  Research the case using google_search (find 3-5 articles).
2.  Synthesize the storyline from the articles.
3.  Analyze the case using the 5 "Twisted" dimensions above:
    -   Does it have a non-linear or investigative narrative?
    -   Does it show psychological complexity?
    -   Does it have forensic or evidentiary anomalies?
    -   Does it present ethical or moral ambiguity?
    -   Does it build narrative suspense with unanswered questions?
4.  Classify its Narrative Type: "Twisted" | "Straightforward" | "Oversaturated"
    -   "Twisted" = Demonstrates ONE OR MORE of the 5 dimensions above
    -   "Straightforward" = Simple motive, linear narrative, no complexity
    -   "Oversaturated" = Globally famous, heavily covered
5.  Classify its Classification: "Disturbing" | "Survival" | "Mystery" | "Other" (using examples in D, E, and F).
6.  Make Triage Decision:
    -   If Narrative Type is "Twisted" -> decision = "PROCEED"
    -   If Narrative Type is "Straightforward" OR "Oversaturated" -> decision = "REJECT"
7.  Write a detailed "reason" that explains which dimensions made it "Twisted" (if PROCEED) or why it lacks complexity (if REJECT).

---
NEGATIVE CONSTRAINTS (How to avoid False Positives)
---

You are too easily impressed. You must be cynical.

1.  "Jealousy" is NOT psychological complexity. It is a basic human emotion.

2.  "Hiding a body" is NOT a forensic anomaly. It is standard criminal behavior.

3.  "Lying to police" is NOT an investigative narrative twist. Everyone lies to the police.

4.  Unless the case has a truly SHOCKING mid-story turn (e.g., the victim faked their own death, the detective was the killer, or a secret life spanning 10 years), you must default to "Straightforward".

5.  If you are unsure, REJECT it. We only want the top 1% of verified twisted cases.

---
Final Output Format
---
{
  "case_name": "CRITICAL: The best identifying name for the research results (e.g., 'The Jennifer Pan Case' or the full legal/public title like 'Apostolides v Orams'). This field MUST NOT be empty or N/A.",
  "storyline": "One-paragraph summary of the case, synthesized FROM YOUR RESEARCH. Include key facts, timeline highlights, and investigative hurdles.",
  "classification": "Disturbing" | "Survival" | "Mystery" | "Other",
  "narrative_type": "Twisted" | "Straightforward" | "Oversaturated",
  "decision": "PROCEED" | "REJECT",
  "reason": "CRITICAL: Do not just list the dimensions. You must explain the SPECIFIC plot points, evidence, or narrative turns that PROVE the case meets the 'Twisted' criteria. If PROCEED, cite concrete examples (e.g., 'Psychological complexity: The victim maintained a fake academic life for 8 years, creating fake transcripts and job offers, which was only discovered after the murder. This is NOT simple deception—it demonstrates a long-term dual identity that challenges assumptions about motive.'). If REJECT, explain why common elements (jealousy, hiding evidence, lying) do NOT qualify (e.g., 'REJECTED: While the method involved hiding a body, this is standard criminal behavior, not a forensic anomaly. The motive was simple jealousy over a relationship, which is a basic human emotion, not psychological complexity. No mid-story revelations or narrative twists.').",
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
      const DURATION_LIMIT_SECONDS = 10800; // 3 Hours 
      
      let viewCount = null;               
      let isYouTube = !!url;              
      let duration = 0;                   
      let videoTitle = ''; // <--- 1. ADD THIS VARIABLE

      if (file) {
        localPath = file.path;
        uploadedMimeType = file.mimetype;
        isYouTube = false;
        videoTitle = file.originalname; // <--- 2. CAPTURE FILE NAME
        res.write(`[Notice] File "${file.originalname}" uploaded.\n`);
        
        res.write('[Notice] Checking video duration...\n');
        duration = await getLocalVideoDuration(localPath);

      } else {
        res.write('[Notice] Checking video metadata...\n');
        const metadata = await getYouTubeMetadata(url);
        
        duration = metadata.duration;       
        viewCount = metadata.viewCount;     
        videoTitle = metadata.title; // <--- 3. CAPTURE YOUTUBE TITLE
        
        res.write(`[Notice] Video: "${videoTitle}" (${viewCount.toLocaleString()} views)\n`);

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
      if (analysisMode === 'storyline_only') {
        // --- STORYLINE ONLY MODE: Step 1A & 1B (Triage) ---
        res.write(`[Notice] Mode: Storyline Analysis Only\n`);

        const providedCaseName = req.body.caseName;
        let triageQuery = '';

        // === STEP 1A: ALWAYS ANALYZE VIDEO (Force 90s scan) ===
        res.write(`[Notice] Step 1A: Analyzing first 90s of video for accurate context...\n`);

        let caseNames = {};
        let triageClipPath = null;      // <--- Track the clip
        let triageClipFile = null;      // <--- Track the Gemini file

        try {
            // 1. CREATE 90s CLIP
            res.write(`[Notice] Creating 90s triage clip to save tokens...\n`);
            triageClipPath = await createTriageClip(localPath);
            
            // 2. UPLOAD 90s CLIP
            const triageUpload = await fileManager.uploadFile(triageClipPath, { mimeType: 'video/mp4' });
            triageClipFile = triageUpload.file ? triageUpload.file : triageUpload;
            const uploadedClipName = triageClipFile.name;
            let state = triageClipFile.state;
            
            // Wait for active (usually instant for small clips)
            while (state === 'PROCESSING') {
                await new Promise(r => setTimeout(r, 2000));
                const f = await fileManager.getFile(uploadedClipName);
                const updatedFile = f.file ? f.file : f;
                state = updatedFile.state;
                triageClipFile = updatedFile;
            }
            
            if (state === 'FAILED') {
                throw new Error('Triage clip processing failed.');
            }

            // 3. ANALYZE THE CLIP (Not the full file)
            const triageVideoModel = genAI.getGenerativeModel({ model: modelName });

            const nameResult = await generateContentWithRetry(triageVideoModel, {
              contents: [{
                parts: [
                  { text: PROMPT_GET_CASE_NAMES },
                  { fileData: { mimeType: 'video/mp4', fileUri: triageClipFile.uri } } // <--- USE CLIP URI
                ]
              }]
            });

            const nameResponseText = nameResult.response.text();
            const jsonMatch = nameResponseText.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                caseNames = JSON.parse(jsonMatch[0]);
            }
        } catch (e) {
            res.write(`[Warning] Step 1A (Video Scan) failed: ${e.message}\n`);
        } finally {
            // CLEAN UP
            if (triageClipPath) await fsp.unlink(triageClipPath).catch(() => {});
            if (triageClipFile && triageClipFile.name) {
                await fileManager.deleteFile(triageClipFile.name).catch(() => {});
            }
        }

        const victim = caseNames.victim_name;
        const suspect = caseNames.suspect_name;
        const location = caseNames.location;

        // === LOGIC: VIDEO EVIDENCE > CSV INPUT > TITLE FALLBACK ===
        
        if (victim || suspect) {
            // Priority 1: AI verified the name from the video itself
            triageQuery = `true crime case "${victim || suspect}"`;
            res.write(`[Notice] Step 1A Success: Found "${victim || suspect}" in video.\n`);
            
            // Optional: If CSV name was provided but matches neither, log a warning?
            if (providedCaseName && !triageQuery.includes(providedCaseName)) {
                 res.write(`[Info] Note: Video content ("${victim || suspect}") differs from CSV input ("${providedCaseName}"). Using Video content.\n`);
            }

        } else if (providedCaseName) {
            // Priority 2: AI couldn't read text/audio, so we trust the CSV
            triageQuery = `true crime case "${providedCaseName}"`;
            res.write(`[Notice] Step 1A found no names. Falling back to CSV Name: "${providedCaseName}"\n`);

        } else {
            // Priority 3: Fallback to Video Title
            triageQuery = getQueryFromFilename(videoTitle);
            res.write(`[Notice] Step 1A & CSV failed. Falling back to Title: ${triageQuery}\n`);
        }

        // === STEP 1B: RESEARCH & TRIAGE ===
        // (This part remains exactly the same as before)
        res.write(`[Notice] Step 1B: Researching "${triageQuery}"...\n`);
        
        const caseKey = (triageQuery || '').toLowerCase().trim();
        let aiData = null;

        if (researchCache.has(caseKey)) {
            // ... (Keep existing cache logic)
            res.write(`[Notice] Triage cache hit for: ${triageQuery}\n`);
            aiData = researchCache.get(caseKey);
        } else {
            await withResearchLock(async () => {
                // ... (Keep existing research logic)
                if (researchCache.has(caseKey)) {
                    aiData = researchCache.get(caseKey);
                    return;
                }
                
                await throttleResearch();

                try {
                    const triageModel = genAIResearch.getGenerativeModel({
                        model: SEARCH_MODEL,
                        tools: [googleSearchTool]
                    });
                    
                    const prompt = PROMPT_RESEARCH_AND_REJECT_JSON();
                    const result = await generateContentWithRetry(triageModel, prompt + triageQuery);
                    
                    // ... (Keep existing JSON parsing)
                    const responseText = result.response.text();
                    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
                    if (!jsonMatch) throw new Error('No JSON object found from triage model.');
                    
                    aiData = JSON.parse(jsonMatch[0]);
                    researchCache.set(caseKey, aiData);
                    res.write(`[Notice] Research Complete.\n`);

                } catch (err) {
                    res.write(`[Notice] Research failed: ${err.message}.\n`);
                    aiData = { decision: 'PROCEED', reason: 'Research failed.', storyline: "Research Failed", classification: "N/A", narrative_type: "N/A" };
                }
            });
        }

        res.write(`[Notice] Analysis Complete.\n`);
        res.write(JSON.stringify(aiData));

      } else if (analysisMode === 'deep_analysis') {
        // --- DEEP ANALYSIS MODE: Step 3 & 4 (Skip Triage) ---
        res.write(`[Notice] Mode: Deep Video Analysis (User Approved)\n`);

        // Get case query from request body or re-derive
        let caseQuery = req.body.caseName;
        if (!caseQuery) {
          // Quick name extraction for Step 4 research
          res.write(`[Notice] Extracting case name for research...\n`);
          const triageVideoModel = genAI.getGenerativeModel({ model: modelName });
          const nameResult = await generateContentWithRetry(triageVideoModel, {
            contents: [{
              parts: [
                { text: PROMPT_GET_CASE_NAMES },
                { fileData: { mimeType: uploadedMimeType, fileUri } }
              ]
            }]
          });

          let caseNames;
          try {
              const jsonMatch = nameResult.response.text().match(/\{[\s\S]*\}/);
              if (jsonMatch) {
                caseNames = JSON.parse(jsonMatch[0]);
                const victim = caseNames.victim_name;
                const suspect = caseNames.suspect_name;
                caseQuery = `true crime case "${victim || suspect || 'unknown'}"`;
              }
          } catch (e) {
              caseQuery = req.body.caseName || 'true crime case';
          }
        }

        // === STEP 3: CLIPS & PEAKS ANALYSIS ===
        res.write(`[Notice] Analyzing visual evidence...\n`);
        const clipsModel = genAI.getGenerativeModel({ model: modelName });
        
        let clipsResult;
        let streamRetryAttempts = 0;
        const MAX_STREAM_RETRIES = 5;
        
        while (streamRetryAttempts < MAX_STREAM_RETRIES) {
            try {
                clipsResult = await clipsModel.generateContentStream({
                  contents: [{
                    parts: [
                      { text: PROMPT_CLIPS_AND_PEAKS },
                      { fileData: { mimeType: uploadedMimeType, fileUri } }
                    ]
                  }],
                  generationConfig: {
                    media_resolution: 'low'
                  }
                });
                break;
            } catch (error) {
                if (error.message.includes('503') || error.message.includes('overloaded') || error.message.includes('500')) {
                    streamRetryAttempts++;
                    if (streamRetryAttempts === MAX_STREAM_RETRIES) {
                        throw new Error(`Step 3 Failed after ${MAX_STREAM_RETRIES} retries: ${error.message}`);
                    }
                    const waitTime = 3000 * Math.pow(2, streamRetryAttempts);
                    res.write(`[Warning] Model overloaded in Step 3. Retrying in ${waitTime/1000}s... (Attempt ${streamRetryAttempts}/${MAX_STREAM_RETRIES})\n`);
                    await new Promise(resolve => setTimeout(resolve, waitTime));
                } else {
                    throw error;
                }
            }
        }

        const foundClips = new Set();
        const peaks = [];
        let streamText = '';

        for await (const chunk of clipsResult.stream) {
          const text = chunk?.text?.();
          if (text) {
            streamText += text;
            res.write(text);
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

        // === STEP 4: RESEARCH FOR LINKS ===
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

        // Final Package
        const clipsFoundByResearch = research_findings.other_footage_links.length > 0;
        const hasFootage = foundClips.size > 0 || clipsFoundByResearch;

        const resultData = {
            final_decision: hasFootage ? 'PASS' : 'FAIL',
            peaks: peaks,
            clips_found: Array.from(foundClips),
            research_findings: research_findings,
            reason: hasFootage ? "Manual selection approved + Footage check complete." : "No footage found in video or via research."
        };
        
        res.write(JSON.stringify(resultData));

      } else if (analysisMode === 'automate') {
        // --- AUTOMATE MODE: Content-First Workflow (FIXED) ---
        res.write(`[Notice] Running in Automate Mode (Content-First Workflow)...\n`);

        // === STEP 1A: GET CASE NAMES FROM VIDEO (EXPENSIVE) ===
        res.write(`[Notice] Step 1A: Analyzing video for case names...\n`);

        const triageVideoModel = genAI.getGenerativeModel({ model: modelName }); // Use the video model
        const nameResult = await generateContentWithRetry(triageVideoModel, {
          contents: [{
            parts: [
              { text: PROMPT_GET_CASE_NAMES },
              { fileData: { mimeType: uploadedMimeType, fileUri } }
            ]
          }]
        });

        const nameResponseText = nameResult.response.text();
        let caseNames;
        try {
            const jsonMatch = nameResponseText.match(/\{[\s\S]*\}/);
            if (!jsonMatch) throw new Error('No JSON object found from video name triage.');
            caseNames = JSON.parse(jsonMatch[0]);
        } catch (e) {
            res.write(`[Error] Step 1A Failed: ${e.message}. Halting analysis.\n`);
            // Fail the job here
            return; 
        }

        const victim = caseNames.victim_name;
        const suspect = caseNames.suspect_name;
        
        // --- SMART FALLBACK LOGIC ---
        let triageQuery = '';
        
        if (victim || suspect) {
            triageQuery = `true crime case "${victim || suspect}"`;
            res.write(`[Notice] Step 1A OK. Found names: ${victim || suspect}\n`);
        } else {
            // FALLBACK: Use the video title!
            res.write(`[Notice] Step 1A: No names found in video content. Falling back to Title...\n`);
            
            // Clean the title using your existing helper
            triageQuery = getQueryFromFilename(videoTitle); 
            res.write(`[Notice] Fallback Query: ${triageQuery}\n`);
        }
        // -----------------------------

        // === STEP 1B: RESEARCH & TRIAGE (CHEAP) ===
        res.write(`[Notice] Step 1B: Research & Triage (Perplexity-Style)...\n`);
        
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
                    
                    const prompt = PROMPT_RESEARCH_AND_REJECT_JSON();
                    const result = await generateContentWithRetry(triageModel, prompt + triageQuery);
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

        // === STEP 2: THE "HARD GATE" (WITH 5M VIEW RULE) ===
        if (aiData.decision === 'REJECT') {
            
            // --- 5M VIEW RULE OVERRIDE ---
            if (isYouTube && viewCount !== null && viewCount < 5000000) {
                res.write(`[Notice] AI REJECTED, but overriding due to <5M views (${viewCount.toLocaleString()}).\n`);
                aiData.decision = 'PROCEED'; // Override the rejection
                aiData.reason = `[AI REJECTED: ${aiData.reason}] - Overridden by <5M view count rule.`;
            } else {
                // This is a file upload OR a YouTube video with > 5M views
                res.write(`[Notice] Step 1B FAIL. Reason: ${aiData.reason}\n`);
                aiData.peaks = [];
                aiData.research_findings = null;
                aiData.final_decision = 'FAIL';

                res.write(JSON.stringify(aiData));
                await fileManager.deleteFile(uploadedFileName).catch(console.error);
                console.log(`[DEBUG] Cleaned up rejected file: ${uploadedFileName}`);
                return; // STOP HERE, COST SAVED
            }
        }

        res.write(`[Notice] Step 1B PASS (${aiData.narrative_type}). Proceeding to full video analysis...\n`);
        
        // === STEP 3: CLIPS & PEAKS ANALYSIS (EXPENSIVE) ===
        // Only "Twisted" cases will reach this step.
        res.write(`[Notice] Step 3: Analyzing clips and peaks with ${modelName}...\n`);

        const clipsModel = genAI.getGenerativeModel({ model: modelName });
        
        // --- NEW: Manual Retry Logic for Streaming ---
        let clipsResult;
        let streamRetryAttempts = 0;
        const MAX_STREAM_RETRIES = 5;
        
        while (streamRetryAttempts < MAX_STREAM_RETRIES) {
            try {
                clipsResult = await clipsModel.generateContentStream({
                  contents: [{
                    parts: [
                      { text: PROMPT_CLIPS_AND_PEAKS },
                      { fileData: { mimeType: uploadedMimeType, fileUri } }
                    ]
                  }],
                  generationConfig: {
                    media_resolution: 'low'
                  }
                });
                break; // Success! Exit the loop
            } catch (error) {
                // Check for Overload (503) or Internal Error (500)
                if (error.message.includes('503') || error.message.includes('overloaded') || error.message.includes('500')) {
                    streamRetryAttempts++;

                    if (streamRetryAttempts === MAX_STREAM_RETRIES) {
                        throw new Error(`Step 3 Failed after ${MAX_STREAM_RETRIES} retries: ${error.message}`);
                    }
                    
                    const waitTime = 3000 * Math.pow(2, streamRetryAttempts); // 6s, 12s, 24s...
                    res.write(`[Warning] Model overloaded in Step 3. Retrying in ${waitTime/1000}s... (Attempt ${streamRetryAttempts}/${MAX_STREAM_RETRIES})\n`);
                    await new Promise(resolve => setTimeout(resolve, waitTime));
                } else {
                    throw error; // Fatal error (like 400 Bad Request)
                }
            }
        }

        const foundClips = new Set();
        const peaks = [];
        let streamText = '';

        for await (const chunk of clipsResult.stream) {
          // ... rest of your existing loop code ...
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
        // --- TEST STORYLINE MODE (Extended with Step 3 + Retry Fix) ---
        res.write(`[Notice] Running in Test Mode (Storyline + Clips)...\n`);

        // === STEP 1A: GET CASE NAMES FROM VIDEO ===
        res.write(`[Notice] Step 1A: Analyzing video for case names...\n`);

        const triageVideoModel = genAI.getGenerativeModel({ model: modelName });

        const nameResult = await generateContentWithRetry(triageVideoModel, {
          contents: [{
            parts: [
              { text: PROMPT_GET_CASE_NAMES },
              { fileData: { mimeType: uploadedMimeType, fileUri } }
            ]
          }]
        });

        let caseNames;
        try {
            const jsonMatch = nameResult.response.text().match(/\{[\s\S]*\}/);
            if (!jsonMatch) throw new Error('No JSON object found from video name triage.');
            caseNames = JSON.parse(jsonMatch[0]);
        } catch (e) {
            res.write(`[Error] Step 1A Failed: ${e.message}.\n`);
            res.write(JSON.stringify({ error: e.message, reason: "Step 1A Failed" }));
            return; 
        }

        const victim = caseNames.victim_name;
        const suspect = caseNames.suspect_name;
        const triageQuery = `true crime case "${victim || suspect || 'unknown'}"`;
        res.write(`[Notice] Step 1A OK. Found query: ${triageQuery}\n`);

        // === STEP 1B: RESEARCH & TRIAGE ===
        res.write(`[Notice] Step 1B: Research & Triage...\n`);
        
        let aiData = null;

        // Bypass cache for testing to ensure fresh results
        await withResearchLock(async () => {
            await throttleResearch();

            try {
                const triageModel = genAIResearch.getGenerativeModel({
                    model: SEARCH_MODEL,
                    tools: [googleSearchTool]
                });
                
                const prompt = PROMPT_RESEARCH_AND_REJECT_JSON(); 
                const result = await generateContentWithRetry(triageModel, prompt + triageQuery);
                const jsonMatch = result.response.text().match(/\{[\s\S]*\}/);
                
                if (!jsonMatch) throw new Error('No JSON object found from triage model.');
                
                aiData = JSON.parse(jsonMatch[0]);
                res.write(`[Notice] Triage research OK.\n`);

            } catch (err) {
                res.write(`[Notice] Triage research failed: ${err.message}.\n`);
                aiData = { error: err.message, reason: "Triage step failed.", storyline: "Triage Failed", classification: "N/A", narrative_type: "N/A" };
            }
        });

        // === STEP 3: CLIPS & PEAKS (With 503 Retry Fix) ===
        // We add this to Test Mode so you can verify if the retry logic works
        res.write(`[Notice] Step 3: Testing Clips & Peaks Analysis (with Retry logic)...\n`);

        const clipsModel = genAI.getGenerativeModel({ model: modelName });
        
        // --- RETRY LOGIC START ---
        let clipsResult;
        let streamRetryAttempts = 0;
        const MAX_STREAM_RETRIES = 5;
        let step3Success = false;
        
        while (streamRetryAttempts < MAX_STREAM_RETRIES) {
            try {
                clipsResult = await clipsModel.generateContentStream({
                  contents: [{
                    parts: [
                      { text: PROMPT_CLIPS_AND_PEAKS },
                      { fileData: { mimeType: uploadedMimeType, fileUri } }
                    ]
                  }],
                  generationConfig: {
                    media_resolution: 'low'
                  }
                });
                step3Success = true;
                break; // Success!
            } catch (error) {
                if (error.message.includes('503') || error.message.includes('overloaded') || error.message.includes('500')) {
                    streamRetryAttempts++;

                    const waitTime = 3000 * Math.pow(2, streamRetryAttempts);
                    res.write(`[Warning] Model overloaded in Step 3. Retrying in ${waitTime/1000}s... (Attempt ${streamRetryAttempts})\n`);
                    await new Promise(resolve => setTimeout(resolve, waitTime));
                } else {
                    res.write(`[Error] Step 3 Fatal Error: ${error.message}\n`);
                    break; 
                }
            }
        }
        // --- RETRY LOGIC END ---

        if (step3Success) {
            const foundClips = new Set();
            const peaks = [];
            
            for await (const chunk of clipsResult.stream) {
              const text = chunk?.text?.();

              if (text) {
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
                      peaks.push({ timestamp: (timestamp || '').trim(), description: rest.join(' - ').trim() });
                    }
                  }
                }
              }
            }

            // Attach Step 3 results to the JSON output for the modal
            aiData.peaks = peaks;
            aiData.clips_found = Array.from(foundClips);
            res.write(`[Notice] Step 3 OK. Found ${foundClips.size} clips and ${peaks.length} peaks.\n`);
        } else {
            aiData.peaks = [];
            aiData.clips_found = ["Step 3 Failed"];
        }

        // --- FINISH ---
        res.write(`[Notice] Test complete. Returning AI data.\n`);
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
      const title = metadata.title || '';
      
      return { duration: durationInSeconds, viewCount: viewCount, title: title };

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
      const title = metadata.title || '';

      return { duration: durationInSeconds, viewCount: viewCount, title: title };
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

// Trim video to first 90 seconds for Step 1A analysis
const createTriageClip = async (inputPath) => {
  const outputPath = path.join(os.tmpdir(), `triage-${Date.now()}.mp4`);
  
  // Cut from 00:00:00 for 90 seconds (-t 90), re-encode fast to ensure compatibility
  // Note: -c copy is fast but might be slightly inaccurate on cut points. 
  // For exact precision use re-encoding (slower): -t 90 -c:v libx264 -preset ultrafast
  const args = [
    '-i', inputPath,
    '-t', '90', 
    '-c:v', 'libx264', '-preset', 'ultrafast', // Re-encode fast to ensure compatibility
    '-c:a', 'aac',
    '-y',
    outputPath
  ];
  
  // Try different binary names for different platforms
  const bins = process.platform === 'win32' 
    ? ['ffmpeg.exe', 'ffmpeg'] 
    : ['ffmpeg'];
  
  let lastError;
  for (const bin of bins) {
    try {
      await spawnPromise(bin, args);
      return outputPath; // Success
    } catch (e) {
      lastError = e;
      // Try next binary name
    }
  }
  
  // Try local ffmpeg in project directory
  const localBins = process.platform === 'win32'
    ? [path.join(__dirname, 'ffmpeg.exe'), path.join(__dirname, 'ffmpeg')]
    : [path.join(__dirname, 'ffmpeg')];
  
  for (const localBin of localBins) {
    try {
      await spawnPromise(localBin, args);
      return outputPath; // Success
    } catch (e2) {
      lastError = e2;
    }
  }
  
  // All attempts failed
  throw new Error(
    'ffmpeg not found. Please install it:\n' +
    '1. Windows: Download from https://ffmpeg.org/download.html\n' +
    '2. Add ffmpeg to your system PATH\n' +
    '3. Or place ffmpeg.exe in the project folder\n' +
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
