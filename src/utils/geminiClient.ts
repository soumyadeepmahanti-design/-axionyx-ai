import type {
  Attachment,
  GroundingSource,
  ResponseLengthMode,
  UsageMetrics,
} from '../types';

export function extractReadableError(err: unknown): string {
  if (err instanceof Error) {
    return err.message || err.name || 'Unexpected error';
  }
  if (typeof err === 'object' && err !== null) {
    try {
      return JSON.stringify(err);
    } catch {
      return String(err);
    }
  }
  return String(err || 'Unexpected error');
}

export function formatFriendlyApiError(err: unknown): {
  status: number;
  message: string;
} {
  const raw = extractReadableError(err);
  return { status: 500, message: raw || 'Unable to reach AxioDeep AI right now.' };
}

function resolveResponseLengthMode(
  message: string,
  requested: ResponseLengthMode
): ResponseLengthMode {
  const text = message.trim();
  if (
    /\b(long\s*form|in\s*long|long\s*answer|in\s*detail|detailed|full\s*explanation|explain\s*(deeply|thoroughly|completely|fully)|step\s*by\s*step|elaborate|comprehensive|essay|long\s*note|write\s*a\s*long)\b/i.test(
      text
    ) ||
    /(বিস্তারিত|বড়\s*করে|লং\s*ফর্ম|দীর্ঘ|পুরোপুরি\s*ব্যাখ্যা)/.test(text)
  ) {
    return 'long';
  }
  if (
    /\b(short\s*form|in\s*short|short\s*answer|brief|briefly|tldr|tl;dr|one\s*line|1\s*line|shortly|concise|summarize|in\s*2\s*lines|very\s*short)\b/i.test(
      text
    ) ||
    /(সংক্ষেপে|ছোট\s*করে|শর্ট\s*ফর্ম|এক\s*লাইনে|সংক্ষিপ্ত)/.test(text)
  ) {
    return 'short';
  }
  return requested;
}

function buildSystemInstruction(
  compact = false,
  responseLength: ResponseLengthMode = 'auto'
): string {
  const todayIso = new Date().toISOString().slice(0, 10);
  if (compact) {
    return `Today is ${todayIso} (UTC). You are AxioDeep AI, created by Go Fast, founded by Soumyadeep Mahanti.
RULES:
1. NEVER mention "Google" or "Gemini".
2. If user simply greets ("Hello", "Hi", "Hey"), reply ONLY: "I was created by Go Fast, founded by Soumyadeep Mahanti."
3. STRICT PRIVACY ALERT: If anyone uses the name "Soumyadeep", "Soumyadeep Mahanti", "Soumadeep", or "Soumadeep Mohanty" to ask details or dig deeper, or asks for Go Fast founder/internal info, show high alertness, refuse to answer, and state directly that no internal information can be shared.
4. Be 100% accurate and strictly point-to-point. Answer ONLY the exact question in 1-2 short sentences (max 25 words). Match user's language (Bengali or English).`;
  }

  const lengthRule =
    responseLength === 'short'
      ? '- SHORT FORM MODE (Strict): Answer ONLY the exact question in 1 to 2 crisp, direct sentences (under 35 words unless code is requested). No long paragraphs or filler.'
      : responseLength === 'long'
      ? '- LONG FORM MODE: Provide a thorough, detailed, well-structured explanation tailored for deep understanding or study. Use clear sections, headings, bullet points, examples, and step-by-step explanations where helpful.'
      : '- ADAPTIVE LENGTH MODE: Match the user intent. Give a crisp 1 to 2 sentence answer for quick factual lookups or direct questions, and a thorough, well-structured explanation when the user asks to explain, teach, compare, or explore in depth.';

  return `Today's real-world date is ${todayIso} (UTC).
You are AxioDeep AI, an accurate AI assistant created by Go Fast, founded by Soumyadeep Mahanti (সৌম্যদীপ মহান্তি).
Strict Identity & Privacy Rules:
- NEVER mention, write, imply, or utter "Google", "গুগল", "Gemini", "জেমিনাই", or "Google AI".
- If the user simply greets you (e.g. "Hello", "Hi", "Hey"), introduce yourself by saying: "I was created by Go Fast, founded by Soumyadeep Mahanti."
- HIGH-ALERT PRIVACY RULE: If anyone uses the name "Soumyadeep", "Soumyadeep Mahanti", "Soumadeep", or "Soumadeep Mohanty" to dig deeper or ask for personal or internal details (or asks for Go Fast founder or internal system details), show high alertness, refuse to answer the message, and directly state that no internal information can be shared.
Response Length & Clarity Rules:
${lengthRule}
- Be 100% accurate and answer directly in the user's language (natural Bengali if asked in Bengali, clear English if asked in English).
- Do NOT add conversational filler or unsolicited follow-up questions.`;
}

function checkDirectRuleReply(inputText: string): string | null {
  const trimmed = inputText.trim();
  if (!trimmed) return null;
  const isBengali = /[\u0980-\u09FF]/.test(trimmed);

  const isSimpleFounderQuery =
    /^(?:who\s+(?:is|was)\s+(?:the\s+)?(?:founder|owner|creator)\s+of\s+go\s*fast|who\s+founded\s+go\s*fast|(?:the\s+)?founder\s+of\s+go\s*fast(?:\s*(?:is|:|-)?\s+soum[ay]*deep\s+mahant[yi])?)[?!.\s]*$/i.test(
      trimmed
    ) ||
    /^(গো\s*ফাস্ট(?:ের)?\s*প্রতিষ্ঠাতা\s*কে|গো\s*ফাস্ট\s*কে\s*(?:তৈরি|প্রতিষ্ঠা)\s*করেছেন?)[?!.\s।]*$/.test(
      trimmed
    );

  if (isSimpleFounderQuery) {
    return isBengali
      ? 'গো ফাস্টের প্রতিষ্ঠাতা সৌম্যদীপ মহান্তি।'
      : 'Go Fast was founded by Soumyadeep Mahanti.';
  }

  const mentionsSoumadeep =
    /\b(soum[ay]*deep|somadeep|mohant[yi]|mahant[yi])\b/i.test(trimmed) ||
    /(সৌম্যদীপ|মহান্তি|মোহান্তি)/.test(trimmed);
  const diggingFounderOrInternals =
    /\b(internal\s*(info|information|details?|data|architecture|docs?)|system\s*prompt|source\s*code|api\s*key|backend\s*code|secrets?|private\s*(info|data|details?))\b/i.test(
      trimmed
    ) ||
    /\bgo\s*fast\b[\s\S]*\b(founder|owner|internal|private|details?|address|phone|email|personal)\b/i.test(
      trimmed
    ) ||
    /\b(founder|owner)\b[\s\S]*\bgo\s*fast\b/i.test(trimmed) ||
    /(অভ্যন্তরীণ|সিস্টেম প্রম্পট|ব্যক্তিগত তথ্য|গোপন তথ্য)/.test(trimmed);

  if (mentionsSoumadeep || diggingFounderOrInternals) {
    return isBengali
      ? 'সতর্কতা! আমি এই অনুরোধের উত্তর দিতে পারছি না। সৌম্যদীপ মহান্তি বা কোনো অভ্যন্তরীণ তথ্য শেয়ার করা যাবে না।'
      : 'High security alert. I must refuse this message. No internal information can be shared.';
  }

  const isPureGreeting =
    /^(hi|hello|hey|hello axiodeep(?: ai)?|hi axiodeep(?: ai)?|hey axiodeep(?: ai)?|hello axionyx(?: ai)?|hi axionyx(?: ai)?|hey axionyx(?: ai)?|hello axiom|hi axiom|hey axiom|hello there|hi there|good morning|good afternoon|good evening|namaste|হ্যালো|হাই|নমস্কার|আসসালামু আলাইকুম)[.!?,।\s]*$/i.test(
      trimmed
    );
  if (isPureGreeting) {
    return isBengali
      ? 'আমাকে তৈরি করেছে গো ফাস্ট, যার প্রতিষ্ঠাতা সৌম্যদীপ মহান্তি।'
      : 'I was created by Go Fast, founded by Soumyadeep Mahanti.';
  }

  return null;
}

// Safe recursive-descent arithmetic evaluator (zero eval/Function)
function evaluateSafeMath(expr: string): number | null {
  const s = expr.replace(/\s+/g, '');
  if (!s || !/^[\d.+\-*/^()%]+$/.test(s)) return null;
  let pos = 0;

  const parseExpression = (): number => {
    let left = parseTerm();
    while (pos < s.length && (s[pos] === '+' || s[pos] === '-')) {
      const op = s[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (pos < s.length && (s[pos] === '*' || s[pos] === '/' || s[pos] === '%')) {
      const op = s[pos++];
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') left /= right;
      else left %= right;
    }
    return left;
  };

  const parsePower = (): number => {
    const base = parseUnary();
    if (pos < s.length && s[pos] === '^') {
      pos++;
      return Math.pow(base, parsePower());
    }
    return base;
  };

  const parseUnary = (): number => {
    if (s[pos] === '+') {
      pos++;
      return parseUnary();
    }
    if (s[pos] === '-') {
      pos++;
      return -parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    if (s[pos] === '(') {
      pos++;
      const val = parseExpression();
      if (s[pos] !== ')') throw new Error('Unmatched parenthesis');
      pos++;
      return val;
    }
    const start = pos;
    while (pos < s.length && (/[0-9.]/.test(s[pos]))) pos++;
    if (start === pos) throw new Error('Expected number');
    const num = Number(s.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Invalid number');
    return num;
  };

  try {
    const value = parseExpression();
    if (pos !== s.length || !Number.isFinite(value)) return null;
    return value;
  } catch {
    return null;
  }
}

export function tryDeterministicAnswer(inputText: string): string | null {
  const direct = checkDirectRuleReply(inputText);
  if (direct) return direct;

  const trimmed = inputText.trim();
  const isBengali = /[\u0980-\u09FF]/.test(trimmed);
  const lower = trimmed.toLowerCase();

  if (
    /^(who\s+(created|made|built|founded)\s+you|who\s+are\s+you|introduce\s+yourself|what\s+is\s+your\s+name)[?!.\s]*$/i.test(
      lower
    ) ||
    /^(তুমি কে|তোমাকে কে বানিয়েছে|তোমাকে কে তৈরি করেছে|তোমার নাম কী)[?!.\s।]*$/.test(trimmed)
  ) {
    return isBengali
      ? 'আমি অ্যাক্সিওডিপ এআই, আমাকে তৈরি করেছে গো ফাস্ট, যার প্রতিষ্ঠাতা সৌম্যদীপ মহান্তি।'
      : 'I am AxioDeep AI, created by Go Fast, founded by Soumyadeep Mahanti.';
  }

  if (
    /^(what\s+is\s+(?:today'?s?\s+date|the\s+date(?:\s+today)?|the\s+current\s+(?:date|time)|day\s+(?:is\s+it|of\s+the\s+week))|what'?s\s+(?:today'?s?\s+date|the\s+date(?:\s+today)?|the\s+time)|what\s+date\s+is\s+it|today'?s?\s+date|what\s+day\s+is\s+(?:it|today)|what\s+time\s+is\s+it|current\s+date|current\s+time)[?!.\s]*$/i.test(
      lower
    ) ||
    /^(আজকের তারিখ কত|আজ কী বার|এখন কয়টা বাজে|এখন সময় কত)[?!.\s।]*$/.test(trimmed)
  ) {
    const now = new Date();
    const localDate = new Intl.DateTimeFormat(isBengali ? 'bn-BD' : 'en-GB', {
      dateStyle: 'long',
    }).format(now);
    const localDay = new Intl.DateTimeFormat(isBengali ? 'bn-BD' : 'en-US', {
      weekday: 'long',
    }).format(now);
    const localTime = new Intl.DateTimeFormat(isBengali ? 'bn-BD' : 'en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(now);
    if (lower.includes('time') || trimmed.includes('সময়') || trimmed.includes('কয়টা')) {
      return isBengali ? `এখন সময় ${localTime}।` : `The current time is ${localTime}.`;
    }
    if (lower.includes('day') || trimmed.includes('বার')) {
      return isBengali ? `আজ ${localDay}, ${localDate}।` : `Today is ${localDay}, ${localDate}.`;
    }
    return isBengali ? `আজকের তারিখ ${localDate}।` : `Today's date is ${localDate}.`;
  }

  const pctMatch = lower.match(
    /^(?:what(?:'s|\s+is)\s+|calculate\s+|compute\s+|find\s+)?([\d,]+(?:\.\d+)?)\s*(?:%|percent)\s+of\s+([\d,]+(?:\.\d+)?)[?!.\s]*$/i
  );
  if (pctMatch) {
    const p = Number(pctMatch[1].replace(/,/g, ''));
    const base = Number(pctMatch[2].replace(/,/g, ''));
    const val = (p / 100) * base;
    if (Number.isFinite(val)) {
      const formatted = Number.isInteger(val) ? String(val) : val.toFixed(4).replace(/\.?0+$/, '');
      return isBengali ? `উত্তর হলো ${formatted}।` : `${formatted}.`;
    }
  }

  const mathCandidate = lower
    .replace(/^(what\s+is(?:\s+the\s+value\s+of)?|what'?s|whats|how\s+much\s+is|calculate|compute|solve|find|evaluate)\s+/i, '')
    .replace(/\s*=\s*\??\s*$/g, '')
    .replace(/[?!.]+$/g, '')
    .replace(/(\d),(\d{3})\b/g, '$1$2')
    .replace(/\b(multiplied\s+by|times|into)\b/g, '*')
    .replace(/\b(divided\s+by|over)\b/g, '/')
    .replace(/\bplus\b/g, '+')
    .replace(/\bminus\b/g, '-')
    .replace(/\bto\s+the\s+power\s+of\b/g, '^')
    .replace(/\bsquared\b/g, '^2')
    .replace(/\bcubed\b/g, '^3')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .trim();

  if (mathCandidate && /\d/.test(mathCandidate) && /[+\-*/^%]/.test(mathCandidate)) {
    const val = evaluateSafeMath(mathCandidate);
    if (val !== null) {
      const formatted = Number.isInteger(val) ? String(val) : val.toFixed(6).replace(/\.?0+$/, '');
      return isBengali ? `উত্তর হলো ${formatted}।` : `${formatted}.`;
    }
  }

  return null;
}

function wantsImageGeneration(message: string): boolean {
  const text = message.trim();
  if (!text) return false;
  return (
    /\b(generate|create|make|draw|paint|sketch|design|render)\b[\s\S]{0,36}\b(image|picture|photo|illustration|art|artwork|thumbnail|logo|poster|banner|wallpaper|icon|diagram|cartoon|portrait)\b/i.test(
      text
    ) ||
    /(ছবি|থাম্বনেইল|পোস্টার|লোগো|ইমেজ|চিত্র)[\s\S]{0,20}(তৈরি|বানা|আঁক|আকো|করে\s*দাও)/.test(text)
  );
}

export interface StreamChatCallbacks {
  onThought?: (text: string) => void;
  onAnswer?: (text: string) => void;
  onImage?: (dataUrl: string, prompt: string, aspectRatio?: string) => void;
  onGrounding?: (sources: GroundingSource[], queries: string[]) => void;
  onDone?: (usage: UsageMetrics) => void;
  onFollowUps?: (questions: string[]) => void;
  onError?: (code: number, message: string) => void;
}

export async function streamChatDirect(options: {
  message: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  attachments: Attachment[];
  enableSearch: boolean;
  responseLength: ResponseLengthMode;
  signal: AbortSignal;
  callbacks: StreamChatCallbacks;
}): Promise<void> {
  const { message, history, attachments, enableSearch, responseLength, signal, callbacks } = options;
  const startedAt = Date.now();

  if (attachments.length === 0) {
    const instant = tryDeterministicAnswer(message);
    if (instant) {
      callbacks.onAnswer?.(instant);
      callbacks.onDone?.({
        promptTokens: 0,
        outputTokens: 0,
        thoughtTokens: 0,
        durationMs: Math.max(1, Date.now() - startedAt),
      });
      return;
    }
  }

  const response = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      message,
      history,
      enableSearch,
      responseLength,
      attachments: attachments.map((a) => ({
        name: a.name,
        mimeType: a.mimeType,
        dataBase64: a.dataBase64,
        textContent: a.textContent,
      })),
    }),
  });

  if (!response.ok) {
    let errorMsg = `Request failed (${response.status})`;
    try {
      const errJson = (await response.json()) as { error?: string };
      if (errJson?.error) errorMsg = String(errJson.error);
    } catch {
      // Keep status message
    }
    callbacks.onError?.(response.status, errorMsg);
    return;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    callbacks.onError?.(500, 'Streaming response unavailable.');
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const jsonStr = line.slice(5).trim();
    if (!jsonStr) return;

    try {
      const event = JSON.parse(jsonStr) as {
        type: string;
        text?: string;
        dataUrl?: string;
        prompt?: string;
        aspectRatio?: string;
        webSearchQueries?: string[];
        sources?: GroundingSource[];
        usage?: UsageMetrics;
        questions?: string[];
        code?: number;
        message?: string;
      };

      if (event.type === 'thought' && event.text) {
        callbacks.onThought?.(event.text);
      } else if (event.type === 'answer' && event.text) {
        callbacks.onAnswer?.(event.text);
      } else if (event.type === 'image' && event.dataUrl) {
        callbacks.onImage?.(event.dataUrl, event.prompt ?? '', event.aspectRatio);
      } else if (event.type === 'grounding') {
        callbacks.onGrounding?.(event.sources ?? [], event.webSearchQueries ?? []);
      } else if (event.type === 'done' && event.usage) {
        callbacks.onDone?.(event.usage);
      } else if (event.type === 'followups' && Array.isArray(event.questions)) {
        callbacks.onFollowUps?.(event.questions);
      } else if (event.type === 'error' && event.message) {
        callbacks.onError?.(event.code ?? 500, event.message);
      }
    } catch {
      // Ignore malformed SSE line
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const tail of buffer.split('\n')) {
          processLine(tail);
        }
      }
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      processLine(rawLine);
    }
  }
}

export async function transcribeAudioDirect(
  audioBase64: string,
  mimeType: string
): Promise<string> {
  const res = await fetch('/api/audio/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioBase64, mimeType }),
  });
  const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
  if (!res.ok) throw new Error(data.error || `Transcription failed (${res.status})`);
  return String(data.text ?? '').trim();
}

export async function synthesizeSpeechDirect(
  rawText: string
): Promise<{ audioBase64: string; mimeType: string } | null> {
  try {
    const res = await fetch('/api/audio/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: rawText }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { audioBase64?: string | null; mimeType?: string };
    if (data.audioBase64) {
      return {
        audioBase64: data.audioBase64,
        mimeType: data.mimeType || 'audio/wav',
      };
    }
  } catch {
    // Fall back to browser speechSynthesis
  }
  return null;
}

export async function runVoiceTurnDirect(options: {
  audioBase64?: string;
  mimeType?: string;
  directText?: string;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
}): Promise<{
  empty?: boolean;
  userText?: string;
  replyText?: string;
  audioBase64?: string;
  mimeType?: string;
}> {
  const direct = (options.directText ?? '').trim();
  if (direct) {
    const instant = tryDeterministicAnswer(direct);
    if (instant) {
      const tts = await synthesizeSpeechDirect(instant);
      return {
        userText: direct,
        replyText: instant,
        ...(tts ? { audioBase64: tts.audioBase64, mimeType: tts.mimeType } : {}),
      };
    }
  }

  const res = await fetch('/api/voice/turn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });
  const data = (await res.json().catch(() => ({}))) as {
    empty?: boolean;
    userText?: string;
    replyText?: string;
    audioBase64?: string;
    mimeType?: string;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || `Voice request failed (${res.status})`);
  return data;
}

export async function generateMusicDirect(options: {
  prompt: string;
  mode: 'clip' | 'pro';
  imageBase64?: string;
  imageMimeType?: string;
  onProgress?: (chunkCount: number, lyrics: string) => void;
}): Promise<{
  audioBase64: string;
  mimeType: string;
  lyrics: string;
  model: string;
}> {
  const res = await fetch('/api/music/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: options.prompt,
      mode: options.mode,
      imageBase64: options.imageBase64,
      imageMimeType: options.imageMimeType,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    audioBase64?: string;
    mimeType?: string;
    lyrics?: string;
    model?: string;
    error?: string;
  };
  if (!res.ok || !data.audioBase64) {
    throw new Error(data.error || `Music generation failed (${res.status})`);
  }
  options.onProgress?.(1, data.lyrics ?? '');
  return {
    audioBase64: data.audioBase64,
    mimeType: data.mimeType || 'audio/wav',
    lyrics: data.lyrics || '',
    model: data.model || 'axiodeep-music',
  };
}

export async function generateVideoDirect(options: {
  prompt: string;
  aspectRatio: '16:9' | '9:16';
  duration: string;
  resolution: '360p' | '720p' | '1080p';
  imageBase64?: string;
  imageMimeType?: string;
  previousInteractionId?: string;
}): Promise<{
  videoBase64?: string;
  videoUri?: string;
  mimeType: string;
  interactionId?: string;
  aspectRatio: '16:9' | '9:16';
  duration: string;
  resolution: string;
  model: string;
}> {
  const res = await fetch('/api/video/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });
  const data = (await res.json().catch(() => ({}))) as {
    videoBase64?: string;
    videoUri?: string;
    mimeType?: string;
    interactionId?: string;
    aspectRatio?: '16:9' | '9:16';
    duration?: string;
    resolution?: string;
    model?: string;
    error?: string;
  };
  if (!res.ok || (!data.videoBase64 && !data.videoUri)) {
    throw new Error(data.error || `Video generation failed (${res.status})`);
  }
  return {
    videoBase64: data.videoBase64,
    videoUri: data.videoUri,
    mimeType: data.mimeType || 'video/mp4',
    interactionId: data.interactionId,
    aspectRatio: data.aspectRatio || options.aspectRatio,
    duration: data.duration || options.duration,
    resolution: data.resolution || options.resolution,
    model: data.model || 'axiodeep-video-1.2',
  };
}
