export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read audio'));
    reader.readAsDataURL(blob);
  });
}

export async function transcribeAudioBlob(blob: Blob): Promise<string> {
  const audioBase64 = await blobToBase64(blob);
  const mimeType = (blob.type || 'audio/webm').split(';')[0];

  const response = await fetch('/api/audio/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioBase64, mimeType }),
  });

  const data = (await response.json()) as { text?: string; error?: string };
  if (!response.ok) {
    throw new Error(data.error || `Transcription failed (${response.status})`);
  }
  return (data.text || '').trim();
}

export function stripMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[\s]*[-*>+]\s+/gm, ' ')
    .replace(/[*_~`]{1,3}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSpeechChunks(text: string, maxLen = 750): string[] {
  if (text.length <= maxLen) return [text];
  const sentences = text.split(/(?<=[.!?।])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const s of sentences) {
    if (!s) continue;
    if ((current ? `${current} ${s}` : s).length <= maxLen) {
      current = current ? `${current} ${s}` : s;
    } else {
      if (current) chunks.push(current);
      if (s.length <= maxLen) {
        current = s;
      } else {
        for (let i = 0; i < s.length; i += maxLen) {
          chunks.push(s.slice(i, i + maxLen));
        }
        current = '';
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [text];
}

export interface SpeechController {
  stop: () => void;
}

const MALE_VOICE_HINT =
  /\b(male|man|boy|guy|daniel|george|ryan|oliver|thomas|arthur|david|mark|alex|fred|aaron|andrew|christopher|eric|roger|steffan|brian|liam|james|henry|william|prabhat|bashkar|tanvir|rishi)\b/i;
const FEMALE_VOICE_HINT =
  /\b(female|woman|girl|samantha|victoria|karen|zira|hazel|susan|sonia|libby|maisie|heera|kalpana|swara|neerja|nabanita|tessa|kate|serena|moira|fiona|veena|lekha|ava|allison)\b/i;

export function pickMaleSpeechVoice(
  voices: SpeechSynthesisVoice[],
  isBengali: boolean
): SpeechSynthesisVoice | undefined {
  const langVoices = isBengali
    ? voices.filter((v) => v.lang.toLowerCase().startsWith('bn'))
    : voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const pool = langVoices.length > 0 ? langVoices : voices;

  return (
    pool.find((v) => MALE_VOICE_HINT.test(v.name) && !FEMALE_VOICE_HINT.test(v.name)) ||
    pool.find((v) => !FEMALE_VOICE_HINT.test(v.name)) ||
    pool[0]
  );
}

export function speakTextWithFallback(
  rawText: string,
  callbacks: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: () => void;
  } = {}
): SpeechController {
  const cleanText = stripMarkdownForSpeech(rawText);
  if (!cleanText) {
    callbacks.onEnd?.();
    return { stop: () => {} };
  }

  const chunks = splitSpeechChunks(cleanText, 360);
  let cancelled = false;
  let started = false;
  let activeAudio: HTMLAudioElement | null = null;
  let activeAudioUrl: string | null = null;
  let activeAbort: AbortController | null = null;

  const notifyStart = () => {
    if (!cancelled && !started) {
      started = true;
      callbacks.onStart?.();
    }
  };

  const cleanupAudio = () => {
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
    if (activeAudio) {
      activeAudio.pause();
      activeAudio.src = '';
      activeAudio = null;
    }
    if (activeAudioUrl) {
      URL.revokeObjectURL(activeAudioUrl);
      activeAudioUrl = null;
    }
  };

  const cleanupAll = () => {
    cleanupAudio();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  const stop = () => {
    cancelled = true;
    cleanupAll();
    callbacks.onEnd?.();
  };

  const speakChunkWithAiTts = async (chunk: string): Promise<boolean> => {
    if (cancelled) return false;
    const controller = new AbortController();
    activeAbort = controller;
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch('/api/audio/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ text: chunk }),
      });
      window.clearTimeout(timer);
      if (!resp.ok || cancelled) return false;
      const data = (await resp.json()) as {
        audioBase64?: string;
        mimeType?: string;
        fallback?: string;
      };
      if (!data.audioBase64 || cancelled) return false;

      const binary = atob(data.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);
      activeAudioUrl = url;

      return await new Promise<boolean>((resolve) => {
        if (cancelled) {
          cleanupAudio();
          resolve(false);
          return;
        }
        const audio = new Audio(url);
        audio.playbackRate = 1.0;
        audio.preservesPitch = true;
        activeAudio = audio;
        audio.onplay = notifyStart;
        audio.onended = () => {
          cleanupAudio();
          resolve(true);
        };
        audio.onerror = () => {
          cleanupAudio();
          resolve(false);
        };
        notifyStart();
        audio.play().catch(() => {
          cleanupAudio();
          resolve(false);
        });
      });
    } catch {
      window.clearTimeout(timer);
      return false;
    } finally {
      if (activeAbort === controller) activeAbort = null;
    }
  };

  const speakChunkWithBrowser = (chunk: string): Promise<void> =>
    new Promise((resolve) => {
      if (cancelled || !('speechSynthesis' in window)) {
        resolve();
        return;
      }
      try {
        const wasActive = window.speechSynthesis.speaking || window.speechSynthesis.pending;
        if (wasActive) {
          window.speechSynthesis.cancel();
        }
        const isBengali = /[\u0980-\u09FF]/.test(chunk);
        const utterance = new SpeechSynthesisUtterance(chunk);
        utterance.lang = isBengali ? 'bn-BD' : 'en-US';
        utterance.rate = 1.0;
        utterance.pitch = 0.88;
        const voices = window.speechSynthesis.getVoices();
        const preferred = pickMaleSpeechVoice(voices, isBengali);
        if (preferred) {
          utterance.voice = preferred;
        }
        utterance.onstart = notifyStart;
        utterance.onend = () => resolve();
        utterance.onerror = () => resolve();
        notifyStart();
        if (wasActive) {
          window.setTimeout(() => {
            if (!cancelled) window.speechSynthesis.speak(utterance);
            else resolve();
          }, 30);
        } else {
          window.speechSynthesis.speak(utterance);
        }
      } catch {
        resolve();
      }
    });

  (async () => {
    for (const chunk of chunks) {
      if (cancelled) break;
      const usedAi = await speakChunkWithAiTts(chunk);
      if (!usedAi && !cancelled) {
        await speakChunkWithBrowser(chunk);
      }
    }

    if (!cancelled) {
      cleanupAll();
      callbacks.onEnd?.();
    }
  })();

  return { stop };
}
