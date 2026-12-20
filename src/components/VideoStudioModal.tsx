import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Clapperboard,
  Download,
  Film,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';

interface GeneratedVideo {
  id: string;
  prompt: string;
  aspectRatio: '16:9' | '9:16';
  duration: string;
  resolution: string;
  videoUrl: string;
  interactionId?: string;
  model: string;
  createdAt: number;
}

interface VideoStudioModalProps {
  onClose: () => void;
}

const PRESET_PROMPTS = [
  {
    label: 'Cyberpunk Rain',
    prompt: 'Cinematic tracking shot through a neon-lit rain-slicked futuristic street at midnight, reflections shimmering on wet asphalt, shallow depth of field.',
  },
  {
    label: 'Ocean Aerial',
    prompt: 'Smooth drone flight soaring low over turquoise ocean waves crashing against dramatic basalt cliffs at golden sunrise.',
  },
  {
    label: 'Kinetic Watchmaker',
    prompt: 'Macro studio shot of precision brass and titanium watch gears interlocking and spinning in warm rim lighting.',
  },
  {
    label: 'Bioluminescent Forest',
    prompt: 'Gentle camera glide through an enchanted mist-filled forest illuminated by softly glowing cyan fireflies and moss.',
  },
];

function base64ToVideoBlobUrl(base64: string, mimeType: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

export function VideoStudioModal({ onClose }: VideoStudioModalProps) {
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16'>('16:9');
  const [duration, setDuration] = useState<'4s' | '6s' | '8s' | '10s'>('8s');
  const [resolution, setResolution] = useState<'720p' | '1080p'>('720p');
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string>('');
  const [imageMimeType, setImageMimeType] = useState<string>('image/png');
  const [parentInteractionId, setParentInteractionId] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [videos, setVideos] = useState<GeneratedVideo[]>([]);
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
    setImageMimeType(file.type || 'image/png');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleGenerate = async () => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || isGenerating) return;
    setError(null);
    setIsGenerating(true);

    try {
      const resp = await fetch('/api/video/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: cleanPrompt,
          aspectRatio,
          duration,
          resolution,
          ...(imageBase64 ? { imageBase64, imageMimeType } : {}),
          ...(parentInteractionId ? { previousInteractionId: parentInteractionId } : {}),
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        videoBase64?: string;
        videoProxyUrl?: string;
        mimeType?: string;
        interactionId?: string;
        aspectRatio?: '16:9' | '9:16';
        duration?: string;
        resolution?: string;
        model?: string;
        error?: string;
      };

      if (!resp.ok || (!data.videoBase64 && !data.videoProxyUrl)) {
        setError(data.error || `Video generation failed (${resp.status}).`);
        return;
      }

      const mime = data.mimeType || 'video/mp4';
      const videoUrl = data.videoBase64
        ? base64ToVideoBlobUrl(data.videoBase64, mime)
        : String(data.videoProxyUrl);
      if (videoUrl.startsWith('blob:')) {
        objectUrlsRef.current.push(videoUrl);
      }

      setVideos((prev) => [
        {
          id: crypto.randomUUID(),
          prompt: cleanPrompt,
          aspectRatio: data.aspectRatio || aspectRatio,
          duration: data.duration || duration,
          resolution: data.resolution || resolution,
          videoUrl,
          interactionId: data.interactionId,
          model: (data.model || 'axionyx-video-1.2').replace(/gemini-|axiom-/i, 'axionyx-'),
          createdAt: Date.now(),
        },
        ...prev,
      ]);
      setParentInteractionId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error during video generation.');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Axionyx AI Video Studio"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#14171D] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Clapperboard className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white truncate">
                Axionyx AI Video Studio
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Generate, animate, edit, or extend HD video clips in 16:9 or 9:16
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close video studio"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Aspect Ratio Toggle */}
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1015] p-1">
                {(['16:9', '9:16'] as const).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setAspectRatio(ratio)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      aspectRatio === ratio
                        ? 'bg-white dark:bg-[#1E222A] text-slate-950 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {ratio === '16:9' ? '16:9 Landscape' : '9:16 Portrait'}
                  </button>
                ))}
              </div>

              {/* Duration + Resolution */}
              <div className="flex items-center gap-2">
                <select
                  value={duration}
                  onChange={(e) => setDuration(e.target.value as '4s' | '6s' | '8s' | '10s')}
                  aria-label="Video duration"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1015] text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <option value="4s">4s</option>
                  <option value="6s">6s</option>
                  <option value="8s">8s</option>
                  <option value="10s">10s</option>
                </select>

                <select
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value as '720p' | '1080p')}
                  aria-label="Video resolution"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1015] text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <option value="720p">720p HD</option>
                  <option value="1080p">1080p Full HD</option>
                </select>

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
                  <span>{imagePreview ? 'Change Frame' : 'Start Frame'}</span>
                </button>
                {imagePreview && (
                  <button
                    type="button"
                    onClick={() => {
                      setImagePreview(null);
                      setImageBase64('');
                    }}
                    aria-label="Remove start frame"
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
                  alt="Starting frame"
                  className="w-16 h-10 rounded-lg object-cover shrink-0"
                />
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Reference image attached — motion will animate directly from this frame.
                </p>
              </div>
            )}

            {parentInteractionId && (
              <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-xs text-blue-700 dark:text-blue-300">
                <span>Editing / extending your previous generated clip. Describe the change or continuation below.</span>
                <button
                  type="button"
                  onClick={() => setParentInteractionId(null)}
                  className="p-1 rounded hover:bg-blue-100 dark:hover:bg-blue-900/40 cursor-pointer"
                  aria-label="Cancel edit mode"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                parentInteractionId
                  ? 'Describe how to edit or extend the selected video (e.g., Extend this scene as the camera pulls back to reveal the skyline)...'
                  : 'Describe the scene, camera movement, lighting, and action...'
              }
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
                    <span>Rendering Video...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{parentInteractionId ? 'Edit / Extend Clip' : 'Generate Video'}</span>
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
            {videos.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center">
                <Film className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No videos rendered in this session yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Enter a visual prompt above, choose 16:9 or 9:16, and click Generate Video.
                </p>
              </div>
            ) : (
              videos.map((vid) => (
                <div
                  key={vid.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#191D24] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-2">
                        {vid.prompt}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                        {vid.model} · {vid.aspectRatio} · {vid.duration} · {vid.resolution}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {vid.interactionId && (
                        <button
                          type="button"
                          onClick={() => {
                            setParentInteractionId(vid.interactionId!);
                            setPrompt('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#14171D] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>Edit / Extend</span>
                        </button>
                      )}
                      <a
                        href={vid.videoUrl}
                        download={`axionyx-video-${vid.id.slice(0, 6)}.mp4`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium hover:opacity-90"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>MP4</span>
                      </a>
                    </div>
                  </div>

                  <div className="flex justify-center rounded-xl bg-black overflow-hidden">
                    <video
                      controls
                      playsInline
                      loop
                      src={vid.videoUrl}
                      className={
                        vid.aspectRatio === '9:16'
                          ? 'max-h-[380px] aspect-[9/16]'
                          : 'w-full max-h-[380px] aspect-video'
                      }
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
