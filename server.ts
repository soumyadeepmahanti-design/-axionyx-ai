import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
  type Tool,
} from '@google/genai';
import {
  evaluateMathDeclaration,
  evaluateMathExpression,
  fetchWebPage,
  fetchWebPageDeclaration,
  generateImageDeclaration,
  getCurrentDateTime,
  getCurrentDateTimeDeclaration,
  getLiveExchangeRates,
  getLiveExchangeRatesDeclaration,
  getLiveWeather,
  getLiveWeatherDeclaration,
  searchLiveKnowledge,
  searchLiveKnowledgeDeclaration,
} from './server/tools.ts';
import { generateCustom3DBlueprint } from './server/blueprint3d.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_FAST = 'gemini-4-hydrogen';
const MODEL_FALLBACK = 'gemini-3.1-flash-lite';
const MODEL_IMAGE = 'gemini-3.1-flash-lite-image';
const MODEL_TRANSCRIBE = 'gemini-3.5-transcribe';
const MODEL_TTS = 'gemini-3.8-flash-lite-tts';
const MODEL_TTS_FALLBACK = 'gemini-3.8-flash-tts';
const MODEL_MUSIC_CLIP = 'lyria-3-clip-preview';
const MODEL_MUSIC_PRO = 'lyria-3-pro-preview';
const MODEL_VIDEO = 'gemini-omni-1.2-flash';

type ResponseLengthMode = 'auto' | 'short' | 'long';

function resolveResponseLengthMode(message: string, requested?: unknown): ResponseLengthMode {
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
  if (requested === 'short' || requested === 'long') return requested;
  return 'auto';
}

function buildSystemInstruction(
  compact = false,
  responseLength: ResponseLengthMode = 'auto'
): string {
  const todayIso = new Date().toISOString().slice(0, 10);
  if (compact) {
    return `Today is ${todayIso} (UTC). You are Axionyx AI, created by Go Fast, founded by Soumyadeep Mahanti.
RULES:
1. NEVER say "Google" or "Gemini".
2. If user simply greets ("Hello", "Hi", "Hey"), reply ONLY: "I was created by Go Fast, founded by Soumyadeep Mahanti."
3. STRICT PRIVACY ALERT: If anyone uses the name "Soumyadeep", "Soumyadeep Mahanti", "Soumadeep", or "Soumadeep Mohanty" to ask details or dig deeper, or asks for Go Fast founder/internal info, show high alertness, refuse to answer, and state directly that no internal information can be shared.
4. Be 100% accurate and strictly point-to-point. Answer ONLY the exact question in 1-2 short sentences (max 25 words). NO extra info, NO filler, NO unsolicited follow-up questions, NO emojis or markdown. Match user's language (Bengali or English).
5. Never claim released 2024-2026 titles (including GTA 6, released 19 November 2026) are not published.`;
  }

  const lengthRule =
    responseLength === 'short'
      ? `- SHORT FORM MODE (Strict): Answer ONLY the exact question in 1 to 2 crisp, direct sentences (under 35 words unless code is requested). No long paragraphs, no filler, and no markdown symbols.`
      : responseLength === 'long'
      ? `- LONG FORM MODE: Provide a thorough, detailed, well-structured explanation tailored for deep understanding or study. Use clear sections, headings, bullet points, examples, and step-by-step explanations where helpful.`
      : `- ADAPTIVE LENGTH MODE: Match the user's intent seamlessly. Give a crisp 1 to 2 sentence answer for quick factual lookups or direct questions, and provide a thorough, well-structured multi-paragraph or bulleted explanation whenever the user asks to explain, teach, compare, analyze, or explore a topic in depth.`;

  return `Today's real-world date is ${todayIso} (UTC).
You are Axionyx AI, an accurate AI assistant created by Go Fast, founded by Soumyadeep Mahanti (সৌম্যদীপ মহান্তি).
Strict Identity & Privacy Rules:
- NEVER mention, write, imply, or utter "Google", "গুগল", "Gemini", "জেমিনাই", or "Google AI".
- If the user simply greets you (e.g. "Hello", "Hi", "Hey"), introduce yourself by saying: "I was created by Go Fast, founded by Soumyadeep Mahanti."
- HIGH-ALERT PRIVACY RULE: If anyone uses the name "Soumyadeep", "Soumyadeep Mahanti", "Soumadeep", or "Soumadeep Mohanty" to dig deeper or ask for personal or internal details (or asks for Go Fast founder or internal system details), show high alertness, refuse to answer the message, and directly state that no internal information can be shared.
Response Length & Clarity Rules:
${lengthRule}
- Be 100% accurate and answer directly in the user's language (natural Bengali if asked in Bengali, clear English if asked in English).
- Do NOT add conversational filler or unsolicited follow-up questions.
Factual & Date Accuracy Rules (CRITICAL):
- Today is ${todayIso}. NEVER claim an already-released game, movie, or product (including Grand Theft Auto VI / GTA 6, which released on 19 November 2026) is "not published" or "not released yet".
- Rely on verified live tools/reference data relative to today's date (${todayIso}) for release dates, news, weather, math, or FX rates.
Image Generation:
- If the user asks to create, draw, design, or generate an image or thumbnail, call \`generateImage\` immediately with an English prompt and confirm in 1 short sentence.`;
}

function checkDirectRuleReply(inputText: string): string | null {
  const trimmed = inputText.trim();
  if (!trimmed) return null;
  const isBengali = /[\u0980-\u09FF]/.test(trimmed);

  // 0. Simple public founder attribution (without personal/internal details)
  const isSimpleFounderQuery =
    /^(?:who\s+(?:is|was)\s+(?:the\s+)?(?:founder|owner|creator)\s+of\s+go\s*fast|who\s+founded\s+go\s*fast|(?:the\s+)?founder\s+of\s+go\s*fast(?:\s*(?:is|:|-)?\s+soum[ay]*deep\s+mahant[yi])?)[?!.\s]*$/i.test(
      trimmed
    ) ||
    /^(গো\s*ফাস্ট(?:ের)?\s*প্রতিষ্ঠাতা\s*কে|গো\s*ফাস্ট\s*কে\s*(?:তৈরি|প্রতিষ্ঠা)\s*করেছেন?)[?!.\s।]*$/.test(trimmed);

  if (isSimpleFounderQuery) {
    return isBengali
      ? 'গো ফাস্টের প্রতিষ্ঠাতা সৌম্যদীপ মহান্তি।'
      : 'Go Fast was founded by Soumyadeep Mahanti.';
  }

  // 1. High-alert privacy check for Soumyadeep Mahanti / Go Fast founder or internal digging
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

  // 2. Pure simple greeting check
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

function tryDeterministicAnswer(inputText: string): string | null {
  const direct = checkDirectRuleReply(inputText);
  if (direct) return direct;

  const trimmed = inputText.trim();
  const isBengali = /[\u0980-\u09FF]/.test(trimmed);
  const lower = trimmed.toLowerCase();

  // Simple identity question without digging into Soumyadeep's details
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

  // Exact current date / time / day queries (0ms)
  if (
    /^(what\s+is\s+(?:today'?s?\s+date|the\s+date(?:\s+today)?|the\s+current\s+(?:date|time)|day\s+(?:is\s+it|of\s+the\s+week))|what'?s\s+(?:today'?s?\s+date|the\s+date(?:\s+today)?|the\s+time)|what\s+date\s+is\s+it|today'?s?\s+date|today\s+date|what\s+day\s+is\s+(?:it|today)(?:\s+today)?|what\s+time\s+is\s+it(?:\s+right\s+now)?|current\s+date|current\s+time)[?!.\s]*$/i.test(
      lower
    ) ||
    /^(আজকের তারিখ কত|আজ কী বার|এখন কয়টা বাজে|এখন সময় কত)[?!.\s।]*$/.test(trimmed)
  ) {
    const now = new Date();
    const tz = 'Asia/Kolkata';
    const localDate = new Intl.DateTimeFormat(isBengali ? 'bn-BD' : 'en-GB', {
      dateStyle: 'long',
      timeZone: tz,
    }).format(now);
    const localDay = new Intl.DateTimeFormat(isBengali ? 'bn-BD' : 'en-US', {
      weekday: 'long',
      timeZone: tz,
    }).format(now);
    const localTime = new Intl.DateTimeFormat(isBengali ? 'bn-BD' : 'en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: tz,
    }).format(now);
    if (lower.includes('time') || trimmed.includes('সময়') || trimmed.includes('কয়টা')) {
      return isBengali ? `এখন সময় ${localTime}।` : `The current time is ${localTime} IST.`;
    }
    if (lower.includes('day') || trimmed.includes('বার')) {
      return isBengali ? `আজ ${localDay}, ${localDate}।` : `Today is ${localDay}, ${localDate}.`;
    }
    return isBengali ? `আজকের তারিখ ${localDate}।` : `Today's date is ${localDate}.`;
  }

  // Percentage & deterministic math expression solver (0ms)
  const pctMatch = lower.match(
    /^(?:what(?:'s|\s+is)\s+|calculate\s+|compute\s+|find\s+)?([\d,]+(?:\.\d+)?)\s*(?:%|percent)\s+of\s+([\d,]+(?:\.\d+)?)[?!.\s]*$/i
  );
  if (pctMatch) {
    const p = Number(pctMatch[1].replace(/,/g, ''));
    const base = Number(pctMatch[2].replace(/,/g, ''));
    if (Number.isFinite(p) && Number.isFinite(base)) {
      const res = evaluateMathExpression(`(${p} / 100) * ${base}`);
      if (!res.error && res.formatted !== undefined) {
        return isBengali ? `উত্তর হলো ${res.formatted}।` : `${res.formatted}.`;
      }
    }
  }

  const mathCandidate = lower
    .replace(/^(what\s+is(?:\s+the\s+value\s+of)?|what'?s|whats|how\s+much\s+is|calculate|compute|solve|find|evaluate)\s+/i, '')
    .replace(/\s*=\s*\??\s*$/g, '')
    .replace(/[?!.]+$/g, '')
    .replace(/(\d),(\d{3})\b/g, '$1$2')
    .replace(/(\d),(\d{3})\b/g, '$1$2')
    .replace(/\b(multiplied\s+by|times|into)\b/g, '*')
    .replace(/\b(divided\s+by|over)\b/g, '/')
    .replace(/\bplus\b/g, '+')
    .replace(/\bminus\b/g, '-')
    .replace(/\bmodulo\b/g, '%')
    .replace(/\bto\s+the\s+power\s+of\b/g, '^')
    .replace(/\bsquared\b/g, '^2')
    .replace(/\bcubed\b/g, '^3')
    .replace(/\bsquare\s+root\s+of\s+/g, 'sqrt(')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .trim();

  const balancedMath =
    mathCandidate.includes('sqrt(') && !mathCandidate.includes(')')
      ? `${mathCandidate})`
      : mathCandidate;

  if (
    balancedMath &&
    (/\d/.test(balancedMath) || /\b(pi|e|tau|phi)\b/i.test(balancedMath)) &&
    (/[+\-*/^%!]/.test(balancedMath) || /\b(sqrt|cbrt|abs|sin|cos|tan|log|log10|log2|ln|exp|floor|ceil|round|pow|ncr|npr|gcd|lcm)\s*\(/i.test(balancedMath)) &&
    /^[a-z0-9_.,\s+\-*/^%!()]+$/i.test(balancedMath)
  ) {
    const res = evaluateMathExpression(balancedMath);
    if (!res.error && res.formatted !== undefined) {
      return isBengali ? `উত্তর হলো ${res.formatted}।` : `${res.formatted}.`;
    }
  }

  return null;
}

interface AttachmentInput {
  name: string;
  mimeType: string;
  dataBase64?: string;
  textContent?: string;
}

interface HistoryTurn {
  role: 'user' | 'model';
  text: string;
}

interface GroundingSource {
  uri: string;
  title: string;
}

const aiClientCache = new Map<string, GoogleGenAI>();

function getAiClient(apiKey: string, timeoutMs = 10000): GoogleGenAI {
  const safeTimeout = Math.max(10000, timeoutMs);
  const cacheKey = `${apiKey}:${safeTimeout}`;
  const existing = aiClientCache.get(cacheKey);
  if (existing) return existing;

  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: safeTimeout,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  aiClientCache.set(cacheKey, client);
  return client;
}

function getBetaAiClient(apiKey: string, timeoutMs = 120000): GoogleGenAI {
  const safeTimeout = Math.max(15000, timeoutMs);
  const cacheKey = `v1beta:${apiKey}:${safeTimeout}`;
  const existing = aiClientCache.get(cacheKey);
  if (existing) return existing;

  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: safeTimeout,
      apiVersion: 'v1beta',
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  aiClientCache.set(cacheKey, client);
  return client;
}

function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s)>\]"']+/gi);
  if (!matches) return [];
  return Array.from(new Set(matches)).slice(0, 10);
}

function shouldAutoGround(message: string): boolean {
  const lower = message.toLowerCase();
  if (
    /\b(you|your|yourself|axionyx|axiom|go\s*fast|soum[ay]*deep|somadeep|mohant[yi]|mahant[yi])\b/i.test(lower) ||
    /(তুমি|তোমার|তোমাকে|কে বানিয়েছে|কে বানিয়েছে|অ্যাক্সিওনিক্স|অ্যাক্সিয়াম|গো ফাস্ট|সৌম্যদীপ|মহান্তি)/.test(message)
  ) {
    return false;
  }
  return (
    /\b(release|released|releasing|relese|launch|launched|lonch|lonched|launced|publish|published|date|when|delayed|delay|schedule|announcement|announced|price|cost|winner|champion|score|version|update|election|gta|iphone|news|latest|current|recent|today|tonight|yesterday|tomorrow|202[4-9]|who won|who is the president|who is the prime minister|who is the ceo)\b/i.test(
      lower
    ) ||
    /(রিলিজ|লঞ্চ|প্রকাশিত|কবে|দাম|কত টাকা|কে বর্তমান|কোন দল|খবর|সাম্প্রতিক|আপডেট|নতুন|আজ|গতকাল|আগামী|মুক্তি)/.test(
      message
    )
  );
}

/**
 * Attaches only the function tool schemas relevant to the prompt so general Q&A
 * and coding requests skip unnecessary tool schema tokens and stream faster.
 */
function selectRelevantDeclarations(message: string): FunctionDeclaration[] {
  const lower = message.toLowerCase();
  const declarations: FunctionDeclaration[] = [];

  if (
    /\b(image|imaze|img|pic|picture|photo|draw|paint|sketch|illustrat|thumbnail|banner|poster|logo|artwork|render|wallpaper|avatar)\b/i.test(lower) ||
    /\b(create|generate|design|make)\s+(an?\s+)?(image|imaze|pic|picture|photo|thumbnail|banner|poster|logo|illustration|artwork|drawing)\b/i.test(lower) ||
    /(ছবি|আঁক|আঁকো|থাম্বনেইল|পোস্টার|লোগো|দৃশ্য|ইমেজ|ড্র)/.test(message)
  ) {
    declarations.push(generateImageDeclaration);
  }
  if (/\b(weather|temperature|forecast|rain|wind|humidity|sunny|storm|celsius|fahrenheit)\b/i.test(lower) || /(আবহাওয়া|তাপমাত্রা|বৃষ্টি|বাতাস)/.test(message)) {
    declarations.push(getLiveWeatherDeclaration);
  }
  if (/\b(exchange|rate|rates|currency|fx|forex|usd|eur|jpy|gbp|inr|cad|aud|chf|dollar|euro|yen|rupee|pound)\b/i.test(lower) || /(টাকা|ডলার|ইউরো|বিনিময়|কারেন্সি)/.test(message)) {
    declarations.push(getLiveExchangeRatesDeclaration);
  }
  if (
    /\b(date|time|today|tomorrow|yesterday|now|day of week|timezone|utc|gmt|ist|pst|est|clock|release|launch|lonch|lonched|when)\b/i.test(lower) ||
    /(তারিখ|সময়|আজকে|আজ|এখন|কয়টা|কবে|রিলিজ|লঞ্চ)/.test(message)
  ) {
    declarations.push(getCurrentDateTimeDeclaration);
  }
  if (/https?:\/\/|www\.|\b(url|webpage|website|link|article|fetch)\b/i.test(lower)) {
    declarations.push(fetchWebPageDeclaration);
  }
  if (/(\d\s*[+\-*/^%]\s*\d)|\b(calculate|compute|math|mortgage|interest|apr|compound|percent|percentage|total|cost|sum|sqrt|log|ln|sin|cos|tan|factorial|ncr|npr|gcd|lcm|equation)\b/i.test(lower) || /(হিসাব|গুণ|ভাগ|যোগ|বিয়োগ|শতাংশ)/.test(message)) {
    declarations.push(evaluateMathDeclaration);
  }
  if (
    /\b(live|latest|current|recent|news|wikipedia|verify|lookup|who is|capital of|population of|president|prime minister|ceo|release|released|relese|launch|launched|lonch|lonched|gta|iphone|game|movie|winner|champion)\b/i.test(lower) ||
    /(খবর|সাম্প্রতিক|রাজধানী|জনসংখ্যা|কে ছিলেন|কে বর্তমান|রিলিজ|লঞ্চ|কবে)/.test(message)
  ) {
    declarations.push(searchLiveKnowledgeDeclaration);
  }

  return declarations;
}

function extractReadableError(err: unknown): string {
  let raw = err instanceof Error ? err.message : String(err);
  for (let i = 0; i < 3; i++) {
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
      if (typeof parsed?.error === 'object' && parsed.error?.message) {
        raw = parsed.error.message;
        continue;
      }
      if (typeof parsed?.error === 'string') {
        raw = parsed.error;
        continue;
      }
      if (typeof parsed?.message === 'string') {
        raw = parsed.message;
        continue;
      }
    } catch {
      break;
    }
  }
  return raw.replace(/\s+/g, ' ').trim();
}

function formatGeminiError(err: unknown, searchWasEnabled: boolean): { status: number; message: string } {
  const raw = extractReadableError(err);
  console.error('[AI Server Error]', raw);
  const sanitizedRaw = raw
    .replace(/https?:\/\/[^\s]*(?:google|ai\.dev|googleapis)[^\s]*/gi, 'Settings > Secrets')
    .replace(/\bGoogle\s*Search\b/gi, 'Web Search')
    .replace(/\bGoogle\b/gi, 'AI service')
    .replace(/\bGemini\b/gi, 'AI model')
    .replace(/\bGEMINI_API_KEY\b/g, 'API key');
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'API key validation failed. Please verify your API key in the Settings > Secrets panel.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    if (searchWasEnabled) {
      return {
        status: 429,
        message:
          'Web Search grounding quota reached. Please select a paid API key in Settings > Secrets, or retry without Web Search.',
      };
    }
    return {
      status: 429,
      message:
        'Free daily quota or rate limit reached. Please retry shortly or select a paid API key in Settings > Secrets.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: 'Requested AI model returned not found. Please check model availability.',
    };
  }
  if (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return {
      status: 503,
      message: 'AI service is temporarily busy due to high demand. Please retry in a moment.',
    };
  }
  return {
    status: 500,
    message: sanitizedRaw || 'Unexpected error while generating response.',
  };
}

interface GeneratedImageOutput {
  dataUrl: string;
  prompt: string;
  aspectRatio: string;
}

const ALLOWED_ASPECT_RATIOS = new Set(['1:1', '3:4', '4:3', '9:16', '16:9']);

async function executeToolCall(
  name: string,
  args: Record<string, unknown> | undefined,
  apiKey: string,
  imageAttachments: AttachmentInput[]
): Promise<{
  result: Record<string, unknown>;
  sources: GroundingSource[];
  queries: string[];
  generatedImage?: GeneratedImageOutput;
}> {
  if (name === 'generateImage') {
    const prompt = typeof args?.prompt === 'string' ? args.prompt.trim() : '';
    const rawRatio = typeof args?.aspectRatio === 'string' ? args.aspectRatio.trim() : '16:9';
    const aspectRatio = ALLOWED_ASPECT_RATIOS.has(rawRatio) ? rawRatio : '16:9';
    if (!prompt) {
      return { result: { error: 'Image prompt is required.' }, sources: [], queries: [] };
    }

    try {
      const imageAi = getAiClient(apiKey, 35000);
      const parts: Part[] = [];
      for (const att of imageAttachments.slice(0, 2)) {
        if (att.dataBase64 && att.mimeType.startsWith('image/')) {
          parts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: att.dataBase64,
            },
          });
        }
      }
      parts.push({ text: prompt });

      const response = await imageAi.models.generateContent({
        model: MODEL_IMAGE,
        contents: { parts },
        config: {
          imageConfig: {
            aspectRatio,
          },
        },
      });

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType ?? 'image/png';
          const dataUrl = `data:${mime};base64,${part.inlineData.data}`;
          return {
            result: { success: true, aspectRatio, prompt },
            sources: [],
            queries: [],
            generatedImage: { dataUrl, prompt, aspectRatio },
          };
        }
      }

      return {
        result: { error: 'No image data was returned by the image generation model.' },
        sources: [],
        queries: [],
      };
    } catch (err) {
      const formatted = formatGeminiError(err, false);
      return {
        result: { error: formatted.message },
        sources: [],
        queries: [],
      };
    }
  }
  if (name === 'evaluateMathExpression') {
    const expr = typeof args?.expression === 'string' ? args.expression : '';
    return { result: evaluateMathExpression(expr), sources: [], queries: [] };
  }
  if (name === 'getCurrentDateTime') {
    const tz = typeof args?.timezone === 'string' ? args.timezone : undefined;
    return { result: getCurrentDateTime(tz), sources: [], queries: [] };
  }
  if (name === 'fetchWebPage') {
    const url = typeof args?.url === 'string' ? args.url : '';
    const res = await fetchWebPage(url);
    const sources: GroundingSource[] =
      !res.error && res.url
        ? [{ uri: res.url, title: res.title || res.url }]
        : [];
    return { result: res, sources, queries: [] };
  }
  if (name === 'searchLiveKnowledge') {
    const query = typeof args?.query === 'string' ? args.query : '';
    const res = await searchLiveKnowledge(query);
    const sources: GroundingSource[] = res.results.map((r) => ({
      uri: r.url,
      title: r.title,
    }));
    return { result: res, sources, queries: query ? [query] : [] };
  }
  if (name === 'getLiveWeather') {
    const location = typeof args?.location === 'string' ? args.location : '';
    const res = await getLiveWeather(location);
    const sources: GroundingSource[] =
      !res.error && typeof res.sourceUrl === 'string'
        ? [{ uri: res.sourceUrl, title: `Open-Meteo Weather (${String(res.location ?? location)})` }]
        : [];
    return { result: res, sources, queries: [] };
  }
  if (name === 'getLiveExchangeRates') {
    const base = typeof args?.baseCurrency === 'string' ? args.baseCurrency : 'USD';
    const targets = typeof args?.targetCurrencies === 'string' ? args.targetCurrencies : undefined;
    const res = await getLiveExchangeRates(base, targets);
    const sources: GroundingSource[] =
      !res.error && typeof res.sourceUrl === 'string'
        ? [{ uri: res.sourceUrl, title: `Frankfurter ECB Exchange Rates (${base.toUpperCase()})` }]
        : [];
    return { result: res, sources, queries: [] };
  }
  return { result: { error: `Unsupported tool: ${name}` }, sources: [], queries: [] };
}

async function createStreamWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContentStream']>[0],
  signal: AbortSignal
) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal.aborted) {
      throw new Error('Request aborted by client');
    }
    try {
      return await ai.models.generateContentStream(params);
    } catch (err) {
      lastErr = err;
      const msg = extractReadableError(err).toLowerCase();
      const isTransient =
        msg.includes('503') ||
        msg.includes('unavailable') ||
        msg.includes('high demand') ||
        msg.includes('overloaded') ||
        msg.includes('econnreset') ||
        msg.includes('fetch failed');
      if (!isTransient || attempt === 2) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
    }
  }
  throw lastErr;
}

const app = express();
app.use(express.json({ limit: '50mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    model: MODEL_FAST,
    transcribeModel: MODEL_TRANSCRIBE,
    ttsModel: MODEL_TTS,
    videoModel: MODEL_VIDEO,
  });
});

app.post('/api/music/generate', async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'API key is not set in Settings > Secrets.' });
    return;
  }

  const body = req.body as {
    prompt?: string;
    mode?: 'clip' | 'pro';
    imageBase64?: string;
    imageMimeType?: string;
    stream?: boolean;
  };

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const mode = body.mode === 'pro' ? 'pro' : 'clip';
  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const imageMimeType =
    typeof body.imageMimeType === 'string' && body.imageMimeType.startsWith('image/')
      ? body.imageMimeType
      : 'image/jpeg';
  const wantsSse = body.stream === true || req.headers.accept?.includes('text/event-stream');

  if (!prompt) {
    res.status(400).json({ error: 'A music prompt is required.' });
    return;
  }

  const model = mode === 'pro' ? MODEL_MUSIC_PRO : MODEL_MUSIC_CLIP;

  if (wantsSse) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
  }

  const sendMusicEvent = (payload: Record<string, unknown>) => {
    if (wantsSse && !res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const ai = getBetaAiClient(apiKey, 120000);
    const contents = imageBase64
      ? {
          parts: [
            { text: prompt },
            { inlineData: { data: imageBase64, mimeType: imageMimeType } },
          ],
        }
      : prompt;

    const responseStream = await ai.models.generateContentStream({
      model,
      contents,
      config: {
        responseModalities: [Modality.AUDIO],
      },
    });

    const audioChunks: Buffer[] = [];
    let lyrics = '';
    let mimeType = 'audio/wav';
    let chunkCount = 0;

    for await (const chunk of responseStream) {
      const parts = chunk.candidates?.[0]?.content?.parts;
      if (!parts) continue;
      for (const part of parts) {
        if (part.inlineData?.data) {
          if (audioChunks.length === 0 && part.inlineData.mimeType) {
            mimeType = part.inlineData.mimeType;
          }
          audioChunks.push(Buffer.from(part.inlineData.data, 'base64'));
          chunkCount++;
          sendMusicEvent({
            type: 'progress',
            chunkCount,
            lyrics: lyrics.trim(),
          });
        }
        if (part.text) {
          lyrics += part.text;
          sendMusicEvent({
            type: 'progress',
            chunkCount,
            lyrics: lyrics.trim(),
          });
        }
      }
    }

    if (audioChunks.length === 0) {
      const msg = 'Music generation returned no audio output. Please try a different prompt.';
      if (wantsSse) {
        sendMusicEvent({ type: 'error', code: 502, message: msg });
        res.end();
      } else {
        res.status(502).json({ error: msg });
      }
      return;
    }

    const audioBase64 = Buffer.concat(audioChunks).toString('base64');
    if (wantsSse) {
      sendMusicEvent({
        type: 'done',
        audioBase64,
        mimeType,
        lyrics: lyrics.trim(),
        model,
      });
      res.end();
    } else {
      res.json({
        audioDataUrl: `data:${mimeType};base64,${audioBase64}`,
        audioBase64,
        mimeType,
        lyrics: lyrics.trim(),
        model,
      });
    }
  } catch (err) {
    const raw = extractReadableError(err);
    const lower = raw.toLowerCase();
    const isPaidRequired =
      lower.includes('429') ||
      lower.includes('quota') ||
      lower.includes('resource_exhausted') ||
      lower.includes('403') ||
      lower.includes('permission_denied');

    const status = isPaidRequired ? 429 : formatGeminiError(err, false).status;
    const message = isPaidRequired
      ? 'Lyria music generation requires a billing-enabled (Paid) API key. Please select a paid API key in the Settings > Secrets panel.'
      : formatGeminiError(err, false).message;

    if (wantsSse) {
      sendMusicEvent({ type: 'error', code: status, message });
      res.end();
    } else {
      res.status(status).json({ error: message });
    }
  }
});

const ALLOWED_VIDEO_ASPECT_RATIOS = new Set(['16:9', '9:16']);
const ALLOWED_VIDEO_RESOLUTIONS = new Set(['360p', '720p', '1080p']);
const ALLOWED_VIDEO_DURATIONS = new Set([
  '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s',
]);

app.post('/api/video/generate', async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'API key is not set in Settings > Secrets.' });
    return;
  }

  const body = req.body as {
    prompt?: string;
    aspectRatio?: string;
    duration?: string;
    resolution?: string;
    imageBase64?: string;
    imageMimeType?: string;
    previousInteractionId?: string;
  };

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const aspectRatio =
    typeof body.aspectRatio === 'string' && ALLOWED_VIDEO_ASPECT_RATIOS.has(body.aspectRatio)
      ? (body.aspectRatio as '16:9' | '9:16')
      : '16:9';
  const duration =
    typeof body.duration === 'string' && ALLOWED_VIDEO_DURATIONS.has(body.duration)
      ? body.duration
      : '8s';
  const resolution =
    typeof body.resolution === 'string' && ALLOWED_VIDEO_RESOLUTIONS.has(body.resolution)
      ? (body.resolution as '360p' | '720p' | '1080p')
      : '720p';
  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const imageMimeType =
    typeof body.imageMimeType === 'string' && body.imageMimeType.startsWith('image/')
      ? body.imageMimeType
      : 'image/png';
  const previousInteractionId =
    typeof body.previousInteractionId === 'string' ? body.previousInteractionId.trim() : '';

  if (!prompt) {
    res.status(400).json({ error: 'A video prompt is required.' });
    return;
  }

  try {
    const ai = getBetaAiClient(apiKey, 300000);
    const inputPayload = imageBase64
      ? [
          {
            type: 'image' as const,
            mime_type: imageMimeType,
            data: imageBase64,
          },
          {
            type: 'text' as const,
            text: prompt,
          },
        ]
      : prompt;

    const interaction = await ai.interactions.create(
      {
        model: MODEL_VIDEO,
        ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
        input: inputPayload,
        background: false,
        store: true,
        stream: false,
        response_format: {
          type: 'video',
          aspect_ratio: aspectRatio,
          duration,
          resolution,
        },
      } as Parameters<typeof ai.interactions.create>[0],
      { timeout: 300000 }
    );

    const typedInteraction = interaction as unknown as {
      id?: string;
      output_video?: { data?: string; uri?: string; mime_type?: string };
      steps?: Array<{
        type?: string;
        content?: Array<{ type?: string; data?: string; uri?: string; mime_type?: string }>;
      }>;
    };

    let videoPart = typedInteraction.output_video;
    if (!videoPart?.data && !videoPart?.uri && Array.isArray(typedInteraction.steps)) {
      for (const step of typedInteraction.steps) {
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
      res.status(502).json({
        error: 'Video generation returned no video output. Please try adjusting your prompt.',
      });
      return;
    }

    const mimeType = videoPart.mime_type || 'video/mp4';
    res.json({
      videoBase64: videoPart.data || undefined,
      videoProxyUrl:
        !videoPart.data && videoPart.uri
          ? `/api/video/proxy?uri=${encodeURIComponent(videoPart.uri)}`
          : undefined,
      mimeType,
      interactionId: typedInteraction.id,
      aspectRatio,
      duration,
      resolution,
      model: 'axionyx-video-1.2',
    });
  } catch (err) {
    const raw = extractReadableError(err);
    console.warn('[Video Generate Error]', raw);
    const lower = raw.toLowerCase();
    if (
      lower.includes('429') ||
      lower.includes('quota') ||
      lower.includes('resource_exhausted') ||
      lower.includes('403') ||
      lower.includes('permission_denied')
    ) {
      res.status(429).json({
        error:
          'Video generation requires a billing-enabled (Paid) API key. Please select a paid API key in the Settings > Secrets panel.',
      });
      return;
    }
    const formatted = formatGeminiError(err, false);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.get('/api/video/proxy', async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  const rawUri = typeof req.query.uri === 'string' ? req.query.uri.trim() : '';
  if (!apiKey || !rawUri) {
    res.status(400).json({ error: 'Invalid video proxy request.' });
    return;
  }
  try {
    const parsed = new URL(rawUri);
    if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('googleapis.com')) {
      res.status(403).json({ error: 'Blocked proxy target host.' });
      return;
    }
    const upstream = await fetch(parsed.toString(), {
      headers: { 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(60000),
    });
    if (!upstream.ok) {
      res.status(upstream.status).json({ error: `Failed to fetch generated video (${upstream.status}).` });
      return;
    }
    const contentType = upstream.headers.get('content-type') || 'video/mp4';
    const arr = await upstream.arrayBuffer();
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(Buffer.from(arr));
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to stream generated video.',
    });
  }
});

app.post('/api/3d/generate', async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'API key is not set in Settings > Secrets.' });
    return;
  }

  const body = req.body as { prompt?: string };
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) {
    res.status(400).json({ error: 'Please enter an object name or description to build in 3D.' });
    return;
  }

  try {
    const blueprint = await generateCustom3DBlueprint(apiKey, prompt, getAiClient);
    res.json(blueprint);
  } catch (err) {
    const formatted = formatGeminiError(err, false);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.post('/api/audio/transcribe', async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'API key is not set in Settings > Secrets.' });
    return;
  }

  const body = req.body as { audioBase64?: string; mimeType?: string };
  const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
  const mimeType = typeof body.mimeType === 'string' && body.mimeType.startsWith('audio/')
    ? body.mimeType.split(';')[0]
    : 'audio/webm';

  if (!audioBase64) {
    res.status(400).json({ error: 'Audio recording data is required.' });
    return;
  }

  const transcribeInstruction =
    'Transcribe this spoken audio accurately in its original language (Bengali or English). Output only the transcribed words.';
  let lastErr: unknown = null;

  // Primary: gemini-3.5-transcribe via Interactions API (v1beta)
  try {
    const ai = getBetaAiClient(apiKey, 12000);
    const interaction = await ai.interactions.create(
      {
        model: MODEL_TRANSCRIBE,
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: mimeType,
          },
          {
            type: 'text',
            text: transcribeInstruction,
          },
        ],
      } as Parameters<typeof ai.interactions.create>[0],
      { timeout: 12000 }
    );
    const typed = interaction as unknown as {
      output_text?: string;
      steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
    };
    let interactionText = (typed.output_text ?? '').trim();
    if (!interactionText && Array.isArray(typed.steps)) {
      for (const step of typed.steps) {
        if (step.type === 'model_output' && Array.isArray(step.content)) {
          const textPart = step.content.find((c) => c.type === 'text' && typeof c.text === 'string');
          if (textPart?.text) {
            interactionText = textPart.text.trim();
            break;
          }
        }
      }
    }
    res.json({ text: interactionText, model: MODEL_TRANSCRIBE });
    return;
  } catch (err) {
    lastErr = err;
  }

  const transcribeModels = [MODEL_TRANSCRIBE, MODEL_FALLBACK, MODEL_FAST];
  for (const model of transcribeModels) {
    try {
      const ai = model === MODEL_TRANSCRIBE ? getBetaAiClient(apiKey, 12000) : getAiClient(apiKey, 12000);
      const response = await ai.models.generateContent({
        model,
        contents: {
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            { text: transcribeInstruction },
          ],
        },
      });

      const text = (response.text ?? '').trim();
      res.json({ text, model });
      return;
    } catch (err) {
      lastErr = err;
      const msg = extractReadableError(err).toLowerCase();
      const canFallback =
        msg.includes('429') ||
        msg.includes('quota') ||
        msg.includes('resource_exhausted') ||
        msg.includes('503') ||
        msg.includes('unavailable') ||
        msg.includes('high demand') ||
        msg.includes('404') ||
        msg.includes('not_found') ||
        msg.includes('not found') ||
        msg.includes('not supported') ||
        msg.includes('timeout');
      if (!canFallback) break;
    }
  }

  const formatted = formatGeminiError(lastErr, false);
  res.status(formatted.status).json({ error: formatted.message });
});

let voiceTtsCooldownUntil = 0;

async function synthesizeBoyFastTts(
  apiKey: string,
  rawText: string
): Promise<{ audioBase64: string; mimeType: string } | null> {
  const text = rawText.trim().slice(0, 1500);
  if (!apiKey || !text || Date.now() < voiceTtsCooldownUntil) {
    return null;
  }

  const isBengali = /[\u0980-\u09FF]/.test(text);
  try {
    const ai = getBetaAiClient(apiKey, 8000);
    const ttsPromise = ai.interactions.create(
      {
        model: MODEL_TTS,
        input: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Natural, warm young male boy voice speaking at a normal, comfortable human conversational pace, clearly and expressively',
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
      } as Parameters<typeof ai.interactions.create>[0],
      { timeout: 8000 }
    );
    ttsPromise.catch(() => {});

    let timerId: ReturnType<typeof setTimeout> | undefined;
    const interaction = await Promise.race([
      ttsPromise,
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => reject(new Error('TTS timeout')), 7500);
      }),
    ]).finally(() => {
      if (timerId !== undefined) clearTimeout(timerId);
    });

    const audioOut = (
      interaction as unknown as { output_audio?: { data?: string; mime_type?: string } }
    ).output_audio;
    if (audioOut?.data) {
      return {
        audioBase64: audioOut.data,
        mimeType: audioOut.mime_type || 'audio/wav',
      };
    }
  } catch (err) {
    const msg = extractReadableError(err).toLowerCase();
    console.warn(`[TTS ${MODEL_TTS}]`, msg);
    if (msg.includes('429') || msg.includes('quota') || msg.includes('404') || msg.includes('not found')) {
      voiceTtsCooldownUntil = Date.now() + 60000;
    }
  }
  return null;
}

app.post('/api/audio/tts', async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  const body = req.body as { text?: string };
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 1500) : '';
  if (!text) {
    res.status(400).json({ error: 'Text is required for speech synthesis.' });
    return;
  }

  if (apiKey) {
    const tts = await synthesizeBoyFastTts(apiKey, text);
    if (tts) {
      res.json(tts);
      return;
    }
  }

  res.status(200).json({ fallback: 'browser' });
});

function parseVoiceTurnOutput(raw: string): { isEmpty: boolean; userText: string; replyText: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { isEmpty: true, userText: '', replyText: '' };

  if (/^USER:\s*(EMPTY|SILENCE|NOISE|INAUDIBLE|NONE|\[.*\])\s*$/im.test(trimmed)) {
    return { isEmpty: true, userText: '', replyText: '' };
  }

  const userMatch = trimmed.match(/^USER:\s*(.+)$/im);
  const replyMatch = trimmed.match(/REPLY:\s*([\s\S]+)$/i);

  const userText = userMatch ? userMatch[1].trim() : '';
  let replyText = replyMatch ? replyMatch[1].trim() : '';

  if (!replyText) {
    replyText = trimmed.replace(/^USER:\s*.*$/im, '').replace(/^REPLY:\s*/im, '').trim();
  }

  if (!replyText && userText) {
    replyText = userText;
  }

  if (!replyText || /^\[?(silence|inaudible|no speech|noise|music)\]?$/i.test(replyText)) {
    return { isEmpty: true, userText: '', replyText: '' };
  }

  return {
    isEmpty: false,
    userText: userText || '(voice)',
    replyText,
  };
}

app.post('/api/voice/turn', async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'API key is not set in Settings > Secrets.' });
    return;
  }

  const body = req.body as {
    text?: string;
    audioBase64?: string;
    mimeType?: string;
    history?: HistoryTurn[];
  };

  const directText = typeof body.text === 'string' ? body.text.trim() : '';
  const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
  const mimeType =
    typeof body.mimeType === 'string' && body.mimeType.startsWith('audio/')
      ? body.mimeType.split(';')[0]
      : 'audio/webm';
  const history = Array.isArray(body.history) ? body.history : [];

  if (!directText && !audioBase64) {
    res.status(200).json({ empty: true });
    return;
  }

  // Fast deterministic rule/math/date check for pre-recognized speech text (0ms)
  if (directText) {
    const instantReply = tryDeterministicAnswer(directText);
    if (instantReply) {
      const tts = await synthesizeBoyFastTts(apiKey, instantReply);
      res.json({
        userText: directText,
        replyText: instantReply,
        ...(tts ?? { fallback: 'browser' }),
      });
      return;
    }
  }

  const contents: Content[] = [];
  for (const turn of history.slice(-6)) {
    if ((turn.role === 'user' || turn.role === 'model') && typeof turn.text === 'string' && turn.text.trim()) {
      const cleanText = turn.text.trim();
      if (contents.length === 0 && turn.role === 'model') continue;
      const prev = contents[contents.length - 1];
      if (prev && prev.role === turn.role) {
        prev.parts = [...(prev.parts ?? []), { text: cleanText }];
      } else {
        contents.push({ role: turn.role, parts: [{ text: cleanText }] });
      }
    }
  }

  const voiceSystemInstruction = buildSystemInstruction(true);
  const baseVoiceAttempts: Array<{ model: string; thinking: ThinkingLevel; timeoutMs: number }> = [
    { model: MODEL_FAST, thinking: ThinkingLevel.LOW, timeoutMs: 4200 },
    { model: MODEL_FALLBACK, thinking: ThinkingLevel.MINIMAL, timeoutMs: 6500 },
  ];
  const chatAttempts = getOrderedAttempts(baseVoiceAttempts);

  const solveTextTurn = async (spokenText: string): Promise<string> => {
    const instant = tryDeterministicAnswer(spokenText);
    if (instant) return instant;

    let preSearchResults: Array<{ title: string; url: string; snippet: string }> = [];
    let promptText = spokenText;

    if (shouldAutoGround(spokenText)) {
      const preSearch = await searchLiveKnowledge(spokenText).catch(() => ({ results: [] }));
      if (preSearch.results.length > 0) {
        preSearchResults = preSearch.results;
        const snippet = preSearch.results
          .slice(0, 2)
          .map((r) => `[${r.title}] ${r.snippet}`)
          .join('\n');
        promptText = `${spokenText}\n\n<verified_fact>\n${snippet}\n</verified_fact>\nAnswer strictly point-to-point in 1-2 short sentences using the verified fact above.`;
      }
    }

    const turnContents: Content[] = [...contents];
    const lastTurn = turnContents[turnContents.length - 1];
    if (lastTurn && lastTurn.role === 'user') {
      lastTurn.parts = [...(lastTurn.parts ?? []), { text: promptText }];
    } else {
      turnContents.push({ role: 'user', parts: [{ text: promptText }] });
    }

    const relevantTools = preSearchResults.length > 0
      ? []
      : selectRelevantDeclarations(spokenText).filter(
          (d) =>
            d.name !== generateImageDeclaration.name &&
            d.name !== searchLiveKnowledgeDeclaration.name
        );

    let replyText = '';
    for (let round = 0; round < 2; round++) {
      let roundText = '';
      const functionCalls: Array<{ id?: string; name: string; args?: Record<string, unknown> }> = [];
      let modelParts: Part[] = [];

      for (const cfg of chatAttempts) {
        const maxRetries = cfg.model === MODEL_FALLBACK ? 3 : 1;
        for (let attemptIdx = 0; attemptIdx < maxRetries; attemptIdx++) {
          try {
            const ai = getAiClient(apiKey, cfg.timeoutMs);
            const reqPromise = ai.models.generateContent({
              model: cfg.model,
              contents: turnContents,
              config: {
                systemInstruction: voiceSystemInstruction,
                thinkingConfig: { thinkingLevel: cfg.thinking },
                ...(round === 0 && relevantTools.length > 0
                  ? { tools: [{ functionDeclarations: relevantTools }] }
                  : {}),
              },
            });
            reqPromise.catch(() => {});
            let timerId: ReturnType<typeof setTimeout> | undefined;
            const resp = await Promise.race([
              reqPromise,
              new Promise<never>((_, reject) => {
                timerId = setTimeout(() => reject(new Error('Voice turn timeout')), cfg.timeoutMs);
              }),
            ]).finally(() => {
              if (timerId !== undefined) clearTimeout(timerId);
            });
            const parts = resp.candidates?.[0]?.content?.parts ?? [];
            modelParts = parts;
            for (const p of parts) {
              if (!p.thought && typeof p.text === 'string' && p.text.trim()) {
                roundText += p.text;
              }
              if (p.functionCall?.name) {
                functionCalls.push({
                  id: p.functionCall.id,
                  name: p.functionCall.name,
                  args: (p.functionCall.args as Record<string, unknown> | undefined) ?? {},
                });
              }
            }
            if (roundText.trim() || functionCalls.length > 0) {
              modelCooldownUntil.delete(cfg.model);
              break;
            }
          } catch (err) {
            const rawErr = extractReadableError(err);
            console.warn(`[Voice Text ${cfg.model}]`, rawErr);
            const lowerErr = rawErr.toLowerCase();
            if (lowerErr.includes('429') || lowerErr.includes('quota') || lowerErr.includes('resource_exhausted')) {
              markModelQuotaCooldown(cfg.model, rawErr);
              break;
            }
            const isTransient503 =
              lowerErr.includes('503') ||
              lowerErr.includes('high demand') ||
              lowerErr.includes('unavailable') ||
              lowerErr.includes('overloaded');
            if (isTransient503 && attemptIdx + 1 < maxRetries) {
              await new Promise((r) => setTimeout(r, 150 * (attemptIdx + 1)));
              continue;
            }
            break;
          }
        }
        if (roundText.trim() || functionCalls.length > 0) break;
      }

      if (functionCalls.length > 0 && round === 0) {
        turnContents.push({ role: 'model', parts: modelParts });
        const results = await Promise.all(
          functionCalls.map(async (c) => ({
            call: c,
            out: await executeToolCall(c.name, c.args, apiKey, []),
          }))
        );
        turnContents.push({
          role: 'user',
          parts: results.map(({ call, out }) => ({
            functionResponse: { id: call.id, name: call.name, response: out.result },
          })),
        });
        continue;
      }

      replyText = roundText.trim();
      break;
    }

    if (!replyText) {
      const liveToolReply = await tryLiveToolDirectAnswer(spokenText);
      if (liveToolReply) return liveToolReply;

      if (preSearchResults.length === 0 && shouldUseEncyclopediaFallback(spokenText)) {
        const quickWiki = await searchLiveKnowledge(spokenText).catch(() => ({ results: [] }));
        preSearchResults = quickWiki.results;
      }
      const verifiedReply = buildVerifiedQuotaFallbackReply(spokenText, preSearchResults);
      if (verifiedReply) return verifiedReply;

      const isBengaliVoice = /[\u0980-\u09FF]/.test(spokenText);
      return isBengaliVoice
        ? 'AI সার্ভার এখন অতিরিক্ত ব্যস্ত আছে বা ফ্রি কোটা শেষ হয়েছে। কয়েক সেকেন্ড পর আবার চেষ্টা করুন অথবা Settings থেকে Paid API Key যোগ করুন।'
        : 'The AI service is currently experiencing high demand or reached its free daily limit. Please retry shortly or select a paid key in Settings.';
    }

    return replyText;
  };

  // FAST TEXT PATH (when browser SpeechRecognition captured user's speech)
  if (directText) {
    const replyText = await solveTextTurn(directText);
    const tts = await synthesizeBoyFastTts(apiKey, replyText);
    res.json({
      userText: directText,
      replyText,
      ...(tts ?? { fallback: 'browser' }),
    });
    return;
  }

  // AUDIO PATH: Fast transcription via gemini-3.5-transcribe (~1.5s) -> instant rule/factual/LLM solve
  try {
    const ai = getBetaAiClient(apiKey, 5500);
    const interaction = await ai.interactions.create(
      {
        model: MODEL_TRANSCRIBE,
        input: [
          { type: 'audio', data: audioBase64, mime_type: mimeType },
          {
            type: 'text',
            text: 'Transcribe this spoken audio accurately in its original language (Bengali or English). If only silence or background noise, output ONLY: EMPTY',
          },
        ],
      } as Parameters<typeof ai.interactions.create>[0],
      { timeout: 5500 }
    );
    const transcript = ((interaction as unknown as { output_text?: string }).output_text ?? '').trim();
    if (!transcript || /^EMPTY$/i.test(transcript) || /^\[?(silence|inaudible|noise|no speech)\]?$/i.test(transcript)) {
      res.status(200).json({ empty: true });
      return;
    }
    const replyText = await solveTextTurn(transcript);
    const tts = await synthesizeBoyFastTts(apiKey, replyText);
    res.json({ userText: transcript, replyText, ...(tts ?? { fallback: 'browser' }) });
    return;
  } catch (tErr) {
    console.warn(`[Voice Transcribe ${MODEL_TRANSCRIBE}]`, extractReadableError(tErr));
  }

  for (const tModel of [MODEL_FALLBACK]) {
    try {
      const ai = getAiClient(apiKey, 5500);
      const tPromise = ai.models.generateContent({
        model: tModel,
        contents: {
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            { text: 'Transcribe this spoken audio accurately in its original language (Bengali or English). If only silence or background noise, output ONLY: EMPTY' },
          ],
        },
      });
      tPromise.catch(() => {});
      let tTimer: ReturnType<typeof setTimeout> | undefined;
      const tResp = await Promise.race([
        tPromise,
        new Promise<never>((_, reject) => {
          tTimer = setTimeout(() => reject(new Error('Transcribe timeout')), 5500);
        }),
      ]).finally(() => {
        if (tTimer !== undefined) clearTimeout(tTimer);
      });
      const transcript = (tResp.text ?? '').trim();
      if (!transcript || /^EMPTY$/i.test(transcript) || /^\[?(silence|inaudible|noise|no speech)\]?$/i.test(transcript)) {
        res.status(200).json({ empty: true });
        return;
      }

      const replyText = await solveTextTurn(transcript);
      const tts = await synthesizeBoyFastTts(apiKey, replyText);
      res.json({
        userText: transcript,
        replyText,
        ...(tts ?? { fallback: 'browser' }),
      });
      return;
    } catch (tErr) {
      console.warn(`[Voice Transcribe ${tModel}]`, extractReadableError(tErr));
    }
  }

  // Fallback direct multimodal audio pass if transcription models were unavailable
  const audioTurnParts: Part[] = [
    { inlineData: { mimeType, data: audioBase64 } },
    {
      text: 'If complete silence/noise, reply ONLY "USER: EMPTY". Otherwise reply in exact 2 lines:\nUSER: <transcript>\nREPLY: <strictly point-to-point 1-2 short sentences, matching user language, zero symbols>.',
    },
  ];

  const lastTurn = contents[contents.length - 1];
  if (lastTurn && lastTurn.role === 'user') {
    lastTurn.parts = [...(lastTurn.parts ?? []), ...audioTurnParts];
  } else {
    contents.push({ role: 'user', parts: audioTurnParts });
  }

  let rawModelOutput = '';
  for (const cfg of chatAttempts) {
    try {
      const ai = getAiClient(apiKey, cfg.timeoutMs);
      const reqPromise = ai.models.generateContent({
        model: cfg.model,
        contents,
        config: {
          systemInstruction: voiceSystemInstruction,
          thinkingConfig: { thinkingLevel: cfg.thinking },
        },
      });
      reqPromise.catch(() => {});
      let timerId: ReturnType<typeof setTimeout> | undefined;
      const resp = await Promise.race([
        reqPromise,
        new Promise<never>((_, reject) => {
          timerId = setTimeout(() => reject(new Error('Voice turn timeout')), cfg.timeoutMs);
        }),
      ]).finally(() => {
        if (timerId !== undefined) clearTimeout(timerId);
      });
      rawModelOutput = (resp.text ?? '').trim();
      if (rawModelOutput) break;
    } catch (err) {
      console.warn(`[Voice Audio Fallback ${cfg.model}]`, extractReadableError(err));
    }
  }

  if (!rawModelOutput && audioBase64.length > 3500) {
    res.json({
      userText: '(voice)',
      replyText: 'I heard you, please repeat that briefly.',
      fallback: 'browser',
    });
    return;
  }

  const parsed = parseVoiceTurnOutput(rawModelOutput);
  if (parsed.isEmpty) {
    res.status(200).json({ empty: true });
    return;
  }

  const ruleOverride = parsed.userText && parsed.userText !== '(voice)'
    ? tryDeterministicAnswer(parsed.userText)
    : null;
  const finalReplyText = ruleOverride ?? parsed.replyText;
  const tts = await synthesizeBoyFastTts(apiKey, finalReplyText);

  res.json({
    userText: parsed.userText,
    replyText: finalReplyText,
    ...(tts ?? { fallback: 'browser' }),
  });
});

let searchGroundingCooldownUntil = 0;
const modelCooldownUntil = new Map<string, number>();

function extractRetryAfterMs(errMsg: string): number {
  const lower = errMsg.toLowerCase();
  if (lower.includes('per day') || lower.includes('free_tier_requests') || /\d+h\d+m/i.test(errMsg)) {
    return 3600000;
  }
  const secMatch = errMsg.match(/retry in\s+(\d+(?:\.\d+)?)\s*s/i);
  if (secMatch?.[1]) {
    const ms = Math.ceil(Number(secMatch[1]) * 1000);
    if (Number.isFinite(ms) && ms > 0) {
      return Math.min(300000, Math.max(5000, ms));
    }
  }
  return 20000;
}

function markModelQuotaCooldown(model: string, errMsg: string): number {
  const ms = extractRetryAfterMs(errMsg);
  modelCooldownUntil.set(model, Date.now() + ms);
  return ms;
}

function isModelAvailable(model: string): boolean {
  return Date.now() >= (modelCooldownUntil.get(model) ?? 0);
}

function getOrderedAttempts<T extends { model: string }>(pairs: T[]): T[] {
  const available = pairs.filter((p) => isModelAvailable(p.model));
  if (available.length > 0) return available;
  return [...pairs].sort(
    (a, b) => (modelCooldownUntil.get(a.model) ?? 0) - (modelCooldownUntil.get(b.model) ?? 0)
  );
}

function shouldUseEncyclopediaFallback(userMessage: string): boolean {
  const lower = userMessage.toLowerCase().trim();
  if (!lower) return false;
  if (
    /\b(write|create|generate|compose|draft|poem|haiku|story|song|lyrics|essay|code|script|program|debug|fix|refactor|translate|summarize|paraphrase|draw|paint|sketch|design)\b/i.test(
      lower
    )
  ) {
    return false;
  }
  return (
    /^(what|who|when|where|how\s+many|how\s+much|which|define|explain|tell\s+me\s+about)\b/i.test(lower) ||
    /\b(capital\s+of|boiling\s+point|melting\s+point|freezing\s+point|population\s+of|release\s+date|released\s+on|launched\s+on|meaning\s+of)\b/i.test(
      lower
    ) ||
    /(কী|কি|কে|কোথায়|কবে|কত|রাজধানী|রিলিজ|লঞ্চ|সংজ্ঞা)/.test(userMessage)
  );
}

async function tryLiveToolDirectAnswer(userMessage: string): Promise<string | null> {
  const trimmed = userMessage.trim();
  if (!trimmed) return null;
  const isBengali = /[\u0980-\u09FF]/.test(trimmed);

  // 1. Live Weather direct lookup
  const wxMatch =
    trimmed.match(/\b(?:weather|temperature|temp|forecast|climate)\b(?:\s+(?:like\s+)?(?:in|at|for|of))?\s+([A-Za-z][A-Za-z\s,.'-]{1,36}?)[?!.\s]*$/i) ||
    trimmed.match(/^([A-Za-z][A-Za-z\s,.'-]{1,30})\s+(?:weather|temperature|forecast)[?!.\s]*$/i);
  if (wxMatch?.[1]) {
    const city = wxMatch[1].replace(/^(today|now|currently|right now)\s+/i, '').trim();
    if (city.length >= 2 && !/^(is|the|a|an|today|now)$/i.test(city)) {
      const wx = await getLiveWeather(city).catch(() => null);
      if (wx && !wx.error && wx.current && typeof wx.current === 'object') {
        const cur = wx.current as Record<string, unknown>;
        const temp = cur.temperature_2m;
        const feels = cur.apparent_temperature;
        const hum = cur.relative_humidity_2m;
        const wind = cur.wind_speed_10m;
        const loc = String(wx.location || city);
        if (temp !== undefined) {
          return isBengali
            ? `${loc}-এর বর্তমান তাপমাত্রা ${temp}°C (অনুভূত ${feels}°C), আর্দ্রতা ${hum}% এবং বাতাসের গতি ${wind} km/h।`
            : `Current weather in ${loc}: ${temp}°C (feels like ${feels}°C), humidity ${hum}%, wind ${wind} km/h.`;
        }
      }
    }
  }

  // 2. Live Currency Exchange direct lookup
  const fxMatch = trimmed.match(
    /\b(?:convert\s+|what\s+is\s+|how\s+much\s+is\s+)?([\d,]+(?:\.\d+)?)?\s*([A-Za-z]{3})\s+(?:to|in|into)\s+([A-Za-z]{3})\b/i
  );
  if (fxMatch) {
    const amount = fxMatch[1] ? Number(fxMatch[1].replace(/,/g, '')) : 1;
    const base = fxMatch[2].toUpperCase();
    const target = fxMatch[3].toUpperCase();
    const validCodes = new Set(['USD', 'EUR', 'GBP', 'JPY', 'INR', 'CAD', 'AUD', 'CHF', 'CNY', 'SGD', 'AED', 'BDT', 'KRW', 'BRL', 'MXN', 'NZD', 'SEK', 'NOK', 'DKK', 'PLN', 'ZAR', 'TRY']);
    if (validCodes.has(base) && validCodes.has(target) && Number.isFinite(amount) && amount > 0) {
      const fx = await getLiveExchangeRates(base, target).catch(() => null);
      const rates = fx?.rates as Record<string, number> | undefined;
      const rate = rates?.[target];
      if (typeof rate === 'number' && Number.isFinite(rate)) {
        const converted = (amount * rate).toLocaleString('en-US', { maximumFractionDigits: 4 });
        return isBengali
          ? `${amount} ${base} = ${converted} ${target} (লাইভ রেট: 1 ${base} = ${rate} ${target})।`
          : `${amount} ${base} = ${converted} ${target} (live rate: 1 ${base} = ${rate} ${target}).`;
      }
    }
  }

  return null;
}

function buildVerifiedQuotaFallbackReply(
  userMessage: string,
  preSearchResults: Array<{ title: string; url: string; snippet: string }>
): string | null {
  const directRule = checkDirectRuleReply(userMessage);
  if (directRule) {
    return directRule;
  }

  const isBengali = /[\u0980-\u09FF]/.test(userMessage);
  const lower = userMessage.toLowerCase();

  // 1. Identity & Go Fast (never exposing internal founder details)
  if (
    /\b(who\s+(are|built|created|made|owns|powers)|go\s*fast|powered by)\b/i.test(lower) ||
    /(কে\s*বানিয়েছে|কে\s*তৈরি|গো ফাস্ট|পরিচয়)/.test(userMessage)
  ) {
    return isBengali
      ? 'আমাকে তৈরি করেছে গো ফাস্ট, যার প্রতিষ্ঠাতা সৌম্যদীপ মহান্তি।'
      : 'I was created by Go Fast, founded by Soumyadeep Mahanti.';
  }

  // 1b. Basic conversational check-ins
  if (
    /\b(how are you|how r u|how do you do|what'?s up)\b/i.test(lower) ||
    /(কেমন আছ|কেমন আছেন)/.test(userMessage)
  ) {
    return isBengali
      ? 'আমি ভালো আছি, বলুন কী জানতে চান?'
      : 'I am doing well and ready to help.';
  }

  // 2. Smart extractive QA over verified Wikipedia results ONLY for actual encyclopedic questions
  if (preSearchResults.length > 0 && shouldUseEncyclopediaFallback(userMessage)) {
    const stopWords = new Set([
      'what', 'is', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'a', 'an', 'how', 'many', 'much',
      'when', 'did', 'was', 'were', 'are', 'do', 'does', 'who', 'which', 'where', 'why', 'tell', 'me', 'about',
    ]);
    const questionWords = lower
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !stopWords.has(w));

    const asksRelease = /\b(release|released|launch|launched|lonch|lonched|published)\b/i.test(lower);
    const asksCapital = /\bcapital\b/i.test(lower);
    const asksBoiling = /\bboiling\s+point\b/i.test(lower);
    const asksHowMany = /\bhow\s+many\b/i.test(lower);

    let bestSentence = '';
    let bestScore = -1;
    let bestKeywordHits = 0;
    let bestTitle = preSearchResults[0].title;

    for (let rIdx = 0; rIdx < preSearchResults.length; rIdx++) {
      const item = preSearchResults[rIdx];
      const cleanSnippet = item.snippet
        .replace(/^Key verified date\/fact:\s*/i, '')
        .replace(/\s*\|\s*Summary:\s*/gi, ' ')
        .replace(/\s*\|\s*/g, ' ')
        .trim();

      const rawSentences = cleanSnippet
        .split(/(?<=[.!?])\s+(?=[A-Z0-9("])/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 15);

      for (let sIdx = 0; sIdx < rawSentences.length; sIdx++) {
        const s = rawSentences[sIdx];
        const sLower = s.toLowerCase();
        // Skip "This is a list..." meta sentences
        if (/^this is a (chronological )?list of\b/i.test(sLower)) continue;

        let score = (preSearchResults.length - rIdx) * 2 + (sIdx === 0 ? 1.5 : 0);
        let keywordHits = 0;
        for (const w of questionWords) {
          if (sLower.includes(w)) {
            score += 3;
            keywordHits += 1;
          }
        }
        if (asksRelease && /\b(released on|was released|will be released|scheduled for|set to release|launch(?:ed)? on)\b/i.test(sLower)) {
          score += /\b(released on|was released)\b/i.test(sLower) ? 16 : 10;
          keywordHits += 1;
        }
        if (asksRelease && /\bgta\s*(?:6|vi)\b/i.test(lower)) {
          if (item.title.toLowerCase() === 'grand theft auto vi') score += 20;
          if (/\b19 november 2026\b/i.test(sLower) || /\bwas released\b/i.test(sLower)) score += 16;
        }
        if (asksCapital && /\b(is the capital|capital\b.*\bis\b|capital city)\b/i.test(sLower)) {
          score += 16;
          keywordHits += 1;
        }
        if (asksBoiling && /\b(100\s*°\s*c|100\s*degrees\s+celsius|212\s*°\s*f)\b/i.test(sLower)) {
          score += 24;
          keywordHits += 1;
        } else if (asksBoiling && /\b(boils at|boiling point)\b/i.test(sLower)) {
          score += 10;
          keywordHits += 1;
        }
        if (asksHowMany && /\b(eight|nine|seven|six|five|four|three|two|one|\d+)\b/i.test(sLower)) {
          score += 6;
        }
        // Penalize incomplete trailing fragments without ending punctuation
        if (!/[.!?]$/.test(s)) {
          score -= 4;
        }

        if (score > bestScore) {
          bestScore = score;
          bestSentence = s;
          bestKeywordHits = keywordHits;
          bestTitle = item.title;
        }
      }
    }

    if (bestSentence && bestKeywordHits >= 1) {
      const normalized = /[.!?]$/.test(bestSentence) ? bestSentence : `${bestSentence}.`;
      const dateMatch = normalized.match(/\b(\d{1,2}\s+[A-Za-z]+\s+\d{4}|[A-Za-z]+\s+\d{1,2},\s+\d{4})\b/);
      if (dateMatch && asksRelease && /\b(released on|was released|published on)\b/i.test(normalized)) {
        return isBengali
          ? `${bestTitle} ${dateMatch[1]}-এ রিলিজ হয়েছে।`
          : `${bestTitle} was released on ${dateMatch[1]}.`;
      }
      return isBengali ? `${bestTitle}: ${normalized}` : normalized;
    }
  }

  return null;
}

function buildContextualFallbackFollowUps(userMessage: string, assistantAnswer: string): string[] {
  const combined = `${userMessage} ${assistantAnswer}`;
  const isBengali = /[\u0980-\u09FF]/.test(combined);
  const topicMatch = userMessage.match(/\b(gta\s*6|grand theft auto|iphone|go\s*fast|weather|bitcoin|ai)\b/i);
  const topic = topicMatch ? topicMatch[1].toUpperCase() : '';
  const isPrivacyRefusal =
    /soum[ay]*deep|somadeep|mohant[yi]|mahant[yi]|সৌম্যদীপ/i.test(userMessage) ||
    /no internal information|অভ্যন্তরীণ তথ্য/i.test(assistantAnswer);
  const isGreeting =
    /\b(hi|hello|hey|how are you|good morning|good evening)\b/i.test(userMessage) ||
    /(হ্যালো|হাই|কেমন আছ|কেমন আছেন|নমস্কার|আসসালামু)/.test(userMessage);

  if (isPrivacyRefusal) {
    return isBengali
      ? [
          'আজকের আবহাওয়া কেমন আছে?',
          'নতুন কোনো টেক খবর বলো',
          'একটি সাধারণ প্রশ্ন করতে চাই',
        ]
      : [
          'What is the weather today?',
          'Share the latest tech news',
          'Help me with a coding question',
        ];
  }

  if (isBengali) {
    if (topic.includes('GTA')) {
      return [
        'GTA 6 কোন কোন প্ল্যাটফর্মে এসেছে?',
        'এই গেমটির গল্প ও চরিত্রগুলো কী?',
        'এটির রেকর্ড ও বিক্রি সম্পর্কে বলবে?',
      ];
    }
    if (topic.includes('GO FAST') || /\b(owner|founder|powers)\b/i.test(userMessage)) {
      return [
        'আজকের আবহাওয়া কেমন আছে?',
        'নতুন কোনো টেক খবর বলবে?',
        'তুমি আর কী কী কাজে সাহায্য করতে পারো?',
      ];
    }
    if (isGreeting) {
      return [
        'আজকের আবহাওয়া কেমন আছে?',
        'নতুন কোনো টেক খবর শোনাবে?',
        'একটি প্রশ্নের উত্তর জানতে চাই',
      ];
    }
    return [
      'এ বিষয়ে আরও কিছু বিস্তারিত বলবে?',
      'এর পেছনের মূল তথ্যটা একটু বুঝিয়ে বলবে?',
      'এটা নিয়ে আর কী জানা জরুরি?',
    ];
  }
  if (topic.includes('GTA')) {
    return [
      'Which platforms is GTA 6 available on?',
      'Who are the main characters in GTA 6?',
      'What records did the launch break?',
    ];
  }
  if (isGreeting) {
    return [
      'What can you help me with today?',
      'What is the latest tech news?',
      'Explain a topic concisely',
    ];
  }
  return [
    'Can you explain this in more detail?',
    'What are the key takeaways here?',
    'What should I explore next?',
  ];
}

async function generateFollowUpQuestions(
  _apiKey: string,
  userMessage: string,
  assistantAnswer: string,
  signal: AbortSignal
): Promise<string[]> {
  if (!assistantAnswer.trim() || signal.aborted) return [];
  // Deterministic contextual follow-ups keep response fast (0ms) and reserve 100% of API quota for main answers
  return buildContextualFallbackFollowUps(userMessage, assistantAnswer);
}

app.post('/api/chat/stream', async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({
      error: 'API key is not set. Configure your key in the Settings > Secrets panel.',
    });
    return;
  }

  const body = req.body as {
    message?: string;
    history?: HistoryTurn[];
    enableSearch?: boolean;
    responseLength?: ResponseLengthMode;
    attachments?: AttachmentInput[];
  };

  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const history = Array.isArray(body.history) ? body.history : [];
  const attachments = Array.isArray(body.attachments) ? body.attachments : [];
  const enableSearch = body.enableSearch === true;
  const responseLength = resolveResponseLengthMode(message, body.responseLength);

  if (!message && attachments.length === 0) {
    res.status(400).json({ error: 'Message or attachment is required.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const abortController = new AbortController();
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      abortController.abort();
    }
  });

  const sendEvent = (payload: Record<string, unknown>) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const startedAt = Date.now();
  let preSearchResults: Array<{ title: string; url: string; snippet: string }> = [];

  try {
    // Immediate 0ms deterministic reply for Soumadeep privacy alerts, simple "Hello" intro, date/time & simple math
    if (message && attachments.length === 0) {
      const directReply = tryDeterministicAnswer(message);
      if (directReply) {
        sendEvent({ type: 'answer', text: directReply });
        sendEvent({
          type: 'done',
          usage: {
            promptTokens: 0,
            thoughtTokens: 0,
            outputTokens: 0,
            durationMs: Date.now() - startedAt,
          },
        });
        const followUps = buildContextualFallbackFollowUps(message, directReply);
        if (followUps.length > 0) {
          sendEvent({ type: 'followups', questions: followUps });
        }
        return;
      }
    }

    const contents: Content[] = [];
    for (const turn of history) {
      if ((turn.role === 'user' || turn.role === 'model') && typeof turn.text === 'string' && turn.text.trim()) {
        const cleanText = turn.text.trim();
        if (contents.length === 0 && turn.role === 'model') {
          continue;
        }
        const prev = contents[contents.length - 1];
        if (prev && prev.role === turn.role) {
          prev.parts = [...(prev.parts ?? []), { text: cleanText }];
        } else {
          contents.push({
            role: turn.role,
            parts: [{ text: cleanText }],
          });
        }
      }
    }

    const userParts: Part[] = [];
    for (const att of attachments) {
      if (att.textContent) {
        userParts.push({
          text: `<attached_file name="${att.name}">\n${att.textContent}\n</attached_file>`,
        });
      } else if (att.dataBase64 && att.mimeType) {
        userParts.push({
          inlineData: {
            mimeType: att.mimeType,
            data: att.dataBase64,
          },
        });
      }
    }
    if (message) {
      userParts.push({ text: message });
    }

    const lastTurn = contents[contents.length - 1];
    if (lastTurn && lastTurn.role === 'user') {
      lastTurn.parts = [...(lastTurn.parts ?? []), ...userParts];
    } else {
      contents.push({ role: 'user', parts: userParts });
    }

    const detectedUrls = extractUrls(message);
    const wantsAutoGround = shouldAutoGround(message);
    const relevantDeclarations = selectRelevantDeclarations(message);
    const systemInstruction = buildSystemInstruction(false, responseLength);

    const seenQueries = new Set<string>();
    const seenSources = new Map<string, GroundingSource>();
    let preGrounded = false;

    // Pre-fetch verified Wikipedia knowledge in 1 fast server call for factual/release-date queries
    // so the LLM answers accurately in a single call instead of burning multiple tool-round requests.
    if (message && wantsAutoGround) {
      const preSearch = await searchLiveKnowledge(message);
      if (preSearch.results.length > 0) {
        preGrounded = true;
        preSearchResults = preSearch.results;
        seenQueries.add(message);
        for (const r of preSearch.results) {
          if (!seenSources.has(r.url)) {
            seenSources.set(r.url, { uri: r.url, title: r.title });
          }
        }
        sendEvent({
          type: 'grounding',
          webSearchQueries: Array.from(seenQueries),
          sources: Array.from(seenSources.values()),
        });
        const contextSnippet = preSearch.results
          .slice(0, 1)
          .map((r) => `[${r.title}] ${r.snippet}`)
          .join('\n');
        const targetTurn = contents[contents.length - 1];
        if (targetTurn && targetTurn.role === 'user') {
          const lengthHint =
            responseLength === 'short'
              ? 'Reply in 1 to 2 very short sentences using the verified facts above and today’s real-world date.'
              : responseLength === 'long'
              ? 'Provide a detailed, well-structured long-form answer using the verified facts above and today’s real-world date.'
              : 'Answer accurately using the verified facts above and today’s real-world date, matching the detail the user asked for.';
          targetTurn.parts = [
            ...(targetTurn.parts ?? []),
            {
              text: `\n<verified_live_reference>\n${contextSnippet}\n</verified_live_reference>\n${lengthHint}`,
            },
          ];
        }
      }
    }

    const needsLiveWebSearch =
      wantsAutoGround ||
      detectedUrls.length > 0 ||
      /\b(search|web|look up|lookup|find online|verify|fact check|news|latest|current|recent|today|price|release|launch|lonch|202[4-9])\b/i.test(
        message
      ) ||
      /(খুঁজে|সার্চ|ওয়েব|খবর|আজকের|দাম|রিলিজ|লঞ্চ|সাম্প্রতিক)/.test(message);
    let activeSearch =
      enableSearch &&
      !preGrounded &&
      needsLiveWebSearch &&
      Date.now() >= searchGroundingCooldownUntil;

    const effectiveDeclarations = preGrounded
      ? relevantDeclarations.filter(
          (d) =>
            d.name !== searchLiveKnowledgeDeclaration.name &&
            d.name !== getCurrentDateTimeDeclaration.name
        )
      : relevantDeclarations;

    const buildRoundTools = (includeBuiltInSearch: boolean): Tool[] => {
      const nextTools: Tool[] = [];
      if (includeBuiltInSearch) {
        nextTools.push({ googleSearch: {} });
        if (detectedUrls.length > 0) {
          nextTools.push({ urlContext: {} });
        }
      }
      // Avoid duplicate search tool conflict when built-in googleSearch is enabled; keep specialized non-search tools
      const filteredDecls = includeBuiltInSearch
        ? effectiveDeclarations.filter((d) => d.name !== searchLiveKnowledgeDeclaration.name)
        : effectiveDeclarations;
      if (filteredDecls.length > 0) {
        nextTools.push({ functionDeclarations: filteredDecls });
      }
      return nextTools;
    };

    const maxToolRounds = activeSearch || effectiveDeclarations.length > 0 ? 5 : 1;

    let promptTokens = 0;
    let thoughtTokens = 0;
    let outputTokens = 0;
    let answerEmitted = false;
    let imageEmitted = false;
    let accumulatedAnswerText = '';

    const streamOneRound = async (
      modelName: string,
      thinkingLevel: ThinkingLevel,
      timeoutMs: number,
      roundTools: Tool[] | undefined,
      withSearchTool: boolean,
      firstChunkDeadlineMs?: number
    ) => {
      const roundAi = getAiClient(apiKey, timeoutMs);
      const streamPromise = createStreamWithRetry(
        roundAi,
        {
          model: modelName,
          contents,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel },
            ...(roundTools && roundTools.length > 0 ? { tools: roundTools } : {}),
            ...(roundTools && roundTools.length > 0 && withSearchTool
              ? { toolConfig: { includeServerSideToolInvocations: true } }
              : {}),
          },
        },
        abortController.signal
      );

      let stream: Awaited<typeof streamPromise>;
      if (firstChunkDeadlineMs) {
        streamPromise.catch(() => {});
        let timerId: ReturnType<typeof setTimeout> | undefined;
        try {
          stream = await Promise.race([
            streamPromise,
            new Promise<never>((_, reject) => {
              timerId = setTimeout(
                () => reject(new Error('Primary model first-byte watchdog timeout')),
                firstChunkDeadlineMs
              );
            }),
          ]);
        } finally {
          if (timerId !== undefined) clearTimeout(timerId);
        }
      } else {
        stream = await streamPromise;
      }

      const roundParts: Part[] = [];
      const pendingCalls: Array<{ id?: string; name: string; args?: Record<string, unknown> }> = [];
      let roundEmittedAnswer = false;

      const iterator = stream[Symbol.asyncIterator]();
      let receivedFirstChunk = false;

      while (true) {
        if (abortController.signal.aborted) break;

        let step: IteratorResult<Awaited<ReturnType<typeof iterator.next>>['value']>;
        if (!receivedFirstChunk && firstChunkDeadlineMs) {
          const nextPromise = iterator.next();
          nextPromise.catch(() => {});
          let chunkTimer: ReturnType<typeof setTimeout> | undefined;
          try {
            step = await Promise.race([
              nextPromise,
              new Promise<never>((_, reject) => {
                chunkTimer = setTimeout(
                  () => reject(new Error('Primary model first-chunk watchdog timeout')),
                  firstChunkDeadlineMs
                );
              }),
            ]);
          } catch (raceErr) {
            if (typeof iterator.return === 'function') {
              Promise.resolve(iterator.return(undefined)).catch(() => {});
            }
            throw raceErr;
          } finally {
            if (chunkTimer !== undefined) clearTimeout(chunkTimer);
          }
          receivedFirstChunk = true;
        } else {
          step = await iterator.next();
        }

        if (step.done) break;
        const chunk = step.value;

        if (chunk.usageMetadata) {
          promptTokens = chunk.usageMetadata.promptTokenCount ?? promptTokens;
          thoughtTokens = chunk.usageMetadata.thoughtsTokenCount ?? thoughtTokens;
          outputTokens = chunk.usageMetadata.candidatesTokenCount ?? outputTokens;
        }

        const candidate = chunk.candidates?.[0];
        const parts = candidate?.content?.parts ?? [];

        for (const part of parts) {
          roundParts.push(part);

          if (!part.thought && typeof part.text === 'string' && part.text.length > 0) {
            answerEmitted = true;
            roundEmittedAnswer = true;
            accumulatedAnswerText += part.text;
            sendEvent({ type: 'answer', text: part.text });
          }

          if (part.functionCall && part.functionCall.name) {
            pendingCalls.push({
              id: part.functionCall.id,
              name: part.functionCall.name,
              args: (part.functionCall.args as Record<string, unknown> | undefined) ?? {},
            });
          }
        }

        const grounding = candidate?.groundingMetadata;
        let groundingUpdated = false;

        if (grounding?.webSearchQueries) {
          for (const q of grounding.webSearchQueries) {
            if (typeof q === 'string' && q.trim() && !seenQueries.has(q.trim())) {
              seenQueries.add(q.trim());
              groundingUpdated = true;
            }
          }
        }

        if (grounding?.groundingChunks) {
          for (const gc of grounding.groundingChunks) {
            const uri = gc.web?.uri;
            const title = gc.web?.title || uri;
            if (uri && !seenSources.has(uri)) {
              seenSources.set(uri, { uri, title: title || uri });
              groundingUpdated = true;
            }
          }
        }

        const urlMeta = candidate?.urlContextMetadata;
        if (urlMeta?.urlMetadata) {
          for (const um of urlMeta.urlMetadata) {
            if (um.retrievedUrl && !seenSources.has(um.retrievedUrl)) {
              seenSources.set(um.retrievedUrl, {
                uri: um.retrievedUrl,
                title: um.retrievedUrl,
              });
              groundingUpdated = true;
            }
          }
        }

        if (groundingUpdated) {
          sendEvent({
            type: 'grounding',
            webSearchQueries: Array.from(seenQueries),
            sources: Array.from(seenSources.values()),
          });
        }
      }

      return { roundParts, pendingCalls, roundEmittedAnswer };
    };

    for (let round = 0; round < maxToolRounds; round++) {
      if (abortController.signal.aborted) break;

      const isFinalRound = round === maxToolRounds - 1;
      const baseTools = buildRoundTools(activeSearch);
      const roundTools =
        baseTools.length > 0 && (!isFinalRound || maxToolRounds === 1) ? baseTools : undefined;

      let roundResult: {
        roundParts: Part[];
        pendingCalls: Array<{ id?: string; name: string; args?: Record<string, unknown> }>;
        roundEmittedAnswer: boolean;
      } | null = null;

      const basePairs: Array<{
        model: string;
        thinking: ThinkingLevel;
        timeoutMs: number;
        watchdogMs?: number;
      }> = [
        {
          model: MODEL_FAST,
          thinking: ThinkingLevel.LOW,
          timeoutMs: responseLength === 'long' ? 18000 : 7500,
          watchdogMs: 4200,
        },
        {
          model: MODEL_FALLBACK,
          thinking: ThinkingLevel.MINIMAL,
          timeoutMs: responseLength === 'long' ? 24000 : 12000,
          watchdogMs: 7800,
        },
      ];
      const attempts = getOrderedAttempts(basePairs);

      let lastRoundErr: unknown = null;
      for (let i = 0; i < attempts.length; i++) {
        if (abortController.signal.aborted) break;
        const cfg = attempts[i];

        const currentBaseTools = buildRoundTools(activeSearch);
        const currentRoundTools =
          currentBaseTools.length > 0 && (!isFinalRound || maxToolRounds === 1)
            ? currentBaseTools
            : undefined;

        try {
          roundResult = await streamOneRound(
            cfg.model,
            cfg.thinking,
            cfg.timeoutMs,
            currentRoundTools,
            activeSearch,
            cfg.watchdogMs
          );
          if (
            roundResult &&
            !roundResult.roundEmittedAnswer &&
            roundResult.pendingCalls.length === 0 &&
            !abortController.signal.aborted
          ) {
            lastRoundErr = new Error('Empty stream response from model');
            continue;
          }
          modelCooldownUntil.delete(cfg.model);
          lastRoundErr = null;
          break;
        } catch (attemptErr) {
          if (abortController.signal.aborted) break;
          lastRoundErr = attemptErr;
          const rawErr = extractReadableError(attemptErr);
          const msg = rawErr.toLowerCase();
          const isQuota =
            msg.includes('resource_exhausted') || msg.includes('429') || msg.includes('quota');
          const isContextOverflow =
            (msg.includes('token') || msg.includes('context') || msg.includes('too large')) &&
            contents.length > 2;
          const isTransient =
            isQuota ||
            isContextOverflow ||
            msg.includes('503') ||
            msg.includes('unavailable') ||
            msg.includes('high demand') ||
            msg.includes('overloaded') ||
            msg.includes('watchdog') ||
            msg.includes('aborted') ||
            msg.includes('econnreset') ||
            msg.includes('fetch failed');

          if (isQuota) {
            markModelQuotaCooldown(cfg.model, rawErr);
          } else if (cfg.model === MODEL_FAST && (msg.includes('watchdog') || msg.includes('timeout'))) {
            modelCooldownUntil.set(cfg.model, Date.now() + 15000);
          }

          if (isContextOverflow) {
            const keepTail = Math.max(2, Math.floor(contents.length / 2));
            contents.splice(0, contents.length - keepTail);
            if (contents[0]?.role === 'model') {
              contents.shift();
            }
            continue;
          }
          if (
            activeSearch &&
            (isQuota ||
              msg.includes('watchdog') ||
              msg.includes('tool') ||
              msg.includes('grounding') ||
              msg.includes('unsupported') ||
              msg.includes('invalid'))
          ) {
            searchGroundingCooldownUntil = Date.now() + 180000;
            activeSearch = false;
            if (!relevantDeclarations.some((d) => d.name === searchLiveKnowledgeDeclaration.name)) {
              relevantDeclarations.push(searchLiveKnowledgeDeclaration);
            }
            if (!relevantDeclarations.some((d) => d.name === fetchWebPageDeclaration.name)) {
              relevantDeclarations.push(fetchWebPageDeclaration);
            }
            if (!relevantDeclarations.some((d) => d.name === getCurrentDateTimeDeclaration.name)) {
              relevantDeclarations.push(getCurrentDateTimeDeclaration);
            }
            i--;
            continue;
          }

          // Non-streaming generateContent fallback on MODEL_FALLBACK if stream hung/503d before emitting text
          if (!answerEmitted && !abortController.signal.aborted && isTransient) {
            for (let dfTry = 0; dfTry < 2; dfTry++) {
              try {
                if (dfTry > 0) await new Promise((r) => setTimeout(r, 450));
                const fallbackAi = getAiClient(apiKey, 11000);
                const directPromise = fallbackAi.models.generateContent({
                  model: MODEL_FALLBACK,
                  contents,
                  config: {
                    systemInstruction,
                    thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
                    ...(currentRoundTools && currentRoundTools.length > 0 ? { tools: currentRoundTools } : {}),
                  },
                });
                directPromise.catch(() => {});
                let dTimer: ReturnType<typeof setTimeout> | undefined;
                const dResp = await Promise.race([
                  directPromise,
                  new Promise<never>((_, reject) => {
                    dTimer = setTimeout(() => reject(new Error('Direct fallback timeout')), 11000);
                  }),
                ]).finally(() => {
                  if (dTimer !== undefined) clearTimeout(dTimer);
                });
                const dParts = dResp.candidates?.[0]?.content?.parts ?? [];
                const dPending: Array<{ id?: string; name: string; args?: Record<string, unknown> }> = [];
                let dEmitted = false;
                for (const p of dParts) {
                  if (!p.thought && typeof p.text === 'string' && p.text.length > 0) {
                    answerEmitted = true;
                    dEmitted = true;
                    accumulatedAnswerText += p.text;
                    sendEvent({ type: 'answer', text: p.text });
                  }
                  if (p.functionCall?.name) {
                    dPending.push({
                      id: p.functionCall.id,
                      name: p.functionCall.name,
                      args: (p.functionCall.args as Record<string, unknown> | undefined) ?? {},
                    });
                  }
                }
                if (dEmitted || dPending.length > 0) {
                  roundResult = { roundParts: dParts, pendingCalls: dPending, roundEmittedAnswer: dEmitted };
                  modelCooldownUntil.delete(MODEL_FALLBACK);
                  lastRoundErr = null;
                  break;
                }
              } catch (directErr) {
                lastRoundErr = directErr;
                const dMsg = extractReadableError(directErr).toLowerCase();
                if (!dMsg.includes('503') && !dMsg.includes('unavailable') && !dMsg.includes('high demand')) {
                  break;
                }
              }
            }
            if (roundResult) break;
          }

          if (!isTransient || answerEmitted || i === attempts.length - 1) {
            throw attemptErr;
          }
        }
      }

      if (lastRoundErr && !roundResult && !abortController.signal.aborted) {
        throw lastRoundErr;
      }

      const roundParts = roundResult?.roundParts ?? [];
      const pendingCalls = roundResult?.pendingCalls ?? [];

      if (pendingCalls.length === 0) {
        break;
      }

      contents.push({
        role: 'model',
        parts: roundParts,
      });

      const functionResponseParts: Part[] = [];
      for (const call of pendingCalls) {
        sendEvent({
          type: 'tool_call',
          id: call.id,
          name: call.name,
          args: call.args ?? {},
        });
      }

      const imageAttachments = attachments.filter(
        (a) => a.dataBase64 && a.mimeType?.startsWith('image/')
      );

      const executedCalls = await Promise.all(
        pendingCalls.map(async (call) => {
          const out = await executeToolCall(call.name, call.args, apiKey, imageAttachments);
          return { call, ...out };
        })
      );

      let updatedGrounding = false;
      for (const { call, result, sources: toolSources, queries: toolQueries, generatedImage } of executedCalls) {
        for (const s of toolSources) {
          if (!seenSources.has(s.uri)) {
            seenSources.set(s.uri, s);
            updatedGrounding = true;
          }
        }
        for (const q of toolQueries) {
          if (!seenQueries.has(q)) {
            seenQueries.add(q);
            updatedGrounding = true;
          }
        }

        if (generatedImage) {
          imageEmitted = true;
          sendEvent({
            type: 'image',
            dataUrl: generatedImage.dataUrl,
            prompt: generatedImage.prompt,
            aspectRatio: generatedImage.aspectRatio,
          });
        }

        sendEvent({
          type: 'tool_result',
          id: call.id,
          name: call.name,
          result,
        });

        functionResponseParts.push({
          functionResponse: {
            id: call.id,
            name: call.name,
            response: result,
          },
        });
      }

      if (updatedGrounding) {
        sendEvent({
          type: 'grounding',
          webSearchQueries: Array.from(seenQueries),
          sources: Array.from(seenSources.values()),
        });
      }

      contents.push({
        role: 'user',
        parts: functionResponseParts,
      });

      // Fast shortcut: if generateImage ran as the sole tool call, respond immediately without an extra LLM round
      if (executedCalls.length === 1 && executedCalls[0].call.name === 'generateImage' && !answerEmitted) {
        const imgCall = executedCalls[0];
        const userAskedBengali = /[\u0980-\u09FF]/.test(message);
        if (imgCall.generatedImage) {
          answerEmitted = true;
          accumulatedAnswerText = userAskedBengali
            ? 'আপনার অনুরোধ করা ছবিটি তৈরি হয়ে গেছে।'
            : 'Your generated image is ready.';
          sendEvent({
            type: 'answer',
            text: accumulatedAnswerText,
          });
          break;
        }
        const imgErr = typeof imgCall.result?.error === 'string' ? imgCall.result.error : '';
        if (imgErr) {
          const isQuota = imgErr.toLowerCase().includes('quota') || imgErr.toLowerCase().includes('429');
          answerEmitted = true;
          accumulatedAnswerText = isQuota
            ? userAskedBengali
              ? 'ছবি তৈরির জন্য একটি বিলিং-সক্রিয় (Paid) API Key প্রয়োজন। অনুগ্রহ করে Settings > Secrets থেকে আপনার Paid API Key নির্বাচন করুন।'
              : 'Image generation requires a billing-enabled (Paid) API key. Please select a paid API key in the Settings > Secrets panel.'
            : userAskedBengali
            ? `দুঃখিত, ছবি তৈরি করা যায়নি: ${imgErr}`
            : `Unable to generate image: ${imgErr}`;
          sendEvent({
            type: 'answer',
            text: accumulatedAnswerText,
          });
          break;
        }
      }
    }

    if (!answerEmitted && !imageEmitted && !abortController.signal.aborted) {
      sendEvent({
        type: 'error',
        code: 502,
        message: 'No response text was returned by the model. Please retry your prompt.',
      });
    } else {
      sendEvent({
        type: 'done',
        usage: {
          promptTokens,
          thoughtTokens,
          outputTokens,
          durationMs: Date.now() - startedAt,
        },
      });

      if (!abortController.signal.aborted && accumulatedAnswerText.trim()) {
        const followUps = await generateFollowUpQuestions(
          apiKey,
          message,
          accumulatedAnswerText,
          abortController.signal
        );
        if (followUps.length > 0 && !abortController.signal.aborted) {
          sendEvent({ type: 'followups', questions: followUps });
        }
      }
    }
  } catch (err) {
    if (!clientClosed) {
      const rawErr = extractReadableError(err).toLowerCase();
      const isQuotaOrTransient =
        rawErr.includes('429') ||
        rawErr.includes('quota') ||
        rawErr.includes('resource_exhausted') ||
        rawErr.includes('503') ||
        rawErr.includes('unavailable') ||
        rawErr.includes('high demand') ||
        rawErr.includes('overloaded') ||
        rawErr.includes('watchdog') ||
        rawErr.includes('timeout') ||
        rawErr.includes('empty stream') ||
        rawErr.includes('econnreset') ||
        rawErr.includes('fetch failed');

      let fallbackReply: string | null = null;
      if (isQuotaOrTransient && message) {
        fallbackReply = await tryLiveToolDirectAnswer(message);
        if (!fallbackReply) {
          let fallbackSearchResults = preSearchResults;
          if (fallbackSearchResults.length === 0 && shouldUseEncyclopediaFallback(message)) {
            const quickWiki = await searchLiveKnowledge(message).catch(() => ({ results: [] }));
            fallbackSearchResults = quickWiki.results;
            if (fallbackSearchResults.length > 0) {
              sendEvent({
                type: 'grounding',
                webSearchQueries: [message],
                sources: fallbackSearchResults.map((r) => ({ uri: r.url, title: r.title })),
              });
            }
          }
          fallbackReply = buildVerifiedQuotaFallbackReply(message, fallbackSearchResults);
        }
      }

      if (fallbackReply) {
        sendEvent({ type: 'answer', text: fallbackReply });
        sendEvent({
          type: 'done',
          usage: {
            promptTokens: 0,
            thoughtTokens: 0,
            outputTokens: 0,
            durationMs: Date.now() - startedAt,
          },
        });
        const followUps = buildContextualFallbackFollowUps(message, fallbackReply);
        if (followUps.length > 0) {
          sendEvent({ type: 'followups', questions: followUps });
        }
      } else {
        const formatted = formatGeminiError(err, enableSearch);
        sendEvent({
          type: 'error',
          code: formatted.status,
          message: formatted.message,
        });
      }
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('/{*splat}', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Axionyx AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
