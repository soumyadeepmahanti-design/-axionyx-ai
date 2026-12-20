import { GoogleGenAI, Modality } from '@google/genai';
import type {
  Attachment,
  GroundingSource,
  ResponseLengthMode,
  UsageMetrics,
} from '../types';
import { loadApiKey } from './storage';

const MODEL_PRIMARY = 'gemini-helium';
const MODEL_FAST_FALLBACK = 'gemini-3.5-flash-lite';
const MODEL_IMAGE = 'gemini-3.1-flash-lite-image';
const MODEL_TRANSCRIBE = 'gemini-3.5-transcribe';
const MODEL_TTS = 'gemini-3.8-flash-lite-tts';
const MODEL_MUSIC_CLIP = 'lyria-3-clip-preview';
const MODEL_MUSIC_PRO = 'lyria-3-pro-preview';
const MODEL_VIDEO = 'gemini-omni-1.2-flash';

export class MissingApiKeyError extends Error {
  constructor() {
    super('Please enter your API key in Settings to use Axionyx AI.');
    this.name = 'MissingApiKeyError';
  }
}

export function requireBrowserApiKey(): string {
  const key = loadApiKey();
  if (!key) throw new MissingApiKeyError();
  return key;
}

export function getBrowserAiClient(
  apiKey: string,
  options: { apiVersion?: 'v1' | 'v1beta'; timeoutMs?: number } = {}
): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    ...(options.apiVersion ? { apiVersion: options.apiVersion } : {}),
    ...(options.timeoutMs ? { httpOptions: { timeout: options.timeoutMs } } : {}),
  });
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function extractReadableError(err: unknown): string {
  if (err instanceof Error) {
    const raw = err.message || '';
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } };
      if (parsed?.error?.message) return parsed.error.message;
    } catch {
      // Plain text message
    }
    return raw;
  }
  return String(err || 'Unexpected error');
}

export function formatFriendlyApiError(err: unknown): {
  status: number;
  message: string;
} {
  if (err instanceof MissingApiKeyError) {
    return { status: 401, message: err.message };
  }
  const raw = extractReadableError(err);
  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('401')
  ) {
    return {
      status: 400,
      message: 'Invalid API key. Please check your key in Settings and try again.',
    };
  }
  if (lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'Permission denied for this API key or model. Please verify your key in Settings.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('429')) {
    return {
      status: 429,
      message: 'Rate limit or quota reached for this API key. Please retry shortly or use a billing-enabled key.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: `Model not available (${raw}). Please try again later.`,
    };
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return {
      status: 0,
      message: 'Network error. Please check your internet connection and try again.',
    };
  }
  return { status: 500, message: raw || 'Something went wrong. Please try again.' };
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
    return `Today is ${todayIso} (UTC). You are Axionyx AI, created by Go Fast, founded by Soumyadeep Mahanti.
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
You are Axionyx AI, an accurate AI assistant created by Go Fast, founded by Soumyadeep Mahanti (সৌম্যদীপ মহান্তি).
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
    /^(hi|hello|hey|hello axionyx(?: ai)?|hi axionyx(?: ai)?|hey axionyx(?: ai)?|hello axiom|hi axiom|hey axiom|hello there|hi there|good morning|good afternoon|good evening|namaste|হ্যালো|হাই|নমস্কার|আসসালামু আলাইকুম)[.!?,।\s]*$/i.test(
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
      ? 'আমি অ্যাক্সিওনিক্স এআই, আমাকে তৈরি করেছে গো ফাস্ট, যার প্রতিষ্ঠাতা সৌম্যদীপ মহান্তি।'
      : 'I am Axionyx AI, created by Go Fast, founded by Soumyadeep Mahanti.';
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

  // Instant deterministic responses (work even before entering an API key!)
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

  const apiKey = requireBrowserApiKey();
  const effectiveLength = resolveResponseLengthMode(message, responseLength);

  // Image generation request
  if (attachments.length === 0 && wantsImageGeneration(message)) {
    try {
      const ai = getBrowserAiClient(apiKey, { timeoutMs: 60000 });
      const aspectRatio = /\b(9:16|portrait|vertical|reel|story)\b/i.test(message)
        ? '9:16'
        : /\b(1:1|square|logo|icon|avatar)\b/i.test(message)
        ? '1:1'
        : '16:9';
      const interaction = await ai.interactions.create({
        model: MODEL_IMAGE,
        input: message,
        response_format: { type: 'image', aspect_ratio: aspectRatio },
        store: false,
      } as Parameters<typeof ai.interactions.create>[0]);

      const img = (interaction as unknown as {
        output_image?: { data?: string; mime_type?: string };
      }).output_image;

      if (img?.data) {
        const dataUrl = `data:${img.mime_type || 'image/png'};base64,${img.data}`;
        callbacks.onImage?.(dataUrl, message, aspectRatio);
        callbacks.onAnswer?.(
          /[\u0980-\u09FF]/.test(message)
            ? 'আপনার অনুরোধ অনুযায়ী ছবিটি তৈরি করা হয়েছে।'
            : 'Here is the generated image.'
        );
        callbacks.onDone?.({
          promptTokens: 0,
          outputTokens: 0,
          thoughtTokens: 0,
          durationMs: Date.now() - startedAt,
        });
        return;
      }
    } catch (err) {
      const formatted = formatFriendlyApiError(err);
      callbacks.onError?.(formatted.status, formatted.message);
      return;
    }
  }

  const systemInstruction = buildSystemInstruction(false, effectiveLength);

  type ContentBlock =
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'document'; mime_type: string; data: string };

  const currentParts: ContentBlock[] = [];
  for (const att of attachments) {
    if (att.textContent) {
      currentParts.push({
        type: 'text',
        text: `File "${att.name}":\n\`\`\`\n${att.textContent.slice(0, 60000)}\n\`\`\``,
      });
    } else if (att.dataBase64 && att.mimeType.startsWith('image/')) {
      currentParts.push({
        type: 'image',
        mime_type: att.mimeType,
        data: att.dataBase64,
      });
    } else if (att.dataBase64 && att.mimeType === 'application/pdf') {
      currentParts.push({
        type: 'document',
        mime_type: att.mimeType,
        data: att.dataBase64,
      });
    }
  }
  currentParts.push({
    type: 'text',
    text: message || 'Analyze the attached file(s).',
  });

  const turnInput =
    history.length > 0
      ? [
          ...history.slice(-12).map((h) => ({
            type: h.role === 'user' ? ('user_input' as const) : ('model_output' as const),
            content: [{ type: 'text' as const, text: h.text }],
          })),
          { type: 'user_input' as const, content: currentParts },
        ]
      : currentParts.length === 1 && currentParts[0].type === 'text'
      ? currentParts[0].text
      : currentParts;

  const models = [MODEL_PRIMARY, MODEL_FAST_FALLBACK];
  let lastErr: unknown = null;

  for (const model of models) {
    if (signal.aborted) return;
    try {
      const ai = getBrowserAiClient(apiKey, { timeoutMs: 60000 });
      const stream = await ai.interactions.create({
        model,
        input: turnInput,
        system_instruction: systemInstruction,
        stream: true,
        store: false,
        ...(enableSearch ? { tools: [{ type: 'google_search' }] } : {}),
      } as Parameters<typeof ai.interactions.create>[0]);

      let emittedText = false;
      let totalOutputChars = 0;
      const sourceMap = new Map<string, GroundingSource>();

      for await (const rawEvent of stream as unknown as AsyncIterable<Record<string, unknown>>) {
        if (signal.aborted) return;
        const eventType = String(rawEvent.event_type || '');
        if (eventType === 'step.delta') {
          const delta = rawEvent.delta as {
            type?: string;
            text?: string;
            content?: { type?: string; text?: string };
            annotations?: Array<{ type?: string; url?: string; title?: string }>;
          } | undefined;
          if (delta?.type === 'text' && delta.text) {
            emittedText = true;
            totalOutputChars += delta.text.length;
            callbacks.onAnswer?.(delta.text);
          } else if (delta?.type === 'thought' && delta.content?.type === 'text' && delta.content.text) {
            callbacks.onThought?.(delta.content.text);
          } else if (delta?.type === 'thought_summary' && delta.content?.type === 'text' && delta.content.text) {
            callbacks.onThought?.(delta.content.text);
          }
          if (Array.isArray(delta?.annotations)) {
            for (const ann of delta.annotations) {
              if (ann.type === 'url_citation' && ann.url && !sourceMap.has(ann.url)) {
                sourceMap.set(ann.url, { uri: ann.url, title: ann.title || ann.url });
              }
            }
          }
        }
      }

      if (sourceMap.size > 0) {
        callbacks.onGrounding?.(Array.from(sourceMap.values()), []);
      }

      if (emittedText) {
        callbacks.onDone?.({
          promptTokens: 0,
          outputTokens: Math.ceil(totalOutputChars / 4),
          thoughtTokens: 0,
          durationMs: Date.now() - startedAt,
        });
        return;
      }
    } catch (err) {
      if (signal.aborted) return;
      lastErr = err;
      const msg = extractReadableError(err).toLowerCase();
      if (
        msg.includes('api_key_invalid') ||
        msg.includes('api key not valid') ||
        msg.includes('permission_denied')
      ) {
        break;
      }
    }
  }

  const formatted = formatFriendlyApiError(lastErr ?? new Error('No response received.'));
  callbacks.onError?.(formatted.status, formatted.message);
}

export async function transcribeAudioDirect(
  audioBase64: string,
  mimeType: string
): Promise<string> {
  const apiKey = requireBrowserApiKey();
  const cleanMime = mimeType.startsWith('audio/') ? mimeType.split(';')[0] : 'audio/webm';
  const instruction =
    'Transcribe this spoken audio accurately in its original language (Bengali or English). Output only the transcribed words.';

  const ai = getBrowserAiClient(apiKey, { apiVersion: 'v1beta', timeoutMs: 20000 });
  const interaction = await ai.interactions.create({
    model: MODEL_TRANSCRIBE,
    input: [
      { type: 'audio', data: audioBase64, mime_type: cleanMime },
      { type: 'text', text: instruction },
    ],
    store: false,
  } as Parameters<typeof ai.interactions.create>[0]);

  const typed = interaction as unknown as {
    output_text?: string;
    steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  };

  let text = (typed.output_text ?? '').trim();
  if (!text && Array.isArray(typed.steps)) {
    for (const step of typed.steps) {
      if (step.type === 'model_output' && Array.isArray(step.content)) {
        const found = step.content.find((c) => c.type === 'text' && typeof c.text === 'string');
        if (found?.text) {
          text = found.text.trim();
          break;
        }
      }
    }
  }
  return text;
}

export async function synthesizeSpeechDirect(
  rawText: string
): Promise<{ audioBase64: string; mimeType: string } | null> {
  const text = rawText.trim().slice(0, 1500);
  const apiKey = loadApiKey();
  if (!apiKey || !text) return null;

  const isBengali = /[\u0980-\u09FF]/.test(text);
  try {
    const ai = getBrowserAiClient(apiKey, { apiVersion: 'v1beta', timeoutMs: 8000 });
    const interaction = await ai.interactions.create({
      model: MODEL_TTS,
      input: [
        {
          type: 'text',
          text,
          annotations: [
            {
              type: 'speech_metadata',
              style:
                'Natural, warm young male boy voice speaking at a normal, comfortable human conversational pace, clearly and expressively',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: isBengali ? 'bn-BD' : 'en-US',
            voice: 'Puck',
          },
        ],
      },
      store: false,
    } as Parameters<typeof ai.interactions.create>[0]);

    const audioOut = (
      interaction as unknown as { output_audio?: { data?: string; mime_type?: string } }
    ).output_audio;

    if (audioOut?.data) {
      return {
        audioBase64: audioOut.data,
        mimeType: audioOut.mime_type || 'audio/wav',
      };
    }
  } catch {
    // Gracefully fall back to browser speechSynthesis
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
  const apiKey = requireBrowserApiKey();
  let userText = (options.directText ?? '').trim();

  if (!userText && options.audioBase64) {
    userText = await transcribeAudioDirect(
      options.audioBase64,
      options.mimeType || 'audio/webm'
    );
  }

  if (!userText) {
    return { empty: true };
  }

  const instant = tryDeterministicAnswer(userText);
  let replyText = instant ?? '';

  if (!replyText) {
    const ai = getBrowserAiClient(apiKey, { timeoutMs: 25000 });
    const historyTurns = (options.history ?? []).slice(-6).map((h) => ({
      type: h.role === 'user' ? ('user_input' as const) : ('model_output' as const),
      content: [{ type: 'text' as const, text: h.text }],
    }));

    const interaction = await ai.interactions.create({
      model: MODEL_PRIMARY,
      input:
        historyTurns.length > 0
          ? [...historyTurns, { type: 'user_input' as const, content: [{ type: 'text' as const, text: userText }] }]
          : userText,
      system_instruction: buildSystemInstruction(true, 'short'),
      store: false,
    } as Parameters<typeof ai.interactions.create>[0]);

    const typedVoice = interaction as unknown as {
      output_text?: string;
      steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
    };
    replyText = (typedVoice.output_text ?? '').trim();
    if (!replyText && Array.isArray(typedVoice.steps)) {
      for (const step of typedVoice.steps) {
        if (step.type === 'model_output' && Array.isArray(step.content)) {
          const found = step.content.find((c) => c.type === 'text' && typeof c.text === 'string');
          if (found?.text) {
            replyText = found.text.trim();
            break;
          }
        }
      }
    }
  }

  if (!replyText) {
    return { empty: true };
  }

  const tts = await synthesizeSpeechDirect(replyText);
  return {
    userText,
    replyText,
    ...(tts ? { audioBase64: tts.audioBase64, mimeType: tts.mimeType } : {}),
  };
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
  const apiKey = requireBrowserApiKey();
  const model = options.mode === 'pro' ? MODEL_MUSIC_PRO : MODEL_MUSIC_CLIP;
  const ai = getBrowserAiClient(apiKey, { apiVersion: 'v1beta', timeoutMs: 120000 });

  const contents = options.imageBase64
    ? {
        parts: [
          { text: options.prompt },
          {
            inlineData: {
              data: options.imageBase64,
              mimeType: options.imageMimeType || 'image/jpeg',
            },
          },
        ],
      }
    : options.prompt;

  const responseStream = await ai.models.generateContentStream({
    model,
    contents,
    config: {
      responseModalities: [Modality.AUDIO],
    },
  });

  const chunks: Uint8Array[] = [];
  let lyrics = '';
  let mimeType = 'audio/wav';
  let chunkCount = 0;

  for await (const chunk of responseStream) {
    const parts = chunk.candidates?.[0]?.content?.parts;
    if (!parts) continue;
    for (const part of parts) {
      if (part.inlineData?.data) {
        if (chunks.length === 0 && part.inlineData.mimeType) {
          mimeType = part.inlineData.mimeType;
        }
        chunks.push(base64ToUint8Array(part.inlineData.data));
        chunkCount++;
        options.onProgress?.(chunkCount, lyrics.trim());
      }
      if (part.text) {
        lyrics += part.text;
        options.onProgress?.(chunkCount, lyrics.trim());
      }
    }
  }

  if (chunks.length === 0) {
    throw new Error('Music generation returned no audio output. Please try a different prompt.');
  }

  return {
    audioBase64: uint8ArrayToBase64(concatUint8Arrays(chunks)),
    mimeType,
    lyrics: lyrics.trim(),
    model,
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
  const apiKey = requireBrowserApiKey();
  const ai = getBrowserAiClient(apiKey, { apiVersion: 'v1beta', timeoutMs: 300000 });

  const inputPayload = options.imageBase64
    ? [
        {
          type: 'image' as const,
          mime_type: options.imageMimeType || 'image/png',
          data: options.imageBase64,
        },
        {
          type: 'text' as const,
          text: options.prompt,
        },
      ]
    : options.prompt;

  const interaction = await ai.interactions.create({
    model: MODEL_VIDEO,
    ...(options.previousInteractionId
      ? { previous_interaction_id: options.previousInteractionId }
      : {}),
    input: inputPayload,
    background: false,
    store: true,
    stream: false,
    response_format: {
      type: 'video',
      aspect_ratio: options.aspectRatio,
      duration: options.duration,
      resolution: options.resolution,
    },
  } as Parameters<typeof ai.interactions.create>[0]);

  const typed = interaction as unknown as {
    id?: string;
    output_video?: { data?: string; uri?: string; mime_type?: string };
    steps?: Array<{
      type?: string;
      content?: Array<{ type?: string; data?: string; uri?: string; mime_type?: string }>;
    }>;
  };

  let videoPart = typed.output_video;
  if (!videoPart?.data && !videoPart?.uri && Array.isArray(typed.steps)) {
    for (const step of typed.steps) {
      if (step.type === 'model_output' && Array.isArray(step.content)) {
        const found = step.content.find((c) => c.type === 'video' && (c.data || c.uri));
        if (found) {
          videoPart = found;
          break;
        }
      }
    }
  }

  if (!videoPart?.data && !videoPart?.uri) {
    throw new Error('Video generation returned no video output. Please try adjusting your prompt.');
  }

  return {
    videoBase64: videoPart.data || undefined,
    videoUri: !videoPart.data && videoPart.uri ? videoPart.uri : undefined,
    mimeType: videoPart.mime_type || 'video/mp4',
    interactionId: typed.id,
    aspectRatio: options.aspectRatio,
    duration: options.duration,
    resolution: options.resolution,
    model: 'axionyx-video-1.2',
  };
}
