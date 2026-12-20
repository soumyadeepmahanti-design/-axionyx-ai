import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, X } from 'lucide-react';
import { pickMaleSpeechVoice, stripMarkdownForSpeech } from '../utils/voice';

type VoicePhase = 'listening' | 'thinking' | 'speaking' | 'muted';

interface VoiceTurnItem {
  role: 'user' | 'model';
  text: string;
}

interface VoiceModeOverlayProps {
  onClose: () => void;
}

const BAR_COUNT = 16;

export function VoiceModeOverlay({ onClose }: VoiceModeOverlayProps) {
  const [phase, setPhase] = useState<VoicePhase>('listening');
  const [levels, setLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(0.24));
  const [orbScale, setOrbScale] = useState<number>(1);
  const [permissionDenied, setPermissionDenied] = useState(false);

  const phaseRef = useRef<VoicePhase>('listening');
  const closedRef = useRef(false);
  const historyRef = useRef<VoiceTurnItem[]>([]);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioUrlRef = useRef<string | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const startListeningRef = useRef<() => void>(() => {});

  const updatePhase = (next: VoicePhase) => {
    phaseRef.current = next;
    setPhase(next);
  };
  const isMuted = () => phaseRef.current === 'muted';

  const stopPlayback = useCallback(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.src = '';
      activeAudioRef.current = null;
    }
    if (activeAudioUrlRef.current) {
      URL.revokeObjectURL(activeAudioUrlRef.current);
      activeAudioUrlRef.current = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const stopRecorderOnly = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.onstop = null;
        rec.stop();
      } catch {
        // Ignore
      }
    }
    recorderRef.current = null;
  }, []);

  const cleanupAll = useCallback(() => {
    closedRef.current = true;
    fetchAbortRef.current?.abort();
    fetchAbortRef.current = null;
    stopPlayback();
    stopRecorderOnly();
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, [stopPlayback, stopRecorderOnly]);

  const speakReplyAndResume = useCallback(
    async (replyText: string, audioBase64?: string, mimeType?: string) => {
      if (closedRef.current) return;
      const synthWasActive =
        'speechSynthesis' in window &&
        (window.speechSynthesis.speaking || window.speechSynthesis.pending);
      updatePhase('speaking');
      stopPlayback();

      const resumeNextTurn = () => {
        if (!closedRef.current && phaseRef.current !== 'muted') {
          window.setTimeout(() => {
            if (!closedRef.current && phaseRef.current !== 'muted') {
              startListeningRef.current();
            }
          }, 50);
        }
      };

      if (audioBase64) {
        const played = await new Promise<boolean>((resolve) => {
          try {
            const binary = atob(audioBase64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) {
              bytes[i] = binary.charCodeAt(i);
            }
            const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
            const url = URL.createObjectURL(blob);
            activeAudioUrlRef.current = url;
            const audio = new Audio(url);
            audio.playbackRate = 1.0;
            audio.preservesPitch = true;
            activeAudioRef.current = audio;

            audio.onended = () => {
              stopPlayback();
              resolve(true);
            };
            audio.onerror = () => {
              stopPlayback();
              resolve(false);
            };
            audio.play().catch(() => {
              stopPlayback();
              resolve(false);
            });
          } catch {
            stopPlayback();
            resolve(false);
          }
        });

        if (played) {
          resumeNextTurn();
          return;
        }
      }

      if (closedRef.current || phaseRef.current === 'muted') return;

      const cleanText = stripMarkdownForSpeech(replyText);
      if ('speechSynthesis' in window && cleanText) {
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(safetyTimer);
            resolve();
          };
          const safetyTimer = window.setTimeout(finish, Math.max(3000, cleanText.length * 95));
          try {
            const wasActive =
              synthWasActive || window.speechSynthesis.speaking || window.speechSynthesis.pending;
            if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
              window.speechSynthesis.cancel();
            }
            const isBengali = /[\u0980-\u09FF]/.test(cleanText);
            const utterance = new SpeechSynthesisUtterance(cleanText);
            utterance.lang = isBengali ? 'bn-BD' : 'en-US';
            utterance.rate = 1.0;
            utterance.pitch = 0.88;
            const voices = window.speechSynthesis.getVoices();
            const preferred = pickMaleSpeechVoice(voices, isBengali);
            if (preferred) utterance.voice = preferred;
            utterance.onend = finish;
            utterance.onerror = finish;
            const startSpeak = () => {
              if (!settled && !closedRef.current && phaseRef.current !== 'muted') {
                window.speechSynthesis.speak(utterance);
              } else {
                finish();
              }
            };
            if (wasActive) {
              window.setTimeout(startSpeak, 50);
            } else {
              startSpeak();
            }
          } catch {
            finish();
          }
        });
      }

      resumeNextTurn();
    },
    [stopPlayback]
  );

  const processRecordedBlob = useCallback(
    async (blob: Blob) => {
      if (closedRef.current || phaseRef.current === 'muted') return;
      if (blob.size < 350) {
        startListeningRef.current();
        return;
      }

      updatePhase('thinking');
      const abortController = new AbortController();
      fetchAbortRef.current = abortController;

      try {
        const audioBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const raw = String(reader.result || '');
            const idx = raw.indexOf(',');
            resolve(idx >= 0 ? raw.slice(idx + 1) : raw);
          };
          reader.onerror = () => reject(reader.error ?? new Error('Read failed'));
          reader.readAsDataURL(blob);
        });

        const cleanMime = (blob.type || 'audio/webm').split(';')[0];
        const resp = await fetch('/api/voice/turn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: abortController.signal,
          body: JSON.stringify({
            audioBase64,
            mimeType: cleanMime,
            history: historyRef.current.slice(-6),
          }),
        });

        if (closedRef.current || isMuted()) return;

        if (!resp.ok) {
          startListeningRef.current();
          return;
        }

        const data = (await resp.json()) as {
          empty?: boolean;
          userText?: string;
          replyText?: string;
          audioBase64?: string;
          mimeType?: string;
        };

        if (data.empty || !data.replyText) {
          startListeningRef.current();
          return;
        }

        if (data.userText) {
          historyRef.current.push({ role: 'user', text: data.userText });
        }
        historyRef.current.push({ role: 'model', text: data.replyText });

        await speakReplyAndResume(data.replyText, data.audioBase64, data.mimeType);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!closedRef.current && !isMuted()) {
          startListeningRef.current();
        }
      }
    },
    [speakReplyAndResume]
  );

  const manualFinishRef = useRef(false);

  const finishCurrentListeningTurn = useCallback((manual = false) => {
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    manualFinishRef.current = manual;
    try {
      rec.stop();
    } catch {
      startListeningRef.current();
    }
  }, []);

  const startListening = useCallback(() => {
    if (closedRef.current || !streamRef.current) return;
    stopRecorderOnly();
    stopPlayback();
    updatePhase('listening');
    chunksRef.current = [];
    manualFinishRef.current = false;

    const stream = streamRef.current;
    const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
    const mimeType = preferredTypes.find(
      (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)
    );
    let recorder: MediaRecorder;
    if (mimeType) {
      try {
        recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 24000 });
      } catch {
        recorder = new MediaRecorder(stream, { mimeType });
      }
    } else {
      recorder = new MediaRecorder(stream);
    }

    recorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };

    let speechDetected = false;
    let speechFrames = 0;
    let silenceStart = 0;
    const turnStartedAt = performance.now();
    let turnStopped = false;

    recorder.onstop = () => {
      if (closedRef.current || phaseRef.current === 'muted') return;
      const mime = recorder.mimeType || 'audio/webm';
      const blob = new Blob(chunksRef.current, { type: mime });
      const wasManual = manualFinishRef.current;
      manualFinishRef.current = false;
      if (!speechDetected && !wasManual && blob.size < 2000) {
        startListeningRef.current();
        return;
      }
      void processRecordedBlob(blob);
    };

    recorder.start(80);

    // Snappy 380ms silence VAD watcher with sensitive 0.012 RMS floor
    const monitorTurn = () => {
      if (closedRef.current || phaseRef.current !== 'listening' || turnStopped) return;
      const analyser = analyserRef.current;
      const now = performance.now();

      if (analyser) {
        const timeData = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const centered = (timeData[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / timeData.length);

        if (rms > 0.012) {
          speechFrames++;
          if (speechFrames >= 2) {
            speechDetected = true;
          }
          silenceStart = 0;
        } else if (speechDetected) {
          if (silenceStart === 0) {
            silenceStart = now;
          } else if (now - silenceStart > 580) {
            turnStopped = true;
            finishCurrentListeningTurn(false);
            return;
          }
        }
      }

      if (speechDetected && now - turnStartedAt > 30000) {
        turnStopped = true;
        finishCurrentListeningTurn(false);
        return;
      }

      window.setTimeout(monitorTurn, 40);
    };

    window.setTimeout(monitorTurn, 60);
  }, [finishCurrentListeningTurn, processRecordedBlob, stopPlayback, stopRecorderOnly]);

  startListeningRef.current = startListening;

  // Initialize microphone + visualizer loop once when entering Voice Mode
  useEffect(() => {
    closedRef.current = false;
    let mounted = true;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }

    const init = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPermissionDenied(true);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (!mounted) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const ctx = new AudioContext();
        ctx.resume().catch(() => {});
        audioCtxRef.current = ctx;

        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.75;
        source.connect(analyser);
        analyserRef.current = analyser;

        const freqData = new Uint8Array(analyser.frequencyBinCount);

        const renderLoop = (now: number) => {
          if (!mounted || closedRef.current) return;
          const currentPhase = phaseRef.current;

          if (currentPhase === 'listening' && analyserRef.current) {
            analyserRef.current.getByteFrequencyData(freqData);
            let total = 0;
            const nextBars = Array.from({ length: BAR_COUNT }, (_, i) => {
              const bin = freqData[Math.min(freqData.length - 1, i + 1)] ?? 0;
              total += bin;
              const energy = bin / 170;
              const ambient = 0.18 + 0.06 * Math.sin(now * 0.005 + i * 0.5);
              return Math.max(0.16, Math.min(1, Math.max(ambient, energy)));
            });
            const avg = total / (BAR_COUNT * 255);
            setLevels(nextBars);
            setOrbScale(1 + Math.min(0.22, avg * 0.45));
          } else if (currentPhase === 'speaking') {
            const nextBars = Array.from({ length: BAR_COUNT }, (_, i) => {
              const wave =
                0.48 +
                0.32 * Math.sin(now * 0.011 + i * 0.55) +
                0.15 * Math.cos(now * 0.019 - i * 0.35);
              return Math.max(0.2, Math.min(1, wave));
            });
            setLevels(nextBars);
            setOrbScale(1.06 + 0.07 * Math.sin(now * 0.008));
          } else if (currentPhase === 'thinking') {
            const nextBars = Array.from({ length: BAR_COUNT }, (_, i) =>
              0.24 + 0.14 * (0.5 + 0.5 * Math.sin(now * 0.006 + i * 0.4))
            );
            setLevels(nextBars);
            setOrbScale(0.96 + 0.04 * Math.sin(now * 0.005));
          } else {
            setLevels(Array(BAR_COUNT).fill(0.16));
            setOrbScale(0.95);
          }

          rafRef.current = window.requestAnimationFrame(renderLoop);
        };

        rafRef.current = window.requestAnimationFrame(renderLoop);
        startListeningRef.current();
      } catch {
        setPermissionDenied(true);
      }
    };

    void init();

    return () => {
      mounted = false;
      cleanupAll();
    };
  }, [cleanupAll]);

  const handleOrbTap = () => {
    if (permissionDenied) return;
    if (phase === 'speaking') {
      // Natural human barge-in: tap orb to interrupt and speak immediately
      stopPlayback();
      startListening();
    } else if (phase === 'listening') {
      // Send current utterance right away if user taps orb
      finishCurrentListeningTurn(true);
    } else if (phase === 'muted') {
      startListening();
    }
  };

  const handleToggleMute = () => {
    if (phase === 'muted') {
      startListening();
    } else {
      fetchAbortRef.current?.abort();
      stopPlayback();
      stopRecorderOnly();
      updatePhase('muted');
    }
  };

  const handleEnd = () => {
    cleanupAll();
    onClose();
  };

  const ariaLabelMap: Record<VoicePhase, string> = {
    listening: 'Listening to your voice. Tap to finish speaking.',
    thinking: 'Processing voice response.',
    speaking: 'Axionyx AI is speaking. Tap to interrupt and speak.',
    muted: 'Microphone paused. Tap to resume listening.',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-white dark:bg-[#0C0F15] px-6 py-10 select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Live Voice Conversation"
    >
      <div className="h-8" />

      {/* Pure Visual Living Orb + Frequency Wave (Zero Text) */}
      <div className="flex flex-col items-center justify-center gap-12">
        <button
          type="button"
          onClick={handleOrbTap}
          aria-label={ariaLabelMap[phase]}
          className="relative flex items-center justify-center w-52 h-52 rounded-full focus:outline-none cursor-pointer"
        >
          {phase === 'listening' && (
            <span
              className="absolute inset-0 rounded-full bg-blue-500/20 dark:bg-blue-400/20 animate-ping"
              aria-hidden="true"
            />
          )}
          {phase === 'speaking' && (
            <span
              className="absolute -inset-4 rounded-full bg-indigo-500/15 dark:bg-indigo-400/20 animate-pulse"
              aria-hidden="true"
            />
          )}
          <span
            style={{ transform: `scale(${orbScale})` }}
            className={`relative w-40 h-40 rounded-full transition-transform duration-100 shadow-2xl ${
              permissionDenied
                ? 'bg-slate-300 dark:bg-slate-700'
                : phase === 'speaking'
                ? 'bg-gradient-to-tr from-blue-600 via-indigo-500 to-cyan-400 shadow-indigo-500/30'
                : phase === 'thinking'
                ? 'bg-gradient-to-tr from-slate-700 via-blue-600 to-sky-500 opacity-85 animate-pulse shadow-blue-500/20'
                : phase === 'muted'
                ? 'bg-slate-400 dark:bg-slate-700 opacity-75'
                : 'bg-gradient-to-tr from-blue-600 via-sky-500 to-cyan-400 shadow-blue-500/35'
            }`}
          />
        </button>

        <div
          className="flex items-center justify-center gap-1.5 h-12"
          aria-hidden="true"
        >
          {levels.map((lvl, idx) => (
            <span
              key={idx}
              style={{ transform: `scaleY(${lvl})` }}
              className={`w-1.5 h-12 rounded-full transition-transform duration-75 origin-center ${
                phase === 'speaking'
                  ? 'bg-indigo-500 dark:bg-indigo-400'
                  : phase === 'muted' || permissionDenied
                  ? 'bg-slate-300 dark:bg-slate-700'
                  : 'bg-blue-600 dark:bg-blue-400'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Minimal Icon-Only Controls */}
      <div className="flex items-center justify-center gap-6 pb-4">
        <button
          type="button"
          onClick={handleToggleMute}
          disabled={permissionDenied}
          aria-label={phase === 'muted' ? 'Resume microphone' : 'Pause microphone'}
          title={phase === 'muted' ? 'Resume microphone' : 'Pause microphone'}
          className={`inline-flex items-center justify-center w-14 h-14 rounded-full border transition-colors cursor-pointer disabled:opacity-40 ${
            phase === 'muted'
              ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
              : 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#171B24] text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          {phase === 'muted' ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
        </button>

        <button
          type="button"
          onClick={handleEnd}
          aria-label="End voice conversation"
          title="End voice conversation"
          className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-red-600 hover:bg-red-700 text-white shadow-lg shadow-red-600/20 transition-colors cursor-pointer"
        >
          <X className="w-6 h-6" />
        </button>
      </div>
    </div>
  );
}
