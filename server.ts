import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Modality } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_CHAT_PRIMARY = 'gemini-3.5-flash-lite';
const MODEL_CHAT_FALLBACK = 'gemini-helium';
const MODEL_IMAGE = 'gemini-3.1-flash-lite-image';
const MODEL_TRANSCRIBE = 'gemini-3.5-transcribe';
const MODEL_TTS = 'gemini-3.8-flash-lite-tts';
const MODEL_MUSIC_CLIP = 'lyria-3-clip-preview';
const MODEL_MUSIC_PRO = 'lyria-3-pro-preview';
const MODEL_VIDEO = 'gemini-omni-1.2-flash';

function getServerApiKey(): string {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'undefined' || key === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return key;
}

function createServerAiClient(options?: { apiVersion?: 'v1' | 'v1beta'; timeoutMs?: number }) {
  const apiKey = getServerApiKey();
  return new GoogleGenAI({
    apiKey,
    ...(options?.apiVersion ? { apiVersion: options.apiVersion } : {}),
    ...(options?.timeoutMs ? { httpOptions: { timeout: options.timeoutMs } } : {}),
  });
}

function extractErrorMessage(err: unknown): string {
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

function extractStatusCode(err: unknown, raw: string): number {
  if (typeof err === 'object' && err !== null) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number' && Number.isFinite(status)) return status;
  }
  if (raw.includes('401') || /unauthenticated|api_key_invalid/i.test(raw)) return 401;
  if (raw.includes('403') || /permission_denied/i.test(raw)) return 403;
  if (raw.includes('404') || /not_found/i.test(raw)) return 404;
  if (raw.includes('429') || /resource_exhausted|quota/i.test(raw)) return 429;
  if (raw.includes('503')) return 503;
  return 500;
}

function resolveResponseLengthMode(message: string, requested: string): 'auto' | 'short' | 'long' {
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

function buildSystemInstruction(compact: boolean, responseLength: 'auto' | 'short' | 'long'): string {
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

async function synthesizeSpeechServer(
  rawText: string
): Promise<{ audioBase64: string; mimeType: string } | null> {
  const text = rawText.trim().slice(0, 1500);
  if (!text) return null;
  const isBengali = /[\u0980-\u09FF]/.test(text);
  try {
    const ai = createServerAiClient({ apiVersion: 'v1beta', timeoutMs: 8000 });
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

async function transcribeAudioServer(audioBase64: string, mimeType: string): Promise<string> {
  const cleanMime = mimeType.startsWith('audio/') ? mimeType.split(';')[0] : 'audio/webm';
  const instruction =
    'Transcribe this spoken audio accurately in its original language (Bengali or English). Output only the transcribed words.';
  const ai = createServerAiClient({ apiVersion: 'v1beta', timeoutMs: 20000 });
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '30mb' }));

  const writeSse = (res: express.Response, payload: Record<string, unknown>) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  app.post('/api/chat/stream', async (req, res) => {
    const body = (req.body || {}) as {
      message?: string;
      history?: Array<{ role?: string; text?: string }>;
      attachments?: Array<{
        name?: string;
        mimeType?: string;
        dataBase64?: string;
        textContent?: string;
      }>;
      enableSearch?: boolean;
      responseLength?: string;
    };

    const message = String(body.message ?? '').trim();
    const history = Array.isArray(body.history) ? body.history : [];
    const attachments = Array.isArray(body.attachments) ? body.attachments : [];
    const enableSearch = Boolean(body.enableSearch);
    const effectiveLength = resolveResponseLengthMode(message, String(body.responseLength ?? 'auto'));

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const startedAt = Date.now();
    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    try {
      // Image generation request
      if (attachments.length === 0 && wantsImageGeneration(message)) {
        const ai = createServerAiClient({ timeoutMs: 60000 });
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

        if (img?.data && !clientClosed) {
          const dataUrl = `data:${img.mime_type || 'image/png'};base64,${img.data}`;
          writeSse(res, { type: 'image', dataUrl, prompt: message, aspectRatio });
          writeSse(res, {
            type: 'answer',
            text: /[\u0980-\u09FF]/.test(message)
              ? 'আপনার অনুরোধ অনুযায়ী ছবিটি তৈরি করা হয়েছে।'
              : 'Here is the generated image.',
          });
          writeSse(res, {
            type: 'done',
            usage: {
              promptTokens: 0,
              outputTokens: 0,
              thoughtTokens: 0,
              durationMs: Date.now() - startedAt,
            },
          });
          res.end();
          return;
        }
      }

      const systemInstruction = buildSystemInstruction(false, effectiveLength);
      type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
      const currentParts: Part[] = [];

      for (const att of attachments) {
        if (att.textContent) {
          currentParts.push({
            text: `File "${att.name || 'file'}":\n\`\`\`\n${att.textContent.slice(0, 60000)}\n\`\`\``,
          });
        } else if (
          att.dataBase64 &&
          att.mimeType &&
          (att.mimeType.startsWith('image/') || att.mimeType === 'application/pdf')
        ) {
          currentParts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: att.dataBase64,
            },
          });
        }
      }
      currentParts.push({ text: message || 'Analyze the attached file(s).' });

      const contents = [
        ...history
          .slice(-12)
          .filter((h) => typeof h.text === 'string' && h.text.trim().length > 0)
          .map((h) => ({
            role: h.role === 'model' ? 'model' : 'user',
            parts: [{ text: String(h.text) }],
          })),
        { role: 'user', parts: currentParts },
      ];

      let lastErr: unknown = null;
      for (const model of [MODEL_CHAT_PRIMARY, MODEL_CHAT_FALLBACK]) {
        if (clientClosed) break;
        try {
          const ai = createServerAiClient({ timeoutMs: 60000 });
          const responseStream = await ai.models.generateContentStream({
            model,
            contents,
            config: {
              systemInstruction,
              ...(enableSearch ? { tools: [{ googleSearch: {} }] } : {}),
            },
          });

          let emittedText = false;
          let totalOutputChars = 0;
          const sourceMap = new Map<string, { uri: string; title: string }>();
          const searchQueries = new Set<string>();

          for await (const chunk of responseStream) {
            if (clientClosed) break;
            const textChunk = chunk.text ?? '';
            if (textChunk) {
              emittedText = true;
              totalOutputChars += textChunk.length;
              writeSse(res, { type: 'answer', text: textChunk });
            }

            const grounding = chunk.candidates?.[0]?.groundingMetadata;
            if (grounding) {
              if (Array.isArray(grounding.webSearchQueries)) {
                for (const q of grounding.webSearchQueries) {
                  if (typeof q === 'string' && q.trim()) searchQueries.add(q.trim());
                }
              }
              if (Array.isArray(grounding.groundingChunks)) {
                for (const gc of grounding.groundingChunks) {
                  const uri = gc.web?.uri;
                  if (uri && !sourceMap.has(uri)) {
                    sourceMap.set(uri, { uri, title: gc.web?.title || uri });
                  }
                }
              }
            }
          }

          if (clientClosed) {
            res.end();
            return;
          }

          if (sourceMap.size > 0 || searchQueries.size > 0) {
            writeSse(res, {
              type: 'grounding',
              sources: Array.from(sourceMap.values()),
              webSearchQueries: Array.from(searchQueries),
            });
          }

          if (emittedText) {
            writeSse(res, {
              type: 'done',
              usage: {
                promptTokens: 0,
                outputTokens: Math.ceil(totalOutputChars / 4),
                thoughtTokens: 0,
                durationMs: Date.now() - startedAt,
              },
            });
            res.end();
            return;
          }
        } catch (err) {
          lastErr = err;
          const raw = extractErrorMessage(err);
          const status = extractStatusCode(err, raw);
          if (status === 401 || status === 403 || status === 429) {
            break;
          }
        }
      }

      if (!clientClosed) {
        const msg = extractErrorMessage(lastErr ?? new Error('No response received.'));
        const code = extractStatusCode(lastErr, msg);
        writeSse(res, { type: 'error', code, message: msg });
      }
      res.end();
    } catch (err) {
      if (!clientClosed) {
        const msg = extractErrorMessage(err);
        const code = extractStatusCode(err, msg);
        writeSse(res, { type: 'error', code, message: msg });
      }
      res.end();
    }
  });

  app.post('/api/audio/transcribe', async (req, res) => {
    try {
      const body = (req.body || {}) as { audioBase64?: string; mimeType?: string };
      if (!body.audioBase64) {
        res.status(400).json({ error: 'Missing audio data.' });
        return;
      }
      const text = await transcribeAudioServer(body.audioBase64, body.mimeType || 'audio/webm');
      res.json({ text });
    } catch (err) {
      const msg = extractErrorMessage(err);
      res.status(extractStatusCode(err, msg)).json({ error: msg });
    }
  });

  app.post('/api/audio/tts', async (req, res) => {
    try {
      const body = (req.body || {}) as { text?: string };
      const tts = await synthesizeSpeechServer(String(body.text ?? ''));
      if (!tts) {
        res.json({ audioBase64: null });
        return;
      }
      res.json(tts);
    } catch {
      res.json({ audioBase64: null });
    }
  });

  app.post('/api/voice/turn', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        audioBase64?: string;
        mimeType?: string;
        directText?: string;
        history?: Array<{ role?: string; text?: string }>;
      };
      let userText = String(body.directText ?? '').trim();
      if (!userText && body.audioBase64) {
        userText = await transcribeAudioServer(body.audioBase64, body.mimeType || 'audio/webm');
      }
      if (!userText) {
        res.json({ empty: true });
        return;
      }

      const historyTurns = (Array.isArray(body.history) ? body.history : [])
        .slice(-6)
        .filter((h) => typeof h.text === 'string' && h.text.trim().length > 0)
        .map((h) => ({
          role: h.role === 'model' ? 'model' : 'user',
          parts: [{ text: String(h.text) }],
        }));
      const contents = [...historyTurns, { role: 'user', parts: [{ text: userText }] }];
      const systemInstruction = buildSystemInstruction(true, 'short');

      let replyText = '';
      let lastErr: unknown = null;
      for (const model of [MODEL_CHAT_PRIMARY, MODEL_CHAT_FALLBACK]) {
        try {
          const ai = createServerAiClient({ timeoutMs: 25000 });
          const response = await ai.models.generateContent({
            model,
            contents,
            config: { systemInstruction },
          });
          replyText = (response.text ?? '').trim();
          if (replyText) break;
        } catch (err) {
          lastErr = err;
          const raw = extractErrorMessage(err);
          const status = extractStatusCode(err, raw);
          if (status === 401 || status === 403 || status === 429) throw err;
        }
      }

      if (!replyText) {
        if (lastErr) throw lastErr;
        res.json({ empty: true });
        return;
      }

      const tts = await synthesizeSpeechServer(replyText);
      res.json({
        userText,
        replyText,
        ...(tts ? { audioBase64: tts.audioBase64, mimeType: tts.mimeType } : {}),
      });
    } catch (err) {
      const msg = extractErrorMessage(err);
      res.status(extractStatusCode(err, msg)).json({ error: msg });
    }
  });

  app.post('/api/music/generate', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        prompt?: string;
        mode?: 'clip' | 'pro';
        imageBase64?: string;
        imageMimeType?: string;
      };
      const prompt = String(body.prompt ?? '').trim();
      if (!prompt) {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }

      const model = body.mode === 'pro' ? MODEL_MUSIC_PRO : MODEL_MUSIC_CLIP;
      const ai = createServerAiClient({ apiVersion: 'v1beta', timeoutMs: 120000 });
      const contents = body.imageBase64
        ? {
            parts: [
              { text: prompt },
              {
                inlineData: {
                  data: body.imageBase64,
                  mimeType: body.imageMimeType || 'image/jpeg',
                },
              },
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

      const chunks: Buffer[] = [];
      let lyrics = '';
      let mimeType = 'audio/wav';

      for await (const chunk of responseStream) {
        const parts = chunk.candidates?.[0]?.content?.parts;
        if (!parts) continue;
        for (const part of parts) {
          if (part.inlineData?.data) {
            if (chunks.length === 0 && part.inlineData.mimeType) {
              mimeType = part.inlineData.mimeType;
            }
            chunks.push(Buffer.from(part.inlineData.data, 'base64'));
          }
          if (part.text) {
            lyrics += part.text;
          }
        }
      }

      if (chunks.length === 0) {
        res.status(502).json({ error: 'Music generation returned no audio output.' });
        return;
      }

      res.json({
        audioBase64: Buffer.concat(chunks).toString('base64'),
        mimeType,
        lyrics: lyrics.trim(),
        model,
      });
    } catch (err) {
      const msg = extractErrorMessage(err);
      res.status(extractStatusCode(err, msg)).json({ error: msg });
    }
  });

  app.post('/api/video/generate', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        prompt?: string;
        aspectRatio?: '16:9' | '9:16';
        duration?: string;
        resolution?: '360p' | '720p' | '1080p';
        imageBase64?: string;
        imageMimeType?: string;
        previousInteractionId?: string;
      };
      const prompt = String(body.prompt ?? '').trim();
      if (!prompt) {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }

      const ai = createServerAiClient({ apiVersion: 'v1beta', timeoutMs: 300000 });
      const inputPayload = body.imageBase64
        ? [
            {
              type: 'image' as const,
              mime_type: body.imageMimeType || 'image/png',
              data: body.imageBase64,
            },
            { type: 'text' as const, text: prompt },
          ]
        : prompt;

      const aspectRatio = body.aspectRatio === '9:16' ? '9:16' : '16:9';
      const duration = String(body.duration || '5s');
      const resolution =
        body.resolution === '360p' || body.resolution === '1080p' ? body.resolution : '720p';

      const interaction = await ai.interactions.create({
        model: MODEL_VIDEO,
        ...(body.previousInteractionId
          ? { previous_interaction_id: body.previousInteractionId }
          : {}),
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
        res.status(502).json({ error: 'Video generation returned no video output.' });
        return;
      }

      res.json({
        videoBase64: videoPart.data || undefined,
        videoUri: !videoPart.data && videoPart.uri ? videoPart.uri : undefined,
        mimeType: videoPart.mime_type || 'video/mp4',
        interactionId: typed.id,
        aspectRatio,
        duration,
        resolution,
        model: 'axiodeep-video-1.2',
      });
    } catch (err) {
      const msg = extractErrorMessage(err);
      res.status(extractStatusCode(err, msg)).json({ error: msg });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AxioDeep AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
