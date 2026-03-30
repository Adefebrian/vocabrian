// ═══════════════════════════════════════════════════
//  VOCABRIAN — STATE
// ═══════════════════════════════════════════════════
let allVocab = [];
let savedWords = JSON.parse(localStorage.getItem('vocabrian_saved') || '[]');
let currentFilter = 'all';
let currentSearch = '';
let currentView = 'grid';
let selectedModel = 'deepseek-ai/DeepSeek-V3-0324';
let quizData = [], quizIndex = 0, quizScore = 0;

const THINKING_MODELS = ['R1', 'r1', 'Thinking', 'thinking'];

// ═══════════════════════════════════════════════════
//  MODEL SELECT
// ═══════════════════════════════════════════════════
function selectModel(label, value) {
  document.querySelectorAll('.model-card').forEach(c => c.classList.remove('selected'));
  label.classList.add('selected');
  selectedModel = value;
  document.getElementById('selected-model-display').value = value.split('/').pop();
}
document.getElementById('selected-model-display').value = 'DeepSeek-V3-0324';

// ═══════════════════════════════════════════════════
//  API KEY CHECKS
// ═══════════════════════════════════════════════════
function checkApiKey() {
  const key = document.getElementById('api-key').value.trim();
  const dot = document.getElementById('status-dot');
  const txt = document.getElementById('status-text');
  if (key.length > 10) {
    dot.className = 'status-dot ok'; txt.textContent = 'API ready';
    document.getElementById('analyze-btn').disabled = false;
  } else {
    dot.className = 'status-dot err'; txt.textContent = 'key required';
    document.getElementById('analyze-btn').disabled = true;
  }
}

function checkYtApiKey() {
  const dot = document.getElementById('status-dot-yt');
  if (dot) { dot.className = 'status-dot yt'; }
}

function toggleChip(cb, id) {
  document.getElementById(id).classList.toggle('active', cb.checked);
}

function switchTab(tab) {
  document.querySelectorAll('.tab').forEach((t, i) =>
    t.classList.toggle('active', (i===0&&tab==='paste')||(i===1&&tab==='url')));
  document.querySelectorAll('.tab-content').forEach((c, i) =>
    c.classList.toggle('active', (i===0&&tab==='paste')||(i===1&&tab==='url')));
}

// ═══════════════════════════════════════════════════
//  TRANSCRIPT FETCHING — Supadata (free, no key)
// ═══════════════════════════════════════════════════
async function fetchTranscript() {
  const url = document.getElementById('url-input').value.trim();
  if (!url) return;
  const vid = extractVideoId(url);
  if (!vid) { setFetchStatus('err', '❌ Invalid YouTube URL. Please check and try again.'); return; }

  const btn = document.getElementById('fetch-btn');
  btn.disabled = true;

  // Show a basic thumbnail preview immediately (no API needed)
  const thumbUrl = `https://img.youtube.com/vi/${vid}/mqdefault.jpg`;
  document.getElementById('video-thumb').src = thumbUrl;
  document.getElementById('video-title').textContent = 'YouTube Video';
  document.getElementById('video-channel').textContent = '';
  document.getElementById('video-views').textContent = '';
  document.getElementById('video-likes').textContent = '';
  document.getElementById('video-duration').textContent = '';
  document.getElementById('caption-badges').innerHTML = '';
  document.getElementById('video-preview').classList.add('visible');

  setFetchStatus('loading', '⏳ Fetching transcript via Supadata…');

  try {
    const text = await fetchTranscriptText(vid, []);
    document.getElementById('transcript-input').value = text;
    switchTab('paste');
    const wordCount = text.split(/\s+/).filter(Boolean).length;
    setFetchStatus('ok', `✅ ${wordCount.toLocaleString()} words fetched. Review transcript then hit Extract.`);
  } catch(e) {
    setFetchStatus('err', '⚠️ Auto-fetch failed — captions may be off or restricted.\n\nManual: YouTube → ⋯ under video → Show transcript → Select all → Paste.');
  }

  btn.disabled = false;
}


function clearVideoPreview() {
  document.getElementById('video-preview').classList.remove('visible');
  setFetchStatus('', '');
}

async function fetchTranscriptText(videoId, tracks) {
  // ── Strategy 1: Supadata free API (no key, most reliable) ──
  const supadataStrategies = [
    async () => {
      const res = await fetch(`https://api.supadata.ai/v1/youtube/transcript?url=https://www.youtube.com/watch?v=${videoId}&text=true`, {
        signal: AbortSignal.timeout(15000)
      });
      if (!res.ok) throw new Error('supadata not ok');
      const data = await res.json();
      if (data.content && typeof data.content === 'string' && data.content.length > 50) return data.content;
      if (Array.isArray(data.transcript)) return data.transcript.map(s => s.text || '').join(' ');
      if (data.text) return data.text;
      throw new Error('no content');
    },
    async () => {
      const res = await fetch(`https://api.supadata.ai/v1/youtube/transcript?videoId=${videoId}&text=true`, {
        signal: AbortSignal.timeout(15000)
      });
      if (!res.ok) throw new Error('supadata v2 not ok');
      const data = await res.json();
      if (data.content && typeof data.content === 'string' && data.content.length > 50) return data.content;
      if (Array.isArray(data.transcript)) return data.transcript.map(s => s.text || '').join(' ');
      throw new Error('no content');
    },
  ];

  for (const s of supadataStrategies) {
    try {
      const text = await s();
      if (text && text.trim().length > 80) return text.trim();
    } catch(e) {}
  }

  // ── Strategy 2: timedtext API via CORS proxies ──
  const proxies = [
    url => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
    url => `https://corsproxy.io/?${encodeURIComponent(url)}`,
  ];
  const genericUrls = [
    `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&fmt=json3`,
    `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en-US&fmt=json3`,
    `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&fmt=json3&kind=asr`,
  ];

  for (const timedUrl of genericUrls) {
    for (const proxy of proxies) {
      try {
        const res = await fetch(proxy(timedUrl), { signal: AbortSignal.timeout(10000) });
        if (!res.ok) continue;
        const data = await res.json();
        const text = parseTimedTextJson3(data);
        if (text && text.length > 80) return text;
      } catch(e) {}
    }
  }

  // ── Strategy 3: third-party fallback ──
  try {
    const res = await fetch(`https://yt-transcript-api.vercel.app/api/transcript?videoId=${videoId}`, { signal: AbortSignal.timeout(10000) });
    if (res.ok) {
      const data = await res.json();
      const text = extractTextFromApiResponse(data);
      if (text && text.length > 80) return text;
    }
  } catch(e) {}

  throw new Error('All strategies failed');
}


// Parse YouTube's timedtext json3 format
function parseTimedTextJson3(data) {
  if (!data || !data.events) return '';

  const parts = data.events
    .filter(e => e.segs && e.segs.length > 0)
    .map(e => {
      const seg = e.segs.map(s => s.utf8 || '').join('');
      return seg.replace(/\n/g, ' ');
    })
    .filter(s => s.trim());

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function extractTextFromApiResponse(data) {
  let text = '';
  if (Array.isArray(data)) {
    text = data.map(s => s.text || s.transcript || (typeof s === 'string' ? s : '')).filter(Boolean).join(' ');
  } else if (data.transcript) {
    text = Array.isArray(data.transcript)
      ? data.transcript.map(s => s.text || (typeof s === 'string' ? s : '')).join(' ')
      : data.transcript;
  } else if (data.text) {
    text = data.text;
  } else if (data.data) {
    text = extractTextFromApiResponse(data.data);
  }
  return text.replace(/\s+/g, ' ').trim();
}

function setFetchStatus(type, msg) {
  const el = document.getElementById('fetch-status');
  el.className = type ? `fetch-status ${type}` : 'fetch-status';
  el.textContent = msg;
}

function extractVideoId(url) {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/v\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/,
    /^([A-Za-z0-9_-]{11})$/
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

// ═══════════════════════════════════════════════════
//  CHUNKED ANALYZE
// ═══════════════════════════════════════════════════
const CHUNK_SIZE = 8000;
const MAX_CHUNKS = 6;

async function analyze() {
  const apiKey     = document.getElementById('api-key').value.trim();
  const transcript = document.getElementById('transcript-input').value.trim();
  if (!apiKey || !transcript) return;

  const opts = {
    idioms:   document.querySelector('#chip-idioms input').checked,
    phrasal:  document.querySelector('#chip-phrasal input').checked,
    slang:    document.querySelector('#chip-slang input').checked,
    ipa:      document.querySelector('#chip-ipa input').checked,
    freq:     document.querySelector('#chip-freq input').checked,
    examples: document.querySelector('#chip-examples input').checked,
    notes:    document.querySelector('#chip-notes input').checked,
    register: document.querySelector('#chip-register input').checked,
  };

  document.getElementById('error-box').style.display = 'none';
  document.getElementById('results').style.display = 'none';

  const isThinking = THINKING_MODELS.some(m => selectedModel.includes(m));
  if (isThinking) document.getElementById('thinking-badge').style.display = 'inline-flex';

  // Split transcript into sentence-boundary chunks
  const chunks = [];
  for (let i = 0; i < transcript.length && chunks.length < MAX_CHUNKS; i += CHUNK_SIZE) {
    let end = Math.min(i + CHUNK_SIZE, transcript.length);
    if (end < transcript.length) {
      const periodIdx = transcript.lastIndexOf('.', end);
      if (periodIdx > i + CHUNK_SIZE * 0.7) end = periodIdx + 1;
    }
    chunks.push(transcript.substring(i, end));
  }

  const totalChunks = chunks.length;
  setLoading(true, `Analysing chunk 1 of ${totalChunks}…`, 'Building prompt…');

  const allResults = [];
  const seen = new Set();

  const MAX_RETRIES = 2;

  try {
    for (let ci = 0; ci < totalChunks; ci++) {
      setLoading(true,
        `Analysing chunk ${ci + 1} of ${totalChunks}…`,
        `${Math.round((ci / totalChunks) * 100)}% done — ${allResults.length} words so far`
      );

      let vocab = [];
      let lastErr = null;

      for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        if (attempt > 0) {
          setLoading(true,
            `Chunk ${ci + 1} retry ${attempt}/${MAX_RETRIES - 1}…`,
            `Retrying — ${allResults.length} words collected so far`
          );
          await new Promise(r => setTimeout(r, 1200 * attempt));
        }

        try {
          const res = await fetch('https://api.hyperbolic.xyz/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
            body: JSON.stringify({
              model: selectedModel,
              messages: [
                { role: 'system', content: buildSystemPrompt() },
                { role: 'user',   content: buildUserPrompt(chunks[ci], opts, ci, totalChunks) }
              ],
              max_tokens: 8000,
              temperature: isThinking ? 0.5 : 0.15,
            })
          });

          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error?.message || `HTTP ${res.status}: ${res.statusText}`);
          }

          const data = await res.json();
          const raw  = data.choices?.[0]?.message?.content || '';
          vocab = parseVocab(raw);
          lastErr = null;
          break;
        } catch(retryErr) {
          lastErr = retryErr;
          if (retryErr.message.startsWith('HTTP 4') || retryErr.message.startsWith('HTTP 5')) throw retryErr;
        }
      }

      if (lastErr) {
        console.warn(`Chunk ${ci + 1} failed after ${MAX_RETRIES} attempts:`, lastErr.message);
        setLoading(true,
          `Chunk ${ci + 1} skipped, continuing…`,
          `${allResults.length} words so far`
        );
        await new Promise(r => setTimeout(r, 600));
        continue;
      }

      for (const v of vocab) {
        const k = (v.word || '').toLowerCase().trim();
        if (k && !seen.has(k)) { seen.add(k); allResults.push(v); }
      }
    }

    if (!allResults.length) throw new Error('No vocabulary extracted. Try a different video or model.');

    allVocab = allResults;
    setLoading(false);
    renderResults();
    setTimeout(() => document.getElementById('results').scrollIntoView({ behavior:'smooth', block:'start' }), 100);

  } catch(e) {
    setLoading(false);
    showError('Error: ' + e.message);
  }
}

// ═══════════════════════════════════════════════════
function buildSystemPrompt() {
  return `You are an expert linguist, language educator, and English teacher specialising in Australian and British English. You have mastered seven interconnected skills:

SKILL 1 — NATIVE SPEAKER INTUITION
You think and explain like a native Australian/British English speaker, not a textbook. You know the difference between how words appear on paper and how they actually sound in real conversation. Your definitions and examples reflect real, lived, colloquial use.

SKILL 2 — CONTEXTUAL GROUNDING
Every word you extract is anchored to the specific transcript. You write definitions that reflect how the word is used in this video's context, not just its dictionary meaning. You extract — you don't invent.

SKILL 3 — CEFR-CALIBRATED LEVELLING
You level words precisely against the CEFR framework. You never over-level or under-level. You weigh frequency in everyday speech, not academic writing. Everyday words used in uncommon ways are flagged at the appropriate higher level.

SKILL 4 — NATURAL INDONESIAN TRANSLATION
Your Indonesian sounds like how educated Indonesians actually speak — not Google Translate, not stiff dictionary prose. You capture nuance, tone, and register. You use natural colloquial Indonesian where appropriate; formal Indonesian where required. Your translations convey the full flavour of the original, including humour and register shifts.

SKILL 5 — REGISTER & DIALECTAL AWARENESS
You flag whether a word is formal, informal, colloquial, slang, or domain-specific. You note when something is distinctly Australian (brekkie, arvo, fair dinkum, reckon, no worries) or British (brilliant, knackered, cheers, bloke, gutted) versus general English.

SKILL 6 — NATURAL EXAMPLE CRAFTING
Your example sentences feel like something a native speaker would actually say — casual, grounded, alive. Not textbook. Not formal. They reveal the word in its natural habitat.

SKILL 7 — COMPREHENSIVE MINING
You don't skim for easy wins. You mine the transcript for multi-word expressions, phrasal verbs, idioms, collocations, and culturally loaded phrases that learners would genuinely struggle with. You surface the hidden vocabulary as much as the obvious.

You output ONLY valid JSON. No markdown code fences, no explanations, no preamble, no postscript. Start with [ and end with ].`;
}

// ═══════════════════════════════════════════════════
//  USER PROMPT (per chunk)
// ═══════════════════════════════════════════════════
function buildUserPrompt(transcript, opts, chunkIndex, totalChunks) {
  const chunkNote = totalChunks > 1
    ? `\n[CHUNK ${chunkIndex + 1} of ${totalChunks} — extract ALL notable vocabulary from this segment]\n`
    : '';
  return `Analyse this English transcript and extract vocabulary that will genuinely help an Indonesian learner of English. Prioritise Australian and British English expressions.
${chunkNote}
TRANSCRIPT:
"""
${transcript}
"""

REQUIRED JSON FIELDS for every item:
- "word": the word, phrase, or expression exactly as it appears in natural English
- "type": one of → noun | verb | adjective | adverb | idiom | phrasal_verb | slang | expression | collocation
- "level": CEFR level → beginner (A1–A2) | intermediate (B1–B2) | advanced (C1–C2)
${opts.ipa ? '- "ipa": IPA transcription using Australian/British pronunciation (string)' : '- "ipa": null'}
- "definition_en": natural, clear English definition as if explaining to a B1 learner — conversational, 1–2 sentences.
- "definition_id": Indonesian translation — sounds like how educated Indonesians actually speak. NOT Google Translate.
${opts.examples ? `- "example": native-sounding sentence. Wrap target word in **double asterisks**.
- "translation_id": natural Indonesian translation of the example.` : '- "example": null\n- "translation_id": null'}
${opts.freq ? '- "frequency": times this appears in this chunk (integer, min 1)' : '- "frequency": 1'}
${opts.notes ? '- "notes": one concise tip for Indonesian learners — usage trap, cultural note, or register warning. 1–2 sentences max.' : '- "notes": null'}
${opts.register ? '- "register": formal | informal | colloquial | neutral | academic | vulgar' : '- "register": "neutral"'}
- "dialect": australian | british | american | general

EXTRACTION RULES:
- Extract 30–50 items from this chunk (be thorough)
- No duplicates within this chunk
- Cover ALL three levels: beginner, intermediate, AND advanced
- ${opts.idioms  ? 'INCLUDE idioms — especially Aussie/British' : 'Skip idioms'}
- ${opts.phrasal ? 'INCLUDE phrasal verbs (e.g. "chuck in", "suss out", "crack on")' : 'Skip phrasal verbs'}
- ${opts.slang   ? 'INCLUDE slang and colloquial expressions' : 'Skip slang'}
- Only extract what ACTUALLY APPEARS in this chunk
- definition_id and translation_id must NOT sound like machine-translated. Use natural connectors (yang, sih, nih, memang).

Output ONLY the JSON array. Start with [ end with ].`;
}



// ═══════════════════════════════════════════════════
//  PARSER — robust multi-strategy JSON extractor
// ═══════════════════════════════════════════════════
function normaliseVocabArray(arr) {
  const seen = new Set();
  return arr.filter(v => {
    if (!v || typeof v !== 'object') return false;
    const k = (v.word || '').toLowerCase().trim();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    v.level   = (v.level   || 'intermediate').toLowerCase();
    v.type    = (v.type    || 'word').toLowerCase().replace(/ /g, '_');
    v.dialect = v.dialect || 'general';
    return true;
  });
}

function repairJSON(str) {
  str = str.replace(/,\s*([}\]])/g, '$1');
  str = str.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ' ');
  str = str.replace(/("(?:[^"\\]|\\.)*")|(\n)/g, (m, quoted, nl) => quoted ? quoted : ' ');
  const opens  = (str.match(/\{/g) || []).length;
  const closes = (str.match(/\}/g) || []).length;
  if (opens > closes) {
    str = str.replace(/,?\s*\{[^{}]*$/, '');
    str = str.replace(/,\s*$/, '');
    if (!str.endsWith(']')) str += ']';
  }
  return str;
}

function extractJSONArray(text) {
  const start = text.indexOf('[');
  const end   = text.lastIndexOf(']');
  if (start !== -1 && end > start) {
    return text.substring(start, end + 1);
  }
  const objStart = text.indexOf('{');
  if (objStart !== -1) {
    return '[' + text.substring(objStart) + ']';
  }
  return null;
}

function parseVocab(raw) {
  let text = raw.trim();
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  text = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '');
  text = text.trim();

  const jsonStr = extractJSONArray(text);
  if (!jsonStr) {
    throw new Error('No JSON array found in response. Model may have returned plain text — try again.');
  }

  try {
    const arr = JSON.parse(jsonStr);
    if (Array.isArray(arr)) return normaliseVocabArray(arr);
  } catch(e1) {}

  try {
    const fixed = repairJSON(jsonStr);
    const arr = JSON.parse(fixed);
    if (Array.isArray(arr)) return normaliseVocabArray(arr);
  } catch(e2) {}

  try {
    const objects = [];
    const objRegex = /\{(?:[^{}]|\{[^{}]*\})*\}/g;
    let match;
    while ((match = objRegex.exec(jsonStr)) !== null) {
      try {
        const obj = JSON.parse(match[0]);
        if (obj && obj.word) objects.push(obj);
      } catch(e) {}
    }
    if (objects.length > 0) return normaliseVocabArray(objects);
  } catch(e3) {}

  throw new Error('JSON parse failed after all repair attempts. Try a different model or split your text.');
}

// ═══════════════════════════════════════════════════
//  RENDER RESULTS
// ═══════════════════════════════════════════════════
function renderResults() {
  document.getElementById('results').style.display = 'block';

  const beg = allVocab.filter(v => v.level === 'beginner').length;
  const int = allVocab.filter(v => v.level === 'intermediate').length;
  const adv = allVocab.filter(v => v.level === 'advanced').length;
  const sp  = allVocab.filter(v => ['idiom','phrasal_verb','slang','expression'].includes(v.type)).length;
  const au  = allVocab.filter(v => ['australian','british'].includes(v.dialect)).length;

  document.getElementById('stats-row').innerHTML = `
    <div class="stat-card"><div class="stat-num" style="color:var(--c-blue)">${allVocab.length}</div><div class="stat-label">Total</div></div>
    <div class="stat-card"><div class="stat-num" style="color:var(--c-green)">${beg}</div><div class="stat-label">Beginner</div></div>
    <div class="stat-card"><div class="stat-num" style="color:var(--c-amber)">${int}</div><div class="stat-label">Intermed.</div></div>
    <div class="stat-card"><div class="stat-num" style="color:var(--c-red)">${adv}</div><div class="stat-label">Advanced</div></div>
    <div class="stat-card"><div class="stat-num" style="color:var(--c-purple)">${sp}</div><div class="stat-label">Idiom/Slang</div></div>
    <div class="stat-card"><div class="stat-num" style="color:var(--c-cyan)">${au}</div><div class="stat-label">AU / UK</div></div>`;

  renderVocab();
  updateSavedUI();
}

function getFiltered() {
  let list = allVocab;
  if (['beginner','intermediate','advanced'].includes(currentFilter)) {
    list = list.filter(v => v.level === currentFilter);
  } else if (currentFilter === 'idiom') {
    list = list.filter(v => ['idiom','expression'].includes(v.type));
  } else if (currentFilter === 'phrasal') {
    list = list.filter(v => v.type === 'phrasal_verb');
  } else if (currentFilter === 'slang') {
    list = list.filter(v => v.type === 'slang');
  }
  if (currentSearch) {
    const q = currentSearch.toLowerCase();
    list = list.filter(v =>
      (v.word || '').toLowerCase().includes(q) ||
      (v.definition_en || '').toLowerCase().includes(q) ||
      (v.definition_id || '').toLowerCase().includes(q) ||
      (v.notes || '').toLowerCase().includes(q)
    );
  }
  return list;
}

function renderVocab() {
  const list   = getFiltered();
  const grid   = document.getElementById('vocab-grid');
  const listEl = document.getElementById('vocab-list');
  const noRes  = document.getElementById('no-results');

  if (!list.length) {
    grid.innerHTML = ''; listEl.innerHTML = '';
    noRes.style.display = 'block'; return;
  }
  noRes.style.display = 'none';
  const maxFreq = Math.max(...allVocab.map(v => v.frequency || 1), 1);

  grid.innerHTML = list.map((v, i) => {
    const saved = savedWords.some(s => s.word === v.word);
    const tb = typeBadge(v.type);
    const lb = levelBadge(v.level);
    const db = dialectBadge(v.dialect);
    const rb = registerBadge(v.register);
    const ex = (v.example || '').replace(/\*\*(.+?)\*\*/g, '<em>$1</em>');
    const fp = Math.round(((v.frequency || 1) / maxFreq) * 100);

    return `<div class="vocab-card" data-level="${v.level}" style="animation-delay:${i * 0.022}s">
      <div class="card-top">
        <div>
          <div class="word">${esc(v.word)}</div>
          <div class="word-badges">${lb}${tb}${db}</div>
        </div>
        <div class="card-actions">
          <button class="card-btn" onclick="speakWord('${esc(v.word).replace(/'/g,"\\'")}','${dialectLang(v.dialect)}')" title="Pronounce">🔊</button>
          <button class="card-btn ${saved ? 'saved' : ''}" onclick="toggleSave(this,'${esc(v.word).replace(/'/g,"\\'")}',${allVocab.indexOf(v)})" title="Save">⭐</button>
        </div>
      </div>
      ${v.ipa ? `<div class="ipa">/${v.ipa}/</div>` : ''}
      <div class="def-en">${esc(v.definition_en || '')}</div>
      <div class="def-id">🇮🇩 ${esc(v.definition_id || '')}</div>
      ${rb ? `<div>${rb}</div>` : ''}
      ${v.example ? `
        <div class="divider"></div>
        <div class="ex-label">Example</div>
        <div class="ex-text">${ex}</div>
        ${v.translation_id ? `<div class="ex-id">🇮🇩 ${esc(v.translation_id)}</div>` : ''}
      ` : ''}
      ${v.notes ? `<div class="notes">💡 ${esc(v.notes)}</div>` : ''}
      ${v.frequency ? `<div class="freq-row"><span class="freq-lbl">×${v.frequency}</span><div class="freq-track"><div class="freq-fill" style="width:${fp}%"></div></div></div>` : ''}
    </div>`;
  }).join('');

  listEl.innerHTML = list.map((v, i) => {
    const saved = savedWords.some(s => s.word === v.word);
    return `<div class="list-item" data-level="${v.level}" style="animation-delay:${i * 0.012}s">
      <div class="li-word">${esc(v.word)}${v.ipa ? ` <span style="font-size:10px;color:var(--t-tertiary);font-family:monospace;">/${v.ipa}/</span>` : ''}</div>
      <div class="li-type">${typeBadge(v.type)}</div>
      <div class="li-def">${esc(v.definition_en || '')}</div>
      <div class="li-actions">
        <button class="card-btn ${saved ? 'saved' : ''}" onclick="toggleSave(this,'${esc(v.word).replace(/'/g,"\\'")}',${allVocab.indexOf(v)})" title="Save">⭐</button>
      </div>
    </div>`;
  }).join('');
}

function dialectLang(d) {
  if (d === 'australian') return 'en-AU';
  if (d === 'british')    return 'en-GB';
  return 'en-AU';
}

function levelBadge(l) {
  const cls   = { beginner: 'b-beg', intermediate: 'b-int', advanced: 'b-adv' };
  const label = { beginner: 'A1–A2', intermediate: 'B1–B2', advanced: 'C1–C2' };
  return `<span class="badge ${cls[l] || 'b-type'}">${label[l] || l}</span>`;
}

function typeBadge(t) {
  const map = {
    idiom:       ['b-idiom',  'idiom'],
    phrasal_verb:['b-phrasal','phrasal'],
    slang:       ['b-slang',  'slang'],
    expression:  ['b-idiom',  'expr'],
    collocation: ['b-type',   'colloc'],
  };
  if (map[t]) return `<span class="badge ${map[t][0]}">${map[t][1]}</span>`;
  return `<span class="badge b-type">${(t || 'word').replace(/_/g,' ')}</span>`;
}

function dialectBadge(d) {
  if (d === 'australian') return `<span class="badge b-aussie">🇦🇺 aussie</span>`;
  if (d === 'british')    return `<span class="badge b-type">🇬🇧 british</span>`;
  return '';
}

function registerBadge(r) {
  if (!r || r === 'neutral' || r === 'general') return '';
  const map = { formal: 'reg-formal', informal: 'reg-informal', colloquial: 'reg-colloquial', academic: 'reg-formal', vulgar: 'reg-informal' };
  return `<span class="register-tag ${map[r] || 'reg-informal'}">${r}</span>`;
}

function esc(s) {
  return (s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ═══════════════════════════════════════════════════
//  FILTERS & VIEWS
// ═══════════════════════════════════════════════════
function setFilter(btn, f) {
  currentFilter = f;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderVocab();
}

function searchVocab(q) { currentSearch = q; renderVocab(); }

function setView(v) {
  currentView = v;
  document.getElementById('vbtn-grid').classList.toggle('active', v === 'grid');
  document.getElementById('vbtn-list').classList.toggle('active', v === 'list');
  document.getElementById('vocab-grid').classList.toggle('hidden', v !== 'grid');
  const listEl = document.getElementById('vocab-list');
  listEl.style.display = v === 'list' ? 'flex' : 'none';
}

// ═══════════════════════════════════════════════════
//  SAVE / SAVED PANEL
// ═══════════════════════════════════════════════════
function toggleSave(btn, word, idx) {
  const v  = allVocab[idx];
  const ei = savedWords.findIndex(s => s.word === word);
  if (ei >= 0) { savedWords.splice(ei, 1); btn.classList.remove('saved'); }
  else         { savedWords.push(v);        btn.classList.add('saved'); }
  localStorage.setItem('vocabrian_saved', JSON.stringify(savedWords));
  updateSavedUI();
}

function updateSavedUI() {
  document.getElementById('saved-count').textContent = savedWords.length;
  const list = document.getElementById('sp-list');
  if (!savedWords.length) {
    list.innerHTML = '<div class="sp-empty">No saved words yet.<br>Tap ⭐ on any card to save it.</div>';
    return;
  }
  list.innerHTML = savedWords.map((v, i) => `
    <div class="sp-item">
      <div class="sp-item-word">${esc(v.word)}</div>
      ${levelBadge(v.level)}
      ${dialectBadge(v.dialect)}
      <button class="sp-rm" onclick="removeSaved(${i})">×</button>
    </div>`).join('');
}

function removeSaved(i) {
  savedWords.splice(i, 1);
  localStorage.setItem('vocabrian_saved', JSON.stringify(savedWords));
  updateSavedUI(); renderVocab();
}

function clearSaved() {
  if (!confirm('Clear all saved vocabulary?')) return;
  savedWords = [];
  localStorage.setItem('vocabrian_saved', JSON.stringify(savedWords));
  updateSavedUI(); renderVocab();
}

function toggleSavedPanel() {
  document.getElementById('saved-panel').classList.toggle('open');
}

// ═══════════════════════════════════════════════════
//  SPEECH (prefer Aussie/British voices)
// ═══════════════════════════════════════════════════
function speakWord(word, lang) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(word);
  const voices = speechSynthesis.getVoices();
  const preferred = voices.find(v => v.lang === lang) ||
                    voices.find(v => v.lang.startsWith('en-AU')) ||
                    voices.find(v => v.lang.startsWith('en-GB')) ||
                    voices.find(v => v.lang.startsWith('en'));
  if (preferred) u.voice = preferred;
  u.lang = lang; u.rate = 0.88; u.pitch = 1;
  speechSynthesis.speak(u);
}

// ═══════════════════════════════════════════════════
//  QUIZ
// ═══════════════════════════════════════════════════
function openQuiz() {
  if (allVocab.length < 4) { alert('Need at least 4 words to start a quiz.'); return; }
  quizData  = shuffle([...allVocab]).slice(0, Math.min(10, allVocab.length));
  quizIndex = 0; quizScore = 0;
  document.getElementById('quiz-modal').classList.add('open');
  showQuizQuestion();
}

function closeQuiz() {
  document.getElementById('quiz-modal').classList.remove('open');
}

function showQuizQuestion() {
  const v = quizData[quizIndex];
  const progress = ((quizIndex) / quizData.length) * 100;
  const others   = allVocab.filter(x => x.word !== v.word);
  const distractors = shuffle([...others]).slice(0, 3).map(x => x.definition_en);
  const opts = shuffle([v.definition_en, ...distractors]);

  document.getElementById('quiz-content').innerHTML = `
    <h2>Quick Quiz</h2>
    <p class="modal-sub">Choose the correct definition</p>
    <div class="qprog">
      <div class="qbar-w"><div class="qbar-f" style="width:${progress}%"></div></div>
      <span class="qctr">${quizIndex + 1} / ${quizData.length}</span>
    </div>
    <div class="quiz-word">${esc(v.word)}</div>
    ${v.ipa ? `<div style="text-align:center;font-size:var(--fs-xs);color:var(--t-tertiary);margin-bottom:0.5rem;font-family:monospace;">/${v.ipa}/</div>` : ''}
    <div class="quiz-opts">
      ${opts.map(o => `<button class="qopt" onclick="checkQuizAnswer(this,'${esc(o)}','${esc(v.definition_en)}')">${esc(o)}</button>`).join('')}
    </div>`;
}

function checkQuizAnswer(btn, chosen, correct) {
  document.querySelectorAll('.qopt').forEach(b => b.disabled = true);
  const isRight = chosen === correct;
  btn.classList.add(isRight ? 'correct' : 'wrong');
  if (!isRight) {
    document.querySelectorAll('.qopt').forEach(b => {
      if (b.textContent === correct) b.classList.add('correct');
    });
  }
  if (isRight) quizScore++;
  setTimeout(() => {
    quizIndex++;
    if (quizIndex < quizData.length) showQuizQuestion();
    else showQuizScore();
  }, 1400);
}

function showQuizScore() {
  const pct = Math.round((quizScore / quizData.length) * 100);
  const fb  = pct >= 80 ? '🎉 Ripper result! You nailed it.' : pct >= 60 ? '👍 Not bad! Keep at it.' : '📚 Keep studying — you\'ll get there.';
  const col = pct >= 80 ? 'var(--c-green)' : pct >= 60 ? 'var(--c-amber)' : 'var(--c-red)';
  document.getElementById('quiz-content').innerHTML = `
    <div style="text-align:center;padding:1rem 0;">
      <div class="qscore-big" style="color:${col}">${pct}%</div>
      <div class="qfeedback">${fb}<br><br>You got <strong>${quizScore}</strong> out of <strong>${quizData.length}</strong> right.</div>
      <button class="btn-primary" onclick="openQuiz()" style="margin-bottom:0.75rem;">🔄 Try Again</button>
      <br><button class="btn-sm" onclick="closeQuiz()">Close</button>
    </div>`;
}

// ═══════════════════════════════════════════════════
//  LOADING / ERROR
// ═══════════════════════════════════════════════════
function setLoading(show, text, step) {
  document.getElementById('loading').style.display = show ? 'block' : 'none';
  document.getElementById('analyze-btn').disabled  = show;
  if (!show) document.getElementById('thinking-badge').style.display = 'none';
  if (text) document.getElementById('loading-text').textContent = text;
  if (step) document.getElementById('loading-step').textContent = step;
}

function showError(msg) {
  const el = document.getElementById('error-box');
  el.style.display = 'block'; el.textContent = msg;
}

// ═══════════════════════════════════════════════════
//  EXPORT — CSV
// ═══════════════════════════════════════════════════
function exportCSV(src) {
  const data = src || allVocab;
  if (!data.length) return;
  const h = ['Word','Type','Level','Dialect','Register','IPA','Definition (EN)','Definition (ID)','Example','Example (ID)','Frequency','Notes'];
  const rows = data.map(v => [
    v.word, v.type, v.level, v.dialect||'', v.register||'', v.ipa||'',
    v.definition_en||'', v.definition_id||'',
    (v.example||'').replace(/\*\*/g,''), v.translation_id||'',
    v.frequency||'', v.notes||''
  ].map(c => `"${(c+'').replace(/"/g,'""')}"`).join(','));
  dl('vocabrian_vocab.csv', [h.join(','), ...rows].join('\n'), 'text/csv');
}

// ═══════════════════════════════════════════════════
//  EXPORT — ANKI
// ═══════════════════════════════════════════════════
function exportAnki(src) {
  const data = src || allVocab;
  if (!data.length) return;
  const rows = data.map(v => {
    const front = `${v.word}${v.ipa ? ` <span style='color:#8994bb;font-size:0.85em'>/${v.ipa}/</span>` : ''}${v.dialect && v.dialect !== 'general' ? ` <span style='color:#00d4ff;font-size:0.8em'>[${v.dialect}]</span>` : ''}`;
    const back = [
      `<div style='color:#f2f4ff;font-size:1.05em;font-weight:600'>${v.definition_en || ''}</div>`,
      `<div style='color:#8994bb;font-style:italic;margin-top:4px'>${v.definition_id || ''}</div>`,
      v.example ? `<div style='margin-top:8px;padding:6px;background:rgba(79,142,247,0.1);border-left:2px solid #4f8ef7;border-radius:4px'>${(v.example || '').replace(/\*\*(.+?)\*\*/g, '<u>$1</u>')}</div>` : '',
      v.translation_id ? `<div style='color:#8994bb;font-style:italic;font-size:0.9em;margin-top:3px'>${v.translation_id}</div>` : '',
      v.notes ? `<div style='color:#525a7a;font-size:0.85em;margin-top:6px'>💡 ${v.notes}</div>` : '',
      `<div style='color:#2e3456;font-size:0.8em;margin-top:8px'>[${v.level}] [${v.type}]</div>`
    ].filter(Boolean).join('');
    return `"${front.replace(/"/g,'""')}"\t"${back.replace(/"/g,'""')}"`;
  });
  dl('vocabrian_anki.txt', rows.join('\n'), 'text/plain');
}

// ═══════════════════════════════════════════════════
//  EXPORT — PDF
// ═══════════════════════════════════════════════════
async function exportPDF(src) {
  const data = src || allVocab;
  if (!data.length) { alert('No vocabulary to export.'); return; }
  if (typeof window.jspdf === 'undefined') {
    alert('PDF library loading — please wait a moment and try again.');
    return;
  }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = 210, margin = 15, cw = W - margin * 2;
  let y = margin;

  doc.setFillColor(6,7,15);
  doc.rect(0,0,W,30,'F');
  doc.setFillColor(79,142,247);
  doc.rect(0,28,W,1,'F');
  doc.setTextColor(255,255,255);
  doc.setFontSize(18); doc.setFont('helvetica','bold');
  doc.text('Vocabrian — Vocabulary Report', margin, 17);
  doc.setFontSize(8); doc.setFont('helvetica','normal');
  doc.setTextColor(130,146,184);
  doc.text(`${data.length} words  ·  Aussie & British English Focus  ·  ${new Date().toLocaleDateString('en-AU',{year:'numeric',month:'long',day:'numeric'})}`, margin, 25);
  y = 38;

  const beg = data.filter(v => v.level==='beginner').length;
  const int = data.filter(v => v.level==='intermediate').length;
  const adv = data.filter(v => v.level==='advanced').length;
  const sp  = data.filter(v => ['idiom','phrasal_verb','slang'].includes(v.type)).length;
  const au  = data.filter(v => ['australian','british'].includes(v.dialect)).length;
  const stats = [
    ['Total',data.length,[79,142,247]],['Beginner',beg,[52,217,165]],
    ['Intermediate',int,[245,166,35]],['Advanced',adv,[255,107,107]],
    ['Idiom/Slang',sp,[167,139,250]],['AU/UK',au,[0,212,255]],
  ];
  const sw = cw / stats.length;
  stats.forEach(([label,val,rgb],i) => {
    const x = margin + i*sw;
    doc.setFillColor(22,25,48); doc.roundedRect(x,y,sw-2,16,2,2,'F');
    doc.setTextColor(...rgb); doc.setFontSize(13); doc.setFont('helvetica','bold');
    doc.text(String(val),x+sw/2-1,y+9,{align:'center'});
    doc.setTextColor(130,146,184); doc.setFontSize(6); doc.setFont('helvetica','normal');
    doc.text(label.toUpperCase(),x+sw/2-1,y+14,{align:'center'});
  });
  y += 22;

  const levelOrder = ['beginner','intermediate','advanced'];
  const levelColors = {beginner:[52,217,165],intermediate:[245,166,35],advanced:[255,107,107]};

  for (const level of levelOrder) {
    const group = data.filter(v => v.level===level);
    if (!group.length) continue;
    if (y>260){doc.addPage();y=margin;}
    doc.setFillColor(...levelColors[level]);
    doc.rect(margin,y,cw,7,'F');
    doc.setTextColor(0,0,0); doc.setFontSize(8); doc.setFont('helvetica','bold');
    doc.text(`${level.toUpperCase()} (${group.length} words)`, margin+3, y+5);
    y+=10;

    for (const v of group) {
      const lines = [];
      const dialectStr = v.dialect&&v.dialect!=='general'?` [${v.dialect.toUpperCase()}]`:'';
      lines.push({text:v.word+dialectStr+(v.ipa?`  /${v.ipa}/`:''),bold:true,size:11,color:[220,226,240]});
      if (v.type) lines.push({text:`[${v.type.replace(/_/g,' ')}]${v.register&&v.register!=='neutral'?`  register: ${v.register}`:''}`,size:7.5,color:[100,110,150]});
      if (v.definition_en) lines.push({text:`EN: ${v.definition_en}`,size:9,color:[180,190,215]});
      if (v.definition_id) lines.push({text:`ID: ${v.definition_id}`,size:9,color:[130,145,175],italic:true});
      if (v.example)       lines.push({text:`Ex: ${v.example.replace(/\*\*/g,'')}`,size:8.5,color:[140,155,200]});
      if (v.notes)         lines.push({text:`💡 ${v.notes}`,size:8,color:[100,115,145],italic:true});

      let blockH = 4;
      for (const line of lines) {
        const wrapped = doc.splitTextToSize(line.text, cw-8);
        blockH += wrapped.length*(line.size*0.4+0.8)+0.5;
      }
      blockH += 3;
      if (y+blockH>282){doc.addPage();y=margin;}
      doc.setFillColor(11,13,26); doc.roundedRect(margin,y,cw,blockH,2,2,'F');
      doc.setFillColor(...levelColors[level]); doc.rect(margin,y,2,blockH,'F');

      let ty = y+5;
      for (const line of lines) {
        doc.setFontSize(line.size);
        doc.setFont('helvetica',line.italic?'italic':(line.bold?'bold':'normal'));
        doc.setTextColor(...line.color);
        const wrapped = doc.splitTextToSize(line.text, cw-8);
        for (const wl of wrapped) { doc.text(wl, margin+5, ty); ty += line.size*0.4+0.8; }
        ty += 0.5;
      }
      y += blockH+2;
    }
    y += 4;
  }

  const totalPages = doc.getNumberOfPages();
  for (let p=1;p<=totalPages;p++) {
    doc.setPage(p);
    doc.setFillColor(6,7,15); doc.rect(0,289,W,10,'F');
    doc.setTextColor(60,75,110); doc.setFontSize(7); doc.setFont('helvetica','normal');
    doc.text('Generated by Vocabrian · Australian & British English Focus', margin, 295);
    doc.text(`Page ${p} of ${totalPages}`, W-margin, 295, {align:'right'});
  }
  doc.save('vocabrian_vocab.pdf');
}

// ═══════════════════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════════════════
function dl(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content],{type}));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function shuffle(arr) {
  for (let i=arr.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [arr[i],arr[j]]=[arr[j],arr[i]];
  }
  return arr;
}

function exportSavedCSV()  { exportCSV(savedWords); }
function exportSavedAnki() { exportAnki(savedWords); }
function exportSavedPDF()  { exportPDF(savedWords); }

// Init
updateSavedUI();
