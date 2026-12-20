import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Download,
  ImagePlus,
  Loader2,
  Music,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

interface GeneratedTrack {
  id: string;
  prompt: string;
  mode: 'clip' | 'pro';
  model: string;
  audioUrl: string;
  mimeType: string;
  ext: string;
  lyrics: string;
  createdAt: number;
}

interface MusicStudioModalProps {
  onClose: () => void;
}

const PRESET_PROMPTS = [
  {
    label: 'Cinematic Orchestral',
    prompt: 'Cinematic orchestral score with sweeping strings, warm brass swells, and deep timpani, uplifting finale.',
  },
  {
    label: 'Midnight Lo-Fi',
    prompt: 'Warm dusty lo-fi chillhop beat with mellow Rhodes electric piano, vinyl crackle, and soft upright bass.',
  },
  {
    label: 'Synthwave Drive',
    prompt: '1980s retro synthwave night drive track with arpeggiated analog bassline, gated snare, and soaring lead synth.',
  },
  {
    label: 'Acoustic Folk',
    prompt: 'Intimate acoustic fingerstyle guitar with soft cello accompaniment and gentle brush percussion at dusk.',
  },
];

function base64ToAudioBlobUrl(base64: string, mimeType: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

function extensionForAudioMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('flac')) return 'flac';
  return 'mp3';
}

export function MusicStudioModal({ onClose }: MusicStudioModalProps) {
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<'clip' | 'pro'>('clip');
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string>('');
  const [imageMimeType, setImageMimeType] = useState<string>('image/jpeg');
  const [isGenerating, setIsGenerating] = useState(false);
  const [progressText, setProgressText] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [tracks, setTracks] = useState<GeneratedTrack[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const objectUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const u of urls) {
        URL.revokeObjectURL(u);
      }
    };
  }, []);

  const handleImagePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const commaIdx = dataUrl.indexOf(',');
    setImagePreview(dataUrl);
    setImageBase64(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl);
    setImageMimeType(file.type || 'image/jpeg');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleGenerate = async () => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || isGenerating) return;
    setError(null);
    setProgressText('Connecting to Lyria studio...');
    setIsGenerating(true);

    try {
      const resp = await fetch('/api/music/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          prompt: cleanPrompt,
          mode,
          stream: true,
          ...(imageBase64 ? { imageBase64, imageMimeType } : {}),
        }),
      });

      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok && !contentType.includes('text/event-stream')) {
        const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
        setError(errJson.error || `Music generation failed (${resp.status}).`);
        return;
      }

      if (contentType.includes('text/event-stream') && resp.body) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let completed = false;

        const handleEventLine = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) return;
          const payload = line.slice(5).trim();
          if (!payload) return;
          try {
            const ev = JSON.parse(payload) as {
              type: string;
              chunkCount?: number;
              audioBase64?: string;
              mimeType?: string;
              lyrics?: string;
              model?: string;
              message?: string;
            };
            if (ev.type === 'progress') {
              const count = ev.chunkCount ?? 0;
              setProgressText(
                count > 0
                  ? `Synthesizing audio chunks (${count})...`
                  : 'Preparing arrangement...'
              );
            } else if (ev.type === 'done' && ev.audioBase64) {
              const mime = ev.mimeType || 'audio/wav';
              const audioUrl = base64ToAudioBlobUrl(ev.audioBase64, mime);
              objectUrlsRef.current.push(audioUrl);
              const ext = extensionForAudioMime(mime);
              setTracks((prev) => [
                {
                  id: crypto.randomUUID(),
                  prompt: cleanPrompt,
                  mode,
                  model:
                    ev.model ||
                    (mode === 'pro' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview'),
                  audioUrl,
                  mimeType: mime,
                  ext,
                  lyrics: ev.lyrics ?? '',
                  createdAt: Date.now(),
                },
                ...prev,
              ]);
              completed = true;
            } else if (ev.type === 'error' && ev.message) {
              setError(ev.message);
              completed = true;
            }
          } catch {
            // Skip malformed SSE line
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            buffer += decoder.decode();
            for (const tail of buffer.split('\n')) handleEventLine(tail);
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) handleEventLine(line);
        }

        if (!completed && !error) {
          setError('Music stream ended before audio finished.');
        }
        return;
      }

      // JSON fallback
      const data = (await resp.json()) as {
        audioBase64?: string;
        audioDataUrl?: string;
        mimeType?: string;
        lyrics?: string;
        model?: string;
        error?: string;
      };
      if (!data.audioBase64 && !data.audioDataUrl) {
        setError(data.error || 'Music generation returned no audio output.');
        return;
      }
      const mime = data.mimeType || 'audio/wav';
      const audioUrl = data.audioBase64
        ? base64ToAudioBlobUrl(data.audioBase64, mime)
        : String(data.audioDataUrl);
      if (audioUrl.startsWith('blob:')) objectUrlsRef.current.push(audioUrl);

      setTracks((prev) => [
        {
          id: crypto.randomUUID(),
          prompt: cleanPrompt,
          mode,
          model: data.model || (mode === 'pro' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview'),
          audioUrl,
          mimeType: mime,
          ext: extensionForAudioMime(mime),
          lyrics: data.lyrics ?? '',
          createdAt: Date.now(),
        },
        ...prev,
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error during music generation.');
    } finally {
      setIsGenerating(false);
      setProgressText('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Axionyx AI Music Studio"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#14171D] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Music className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white truncate">
                Axionyx AI Music Studio
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Compose 30s clips or full-length tracks from text or mood images
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close music studio"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1015] p-1">
                <button
                  type="button"
                  onClick={() => setMode('clip')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    mode === 'clip'
                      ? 'bg-white dark:bg-[#1E222A] text-slate-950 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Lyria Clip · 30s
                </button>
                <button
                  type="button"
                  onClick={() => setMode('pro')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    mode === 'pro'
                      ? 'bg-white dark:bg-[#1E222A] text-slate-950 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Lyria Pro · Full Track
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImagePick}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>{imagePreview ? 'Change Mood Image' : 'Add Mood Image'}</span>
                </button>
                {imagePreview && (
                  <button
                    type="button"
                    onClick={() => {
                      setImagePreview(null);
                      setImageBase64('');
                    }}
                    aria-label="Remove mood image"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {imagePreview && (
              <div className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#191D24]">
                <img
                  src={imagePreview}
                  alt="Mood reference"
                  className="w-12 h-12 rounded-lg object-cover shrink-0"
                />
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Visual inspiration attached — Lyria will score music matching this image and your prompt.
                </p>
              </div>
            )}

            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe tempo, instruments, mood, genre, or vocals (e.g., Uplifting neo-classical piano and cello in 3/4 time, 96 BPM)..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1015] px-4 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:focus:border-blue-500 resize-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {PRESET_PROMPTS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setPrompt(p.prompt)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191D24] hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleGenerate}
                disabled={!prompt.trim() || isGenerating}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-white transition-colors cursor-pointer shrink-0"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{progressText || 'Composing...'}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Generate Track</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="space-y-3">
            {tracks.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center">
                <Music className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No tracks generated in this session yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Enter a musical prompt above and click Generate Track to compose audio.
                </p>
              </div>
            ) : (
              tracks.map((track) => (
                <div
                  key={track.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#191D24] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-2">
                        {track.prompt}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                        {track.model} · {track.mode === 'pro' ? 'Full Track' : '30s Clip'}
                      </p>
                    </div>
                    <a
                      href={track.audioUrl}
                      download={`axionyx-track-${track.id.slice(0, 6)}.${track.ext}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium hover:opacity-90 shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{track.ext.toUpperCase()}</span>
                    </a>
                  </div>

                  <audio controls src={track.audioUrl} className="w-full h-10" />

                  {track.lyrics && (
                    <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#111318] p-3 text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap max-h-36 overflow-y-auto">
                      {track.lyrics}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
