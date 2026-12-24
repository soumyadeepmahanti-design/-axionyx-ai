import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowUp,
  AudioLines,
  Check,
  FileText,
  Globe,
  Loader2,
  Mic,
  Plus,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Attachment, ResponseLengthMode } from '../types';
import { transcribeAudioBlob } from '../utils/voice';

interface ComposerProps {
  enableSearch: boolean;
  autoSpeak: boolean;
  responseLength: ResponseLengthMode;
  isStreaming: boolean;
  centered?: boolean;
  onToggleSearch: () => void;
  onToggleAutoSpeak: () => void;
  onChangeResponseLength: (mode: ResponseLengthMode) => void;
  onOpenVoiceMode?: () => void;
  onSend: (text: string, attachments: Attachment[], fromVoice?: boolean) => void;
  onStop: () => void;
}

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'csv', 'json', 'ts', 'tsx', 'js', 'jsx', 'py', 'html', 'css',
  'sql', 'xml', 'yaml', 'yml', 'log', 'sh', 'go', 'rs', 'java', 'cpp', 'c',
]);

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

async function readFilesAsAttachments(
  files: FileList | File[]
): Promise<{ items: Attachment[]; skippedReason?: string }> {
  const results: Attachment[] = [];
  const fileArr = Array.from(files);
  let skippedReason: string | undefined;

  for (const file of fileArr) {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      skippedReason = `"${file.name}" exceeds the 20 MB single-file limit.`;
      continue;
    }
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isText =
      file.type.startsWith('text/') ||
      file.type === 'application/json' ||
      TEXT_EXTENSIONS.has(ext);

    if (isText) {
      const textContent = await file.text();
      results.push({
        id: crypto.randomUUID(),
        name: file.name,
        mimeType: file.type || 'text/plain',
        size: file.size,
        textContent,
      });
    } else if (file.type.startsWith('image/') || file.type === 'application/pdf') {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.split(',')[1] || '';
      results.push({
        id: crypto.randomUUID(),
        name: file.name,
        mimeType: file.type,
        size: file.size,
        dataBase64: base64,
        previewUrl: file.type.startsWith('image/') ? dataUrl : undefined,
      });
    } else {
      skippedReason = `"${file.name}" is not a supported image, PDF, or text/code file.`;
    }
  }

  return { items: results, skippedReason };
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function Composer({
  enableSearch,
  autoSpeak,
  responseLength,
  isStreaming,
  centered = false,
  onToggleSearch,
  onToggleAutoSpeak,
  onChangeResponseLength,
  onOpenVoiceMode,
  onSend,
  onStop,
}: ComposerProps) {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [audioLevels, setAudioLevels] = useState<number[]>(
    () => [0.22, 0.3, 0.25, 0.36, 0.28, 0.4, 0.35, 0.26, 0.34, 0.24, 0.3, 0.22]
  );
  const [micError, setMicError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  const adjustHeight = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 192)}px`;
  };

  const cleanupRecordingResources = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  useEffect(() => {
    return () => {
      cleanupRecordingResources();
    };
  }, []);

  const handleSubmit = () => {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || isStreaming || isTranscribing) return;
    onSend(trimmed, attachments, false);
    setText('');
    setAttachments([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handlePaste = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = e.clipboardData?.files;
    if (files && files.length > 0) {
      const { items, skippedReason } = await readFilesAsAttachments(files);
      if (skippedReason) setMicError(skippedReason);
      if (items.length > 0) {
        e.preventDefault();
        setAttachments((prev) => [...prev, ...items]);
      }
    }
  };

  const handleFileChange = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setMicError(null);
    const { items, skippedReason } = await readFilesAsAttachments(files);
    if (skippedReason) setMicError(skippedReason);
    if (items.length > 0) {
      setAttachments((prev) => [...prev, ...items]);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const startRecording = async () => {
    if (isRecording || isTranscribing || isStreaming) return;
    setMicError(null);
    setRecordSeconds(0);
    audioChunksRef.current = [];

    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone access is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const mimeType = preferredTypes.find((t) =>
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)
      );
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };
      recorder.start(200);
      setIsRecording(true);

      // Live frequency visualizer via Web Audio AnalyserNode with subtle ambient pulse
      try {
        const ctx = new AudioContext();
        ctx.resume().catch(() => {});
        audioContextRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const barCount = 12;

        const tick = (now: number) => {
          analyser.getByteFrequencyData(dataArray);
          const buckets = Array.from({ length: barCount }, (_, i) => {
            const binIdx = Math.min(dataArray.length - 1, i + 1);
            const energy = (dataArray[binIdx] ?? 0) / 175;
            const ambient = 0.2 + 0.08 * Math.sin(now * 0.006 + i * 0.65);
            return Math.max(0.18, Math.min(1, Math.max(ambient, energy)));
          });
          setAudioLevels(buckets);
          rafRef.current = window.requestAnimationFrame(tick);
        };
        rafRef.current = window.requestAnimationFrame(tick);
      } catch {
        // Fallback gentle ambient pulse if AnalyserNode is unavailable
        const tickAmbient = (now: number) => {
          const buckets = Array.from({ length: 12 }, (_, i) =>
            0.22 + 0.14 * (0.5 + 0.5 * Math.sin(now * 0.007 + i * 0.7))
          );
          setAudioLevels(buckets);
          rafRef.current = window.requestAnimationFrame(tickAmbient);
        };
        rafRef.current = window.requestAnimationFrame(tickAmbient);
      }

      timerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      cleanupRecordingResources();
      setIsRecording(false);
      setMicError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Please allow microphone access in your browser.'
          : 'Unable to access microphone.'
      );
    }
  };

  const cancelRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore
      }
    }
    cleanupRecordingResources();
    audioChunksRef.current = [];
    setIsRecording(false);
  };

  const stopRecordingAndResolveText = async (): Promise<string> => {
    const recorder = mediaRecorderRef.current;

    const blob = await new Promise<Blob | null>((resolve) => {
      if (!recorder || recorder.state === 'inactive') {
        resolve(
          audioChunksRef.current.length > 0
            ? new Blob(audioChunksRef.current, { type: 'audio/webm' })
            : null
        );
        return;
      }
      let settled = false;
      const finish = (result: Blob | null) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      const safetyTimer = window.setTimeout(() => {
        finish(
          audioChunksRef.current.length > 0
            ? new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' })
            : null
        );
      }, 1500);
      recorder.onstop = () => {
        window.clearTimeout(safetyTimer);
        const mime = recorder.mimeType || 'audio/webm';
        finish(new Blob(audioChunksRef.current, { type: mime }));
      };
      try {
        recorder.stop();
      } catch {
        window.clearTimeout(safetyTimer);
        finish(null);
      }
    });

    cleanupRecordingResources();
    setIsRecording(false);

    if (!blob || blob.size < 400) {
      return '';
    }

    setIsTranscribing(true);
    try {
      return await transcribeAudioBlob(blob);
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleFinishToInput = async () => {
    setMicError(null);
    try {
      const transcript = await stopRecordingAndResolveText();
      if (!transcript) {
        setMicError('No speech detected. Please speak clearly and try again.');
        return;
      }
      const next = text.trim() ? `${text.trim()} ${transcript}` : transcript;
      setText(next);
      setTimeout(() => {
        adjustHeight();
        textareaRef.current?.focus();
      }, 20);
    } catch (err) {
      setMicError(err instanceof Error ? err.message : 'Unable to transcribe audio.');
    }
  };

  const handleFinishAndSend = async () => {
    setMicError(null);
    try {
      const transcript = await stopRecordingAndResolveText();
      const combined = [text.trim(), transcript].filter(Boolean).join(' ').trim();
      if (!combined && attachments.length === 0) {
        setMicError('No speech detected. Please speak clearly and try again.');
        return;
      }
      onSend(combined, attachments, true);
      setText('');
      setAttachments([]);
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    } catch (err) {
      setMicError(err instanceof Error ? err.message : 'Unable to transcribe audio.');
    }
  };

  const canSend = (text.trim().length > 0 || attachments.length > 0) && !isStreaming && !isTranscribing;

  return (
    <div
      className={
        centered
          ? 'w-full'
          : 'shrink-0 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-5 border-t border-slate-100 dark:border-slate-800/60 bg-white/95 dark:bg-[#14171D]/95 backdrop-blur-sm'
      }
    >
      <div className="max-w-[760px] mx-auto space-y-2">
        {micError && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            <span>{micError}</span>
            <button
              type="button"
              onClick={() => setMicError(null)}
              aria-label="Dismiss microphone error"
              className="p-0.5 rounded hover:bg-red-100 dark:hover:bg-red-900/40 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div
          className={`rounded-[24px] border bg-[#F4F4F5]/70 dark:bg-[#1E222A] shadow-[0_2px_14px_rgba(15,23,42,0.05)] dark:shadow-[0_4px_24px_rgba(0,0,0,0.3)] transition-all ${
            isRecording
              ? 'border-blue-400/90 dark:border-blue-500/80 ring-4 ring-blue-500/10 dark:ring-blue-400/10'
              : 'border-slate-200 dark:border-slate-700/80 focus-within:border-slate-400 dark:focus-within:border-slate-500'
          }`}
        >
          {attachments.length > 0 && (
            <div className="px-4 pt-3 flex flex-wrap gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="relative inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#14171D] px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
                >
                  {att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded object-cover"
                    />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  )}
                  <span className="truncate max-w-[140px]">{att.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                    }
                    aria-label={`Remove ${att.name}`}
                    className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {isRecording ? (
            <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span className="relative inline-flex items-center justify-center w-8 h-8 shrink-0" aria-hidden="true">
                  <span className="absolute inset-0 rounded-full bg-blue-500/25 dark:bg-blue-400/25 animate-ping" />
                  <span className="relative inline-flex items-center justify-center w-8 h-8 rounded-full bg-blue-600 dark:bg-blue-500 text-white shadow-sm">
                    <Mic className="w-3.5 h-3.5" />
                  </span>
                </span>

                <span
                  className="inline-flex items-center gap-[3px] h-6 shrink-0"
                  aria-label="Live microphone frequency levels"
                >
                  {audioLevels.map((lvl, idx) => (
                    <span
                      key={idx}
                      style={{ transform: `scaleY(${lvl})` }}
                      className="w-[3px] h-6 rounded-full bg-blue-600 dark:bg-blue-400 transition-transform duration-75 origin-center"
                    />
                  ))}
                </span>

                <span className="font-mono tabular-nums text-xs font-medium text-blue-700 dark:text-blue-300 shrink-0">
                  {formatDuration(recordSeconds)}
                </span>
                <span className="text-sm text-slate-700 dark:text-slate-200 truncate">
                  Listening... speak to AxioDeep AI
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={cancelRecording}
                  title="Cancel recording"
                  aria-label="Cancel recording"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#14171D] text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleFinishToInput}
                  title="Transcribe into message box"
                  aria-label="Transcribe into message box"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#14171D] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleFinishAndSend}
                  title="Send voice message"
                  aria-label="Send voice message"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-slate-950 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <>
              <textarea
                ref={textareaRef}
                rows={1}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  adjustHeight();
                }}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                placeholder={isTranscribing ? 'Transcribing voice...' : 'Message or speak with AxioDeep AI...'}
                aria-label="Message AxioDeep AI"
                disabled={isTranscribing}
                className="w-full resize-none bg-transparent px-5 pt-3.5 pb-2 text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none max-h-48 disabled:opacity-60"
              />

              <div className="px-3 pb-2.5 pt-1 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,.pdf,.txt,.md,.csv,.json,.ts,.tsx,.js,.jsx,.py,.html,.css,.sql,.xml,.yaml,.yml"
                    onChange={(e) => handleFileChange(e.target.files)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach images, PDFs, or code files"
                    aria-label="Attach files or images"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-[#14171D] text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={onToggleSearch}
                    aria-pressed={enableSearch}
                    title="Toggle live web search grounding"
                    className={`inline-flex items-center gap-1.5 px-3 py-1 min-h-[30px] rounded-full border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      enableSearch
                        ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200/90 dark:border-slate-700 bg-white dark:bg-[#14171D] text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0" />
                    <span>{enableSearch ? 'Search: On' : 'Search: Off'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleAutoSpeak}
                    aria-pressed={autoSpeak}
                    title="Automatically speak AI responses aloud"
                    className={`inline-flex items-center gap-1.5 px-3 py-1 min-h-[30px] rounded-full border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      autoSpeak
                        ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200/90 dark:border-slate-700 bg-white dark:bg-[#14171D] text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    {autoSpeak ? (
                      <Volume2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{autoSpeak ? 'Speak: On' : 'Speak: Off'}</span>
                  </button>

                  <div
                    role="group"
                    aria-label="Answer length mode"
                    title="Choose answer length: Short, Auto, or Long"
                    className="inline-flex items-center rounded-full border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-[#14171D] p-0.5 shrink-0"
                  >
                    {(
                      [
                        ['short', 'Short'],
                        ['auto', 'Auto'],
                        ['long', 'Long'],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onChangeResponseLength(mode)}
                        aria-pressed={responseLength === mode}
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                          responseLength === mode
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Voice Mode + Microphone + Circular Send / Stop Action */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {onOpenVoiceMode && (
                    <button
                      type="button"
                      onClick={onOpenVoiceMode}
                      disabled={isStreaming || isTranscribing}
                      title="Start live voice conversation (no text)"
                      aria-label="Start live voice conversation"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-blue-200 dark:border-blue-800/80 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                    >
                      <AudioLines className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={startRecording}
                    disabled={isStreaming || isTranscribing}
                    title="Dictate voice message"
                    aria-label="Speak with microphone"
                    className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-[#14171D] text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                  >
                    {isTranscribing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>

                  {isStreaming ? (
                    <button
                      type="button"
                      onClick={onStop}
                      aria-label="Stop generating"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-slate-950 dark:bg-white text-white dark:text-slate-950 hover:opacity-85 transition-opacity shrink-0 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSubmit}
                      disabled={!canSend}
                      aria-label="Send message"
                      className={`inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors shrink-0 ${
                        canSend
                          ? 'bg-slate-950 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 cursor-pointer'
                          : 'bg-slate-300/70 dark:bg-slate-700/60 text-slate-500 dark:text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
