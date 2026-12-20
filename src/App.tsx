import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  BarChart3,
  BookOpen,
  Box,
  Code2,
  Film,
  Gamepad2,
  Lightbulb,
  Mail,
  Moon,
  Music,
  PanelLeft,
  SquarePen,
  Sun,
  Trash2,
} from 'lucide-react';
import { AxiomLogo } from './components/AxiomLogo';
import { ChatMessageItem } from './components/ChatMessageItem';
import { Composer } from './components/Composer';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { Sidebar } from './components/Sidebar';
import { VoiceModeOverlay } from './components/VoiceModeOverlay';

const MusicStudioModal = lazy(() =>
  import('./components/MusicStudioModal').then((m) => ({ default: m.MusicStudioModal }))
);
const VideoStudioModal = lazy(() =>
  import('./components/VideoStudioModal').then((m) => ({ default: m.VideoStudioModal }))
);
const ThreeSceneStudio = lazy(() =>
  import('./components/ThreeSceneStudio').then((m) => ({ default: m.ThreeSceneStudio }))
);
const ThreeGameArena = lazy(() =>
  import('./components/ThreeGameArena').then((m) => ({ default: m.ThreeGameArena }))
);
const UsageDashboardModal = lazy(() =>
  import('./components/UsageDashboardModal').then((m) => ({ default: m.UsageDashboardModal }))
);
import type {
  Attachment,
  ChatMessage,
  GeneratedImage,
  GroundingSource,
  Thread,
  ToolExecution,
  UsageMetrics,
} from './types';
import {
  loadPreferences,
  loadTheme,
  loadThreads,
  savePreferences,
  saveTheme,
  saveThreads,
} from './utils/storage';
import { downloadThreadAsMarkdown } from './utils/exportMarkdown';
import { speakTextWithFallback, type SpeechController } from './utils/voice';

interface StarterPrompt {
  title: string;
  subtitle: string;
  prompt: string;
  icon: 'email' | 'explain' | 'ideas' | 'code';
}

const STARTER_PROMPTS: StarterPrompt[] = [
  {
    title: 'Write an email',
    subtitle: 'Draft a clear, polite message',
    icon: 'email',
    prompt:
      'Write a clear, polite, professional email asking my manager for a short meeting tomorrow to discuss project progress.',
  },
  {
    title: 'Explain a topic',
    subtitle: 'Break down any concept simply',
    icon: 'explain',
    prompt:
      'Explain how artificial intelligence works in simple, easy-to-understand language with a real-life example.',
  },
  {
    title: 'Generate ideas',
    subtitle: 'Brainstorm creative projects',
    icon: 'ideas',
    prompt:
      'Give me 5 creative, practical app or content ideas that students can build or use every day.',
  },
  {
    title: 'Help with coding',
    subtitle: 'Write, review, or debug code',
    icon: 'code',
    prompt:
      'Help me write a clean, well-commented JavaScript function that checks whether a string is a palindrome and explain how it works.',
  },
];

function createThreadTitle(firstMessage: string): string {
  const cleaned = firstMessage.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'File Analysis';
  return cleaned.length > 52 ? `${cleaned.slice(0, 52)}...` : cleaned;
}

export default function App() {
  const [threads, setThreads] = useState<Thread[]>(() => loadThreads());
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => {
    const initial = loadThreads();
    return initial[0]?.id ?? null;
  });
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme());
  const [prefs, setPrefs] = useState(() => loadPreferences());
  const [streamingThreadId, setStreamingThreadId] = useState<string | null>(null);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [voiceModeOpen, setVoiceModeOpen] = useState<boolean>(false);
  const [usageDashboardOpen, setUsageDashboardOpen] = useState<boolean>(false);
  const [musicStudioOpen, setMusicStudioOpen] = useState<boolean>(false);
  const [videoStudioOpen, setVideoStudioOpen] = useState<boolean>(false);
  const [threeStudioOpen, setThreeStudioOpen] = useState<boolean>(false);
  const [threeGameOpen, setThreeGameOpen] = useState<boolean>(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const speechControllerRef = useRef<SpeechController | null>(null);
  const scrollAnchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!streamingThreadId) {
      saveThreads(threads);
    }
  }, [threads, streamingThreadId]);

  useEffect(() => {
    savePreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    saveTheme(theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    if (window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  }, []);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? null;

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    scrollAnchorRef.current?.scrollIntoView({ behavior, block: 'end' });
  };

  useEffect(() => {
    if (streamingMessageId) {
      scrollAnchorRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    }
  }, [activeThread?.messages, streamingMessageId]);

  const stopSpeaking = () => {
    speechControllerRef.current?.stop();
    speechControllerRef.current = null;
    setSpeakingMessageId(null);
  };

  const speakMessage = (messageId: string, content: string) => {
    if (speakingMessageId === messageId) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    speechControllerRef.current = speakTextWithFallback(content, {
      onStart: () => setSpeakingMessageId(messageId),
      onEnd: () => {
        setSpeakingMessageId((curr) => (curr === messageId ? null : curr));
        speechControllerRef.current = null;
      },
      onError: () => {
        setSpeakingMessageId((curr) => (curr === messageId ? null : curr));
        speechControllerRef.current = null;
      },
    });
  };

  const handleNewThread = () => {
    stopSpeaking();
    if (streamingThreadId) {
      abortControllerRef.current?.abort();
      setStreamingThreadId(null);
      setStreamingMessageId(null);
    }
    setActiveThreadId(null);
  };

  const handleDeleteThread = (id: string) => {
    setThreads((prev) => prev.filter((t) => t.id !== id));
    if (activeThreadId === id) {
      stopSpeaking();
      setActiveThreadId(null);
    }
  };

  const handleClearAll = () => {
    stopSpeaking();
    if (streamingThreadId) {
      abortControllerRef.current?.abort();
      setStreamingThreadId(null);
      setStreamingMessageId(null);
    }
    setThreads([]);
    setActiveThreadId(null);
  };

  const runCompletion = async (
    targetThreadId: string,
    historyForRequest: Array<{ role: 'user' | 'model'; text: string }>,
    promptText: string,
    attachments: Attachment[],
    enableSearch: boolean,
    shouldSpeakReply = false
  ) => {
    stopSpeaking();
    const assistantMsgId = crypto.randomUUID();
    const assistantPlaceholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      thoughts: '',
      tools: [],
      webSearchQueries: [],
      sources: [],
      reasoningDepth: 'fast',
      enableSearch,
      createdAt: Date.now(),
    };

    setThreads((prev) =>
      prev.map((t) =>
        t.id === targetThreadId
          ? {
              ...t,
              updatedAt: Date.now(),
              messages: [...t.messages, assistantPlaceholder],
            }
          : t
      )
    );

    setStreamingThreadId(targetThreadId);
    setStreamingMessageId(assistantMsgId);
    setTimeout(scrollToBottom, 50);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const updateAssistant = (updater: (msg: ChatMessage) => ChatMessage) => {
      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                updatedAt: Date.now(),
                messages: t.messages.map((m) =>
                  m.id === assistantMsgId ? updater(m) : m
                ),
              }
            : t
        )
      );
    };

    let lastClientError = '';
    const maxClientAttempts = 3;

    try {
      for (let clientAttempt = 0; clientAttempt < maxClientAttempts; clientAttempt++) {
        if (controller.signal.aborted) break;
        if (clientAttempt > 0) {
          await new Promise((resolve) => setTimeout(resolve, 1000 * clientAttempt));
          if (controller.signal.aborted) break;
        }

        lastClientError = '';
        let shouldRetry = false;

        const response = await fetch('/api/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            message: promptText,
            history: historyForRequest,
            enableSearch,
            responseLength: prefs.responseLength,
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
            const errJson = await response.json();
            if (errJson?.error) errorMsg = String(errJson.error);
          } catch {
            // Use status fallback
          }
          const isTransientHttp =
            response.status === 429 || response.status === 503 || response.status === 502;
          if (isTransientHttp && clientAttempt < maxClientAttempts - 1) {
            lastClientError = errorMsg;
            continue;
          }
          updateAssistant((m) => ({ ...m, error: errorMsg }));
          return;
        }

        const reader = response.body?.getReader();
        if (!reader) {
          updateAssistant((m) => ({ ...m, error: 'Streaming response body unavailable.' }));
          return;
        }

        const decoder = new TextDecoder();
        let buffer = '';
        let accumulatedAnswer = '';
        let emittedAnyImage = false;
        let spokeAlready = false;
        let streamErrorMsg = '';
        let streamErrorCode = 0;

        const processLine = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) return;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) return;

          try {
            const event = JSON.parse(jsonStr) as {
              type: string;
              text?: string;
              id?: string;
              name?: string;
              args?: Record<string, unknown>;
              result?: Record<string, unknown>;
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
              updateAssistant((m) => ({
                ...m,
                thoughts: (m.thoughts ?? '') + event.text,
              }));
            } else if (event.type === 'answer' && event.text) {
              accumulatedAnswer += event.text;
              updateAssistant((m) => ({
                ...m,
                content: m.content + event.text,
              }));
            } else if (event.type === 'image' && event.dataUrl) {
              emittedAnyImage = true;
              const newImage: GeneratedImage = {
                id: crypto.randomUUID(),
                dataUrl: event.dataUrl,
                prompt: event.prompt ?? '',
                aspectRatio: event.aspectRatio,
              };
              updateAssistant((m) => ({
                ...m,
                images: [...(m.images ?? []), newImage],
              }));
            } else if (event.type === 'tool_call' && event.name) {
              const newTool: ToolExecution = {
                id: event.id,
                name: event.name,
                args: event.args ?? {},
                status: 'running',
              };
              updateAssistant((m) => ({
                ...m,
                tools: [...(m.tools ?? []), newTool],
              }));
            } else if (event.type === 'tool_result' && event.name) {
              updateAssistant((m) => {
                const existing = [...(m.tools ?? [])];
                const idx = existing.findIndex(
                  (t) =>
                    (event.id && t.id === event.id) ||
                    (t.name === event.name && t.status === 'running')
                );
                if (idx >= 0) {
                  existing[idx] = {
                    ...existing[idx],
                    result: event.result,
                    status: 'completed',
                  };
                }
                return { ...m, tools: existing };
              });
            } else if (event.type === 'grounding') {
              updateAssistant((m) => ({
                ...m,
                webSearchQueries: event.webSearchQueries ?? m.webSearchQueries,
                sources: event.sources ?? m.sources,
              }));
            } else if (event.type === 'done' && event.usage) {
              updateAssistant((m) => ({
                ...m,
                usage: event.usage,
              }));
              if (shouldSpeakReply && !spokeAlready && accumulatedAnswer.trim()) {
                spokeAlready = true;
                speakMessage(assistantMsgId, accumulatedAnswer.trim());
              }
            } else if (event.type === 'followups' && Array.isArray(event.questions)) {
              const cleanedQuestions = event.questions
                .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
                .slice(0, 3);
              if (cleanedQuestions.length > 0) {
                updateAssistant((m) => ({
                  ...m,
                  followUps: cleanedQuestions,
                }));
              }
            } else if (event.type === 'error' && event.message) {
              streamErrorMsg = event.message;
              streamErrorCode = event.code ?? 500;
            }
          } catch {
            // Skip malformed SSE line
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

        const hasOutput = accumulatedAnswer.trim().length > 0 || emittedAnyImage;
        if (!hasOutput && streamErrorMsg) {
          const lowerErr = streamErrorMsg.toLowerCase();
          const isTransientStreamErr =
            streamErrorCode === 429 ||
            streamErrorCode === 503 ||
            streamErrorCode === 502 ||
            lowerErr.includes('429') ||
            lowerErr.includes('quota') ||
            lowerErr.includes('rate limit') ||
            lowerErr.includes('busy') ||
            lowerErr.includes('high demand') ||
            lowerErr.includes('retry');

          if (isTransientStreamErr && clientAttempt < maxClientAttempts - 1) {
            lastClientError = streamErrorMsg;
            shouldRetry = true;
            updateAssistant((m) => ({ ...m, tools: [], thoughts: '', error: undefined }));
          } else {
            updateAssistant((m) => ({
              ...m,
              tools: (m.tools ?? []).map((t) =>
                t.status === 'running' ? { ...t, status: 'completed' as const } : t
              ),
              error: streamErrorMsg,
            }));
            return;
          }
        } else if (!hasOutput) {
          if (clientAttempt < maxClientAttempts - 1) {
            lastClientError = 'Stream closed before an answer was received. Please retry.';
            shouldRetry = true;
            updateAssistant((m) => ({ ...m, tools: [], thoughts: '', error: undefined }));
          } else {
            updateAssistant((m) => ({
              ...m,
              tools: (m.tools ?? []).map((t) =>
                t.status === 'running' ? { ...t, status: 'completed' as const } : t
              ),
              error: lastClientError || 'Stream closed before an answer was received. Please retry.',
            }));
            return;
          }
        }

        if (!shouldRetry) {
          updateAssistant((m) => {
            const finishedTools = (m.tools ?? []).map((t) =>
              t.status === 'running' ? { ...t, status: 'completed' as const } : t
            );
            return finishedTools.length > 0 ? { ...m, tools: finishedTools } : m;
          });

          if (shouldSpeakReply && !spokeAlready && !streamErrorMsg && accumulatedAnswer.trim()) {
            spokeAlready = true;
            speakMessage(assistantMsgId, accumulatedAnswer.trim());
          }
          return;
        }
      }

      if (lastClientError) {
        updateAssistant((m) => ({ ...m, error: lastClientError }));
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setThreads((prev) =>
          prev.map((t) => {
            if (t.id !== targetThreadId) return t;
            const target = t.messages.find((m) => m.id === assistantMsgId);
            if (
              target &&
              !target.content.trim() &&
              !(target.images && target.images.length > 0) &&
              !target.error
            ) {
              return {
                ...t,
                messages: t.messages.filter((m) => m.id !== assistantMsgId),
              };
            }
            return {
              ...t,
              messages: t.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      tools: (m.tools ?? []).map((tool) =>
                        tool.status === 'running'
                          ? { ...tool, status: 'completed' as const }
                          : tool
                      ),
                    }
                  : m
              ),
            };
          })
        );
        return;
      }
      updateAssistant((m) => ({
        ...m,
        tools: (m.tools ?? []).map((t) =>
          t.status === 'running' ? { ...t, status: 'completed' as const } : t
        ),
        error: err instanceof Error ? err.message : 'Network error occurred.',
      }));
    } finally {
      setStreamingThreadId(null);
      setStreamingMessageId(null);
      abortControllerRef.current = null;
    }
  };

  const handleSend = async (promptText: string, attachments: Attachment[], fromVoice = false) => {
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: promptText,
      attachments: attachments.length > 0 ? attachments : undefined,
      createdAt: Date.now(),
    };

    let targetThreadId = activeThreadId;
    let historyForRequest: Array<{ role: 'user' | 'model'; text: string }> = [];

    if (!targetThreadId || !activeThread) {
      targetThreadId = crypto.randomUUID();
      const newThread: Thread = {
        id: targetThreadId,
        title: createThreadTitle(promptText),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [userMsg],
      };
      setThreads((prev) => [newThread, ...prev]);
      setActiveThreadId(targetThreadId);
    } else {
      historyForRequest = activeThread.messages
        .filter((m) => !m.error && m.content.trim().length > 0)
        .map((m): { role: 'user' | 'model'; text: string } => ({
          role: m.role === 'user' ? 'user' : 'model',
          text: m.content,
        }));

      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                updatedAt: Date.now(),
                messages: [...t.messages, userMsg],
              }
            : t
        )
      );
    }

    await runCompletion(
      targetThreadId,
      historyForRequest,
      promptText,
      attachments,
      prefs.enableSearch,
      fromVoice || prefs.autoSpeak
    );
  };

  const handleRegenerate = async (overrideEnableSearch?: boolean) => {
    if (!activeThread || streamingThreadId) return;
    const msgs = [...activeThread.messages];
    if (msgs.length === 0) return;

    if (msgs[msgs.length - 1].role === 'assistant') {
      msgs.pop();
    }
    const lastUser = msgs[msgs.length - 1];
    if (!lastUser || lastUser.role !== 'user') return;

    const historyForRequest = msgs
      .slice(0, -1)
      .filter((m) => !m.error && m.content.trim().length > 0)
      .map((m): { role: 'user' | 'model'; text: string } => ({
        role: m.role === 'user' ? 'user' : 'model',
        text: m.content,
      }));

    const nextSearchSetting =
      typeof overrideEnableSearch === 'boolean'
        ? overrideEnableSearch
        : prefs.enableSearch;

    if (typeof overrideEnableSearch === 'boolean') {
      setPrefs((prev) => ({ ...prev, enableSearch: overrideEnableSearch }));
    }

    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id ? { ...t, messages: msgs, updatedAt: Date.now() } : t
      )
    );

    await runCompletion(
      activeThread.id,
      historyForRequest,
      lastUser.content,
      lastUser.attachments ?? [],
      nextSearchSetting,
      prefs.autoSpeak
    );
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
    stopSpeaking();
  };

  const handleExportThread = () => {
    if (!activeThread || activeThread.messages.length === 0) return;
    downloadThreadAsMarkdown(activeThread);
  };

  const handleClearCurrentChat = () => {
    if (streamingThreadId) {
      abortControllerRef.current?.abort();
    }
    stopSpeaking();
    if (!activeThreadId) return;
    const idToClear = activeThreadId;
    setThreads((prev) => prev.filter((t) => t.id !== idToClear));
    setActiveThreadId(null);
  };

  const isStreaming = streamingThreadId !== null;
  const messages = activeThread?.messages ?? [];

  return (
    <div className="h-dvh w-full flex overflow-hidden bg-white dark:bg-[#14171D] text-slate-900 dark:text-slate-100">
      <Sidebar
        threads={threads}
        activeThreadId={activeThreadId}
        isOpen={sidebarOpen}
        theme={theme}
        onClose={() => setSidebarOpen(false)}
        onSelectThread={(id) => setActiveThreadId(id)}
        onNewThread={handleNewThread}
        onDeleteThread={handleDeleteThread}
        onClearAll={handleClearAll}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full relative">
        {/* Top Bar */}
        <header className="h-14 px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4 shrink-0 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-[#14171D]/95 backdrop-blur-sm">
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((prev) => !prev)}
              aria-label="Toggle sidebar"
              className="p-2 -ml-1 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <AxiomLogo size={24} />
              <h1 className="font-display text-[15px] font-semibold tracking-tight text-slate-950 dark:text-white whitespace-nowrap">
                Axionyx AI
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 overflow-x-auto">
            <button
              type="button"
              onClick={() => setMusicStudioOpen(true)}
              aria-label="Open Music Studio"
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Music className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Music</span>
            </button>
            <button
              type="button"
              onClick={() => setVideoStudioOpen(true)}
              aria-label="Open Video Studio"
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Film className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Video</span>
            </button>
            <button
              type="button"
              onClick={() => setThreeStudioOpen(true)}
              aria-label="Open 3D Lab"
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Box className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">3D Lab</span>
            </button>
            <button
              type="button"
              onClick={() => setThreeGameOpen(true)}
              aria-label="Play 3D Game"
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Game</span>
            </button>
            <button
              type="button"
              onClick={() => setUsageDashboardOpen(true)}
              aria-label="Open thread usage metrics"
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Usage</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (streamingThreadId) abortControllerRef.current?.abort();
                stopSpeaking();
                setVoiceModeOpen(true);
              }}
              aria-label="Open Voice Mode"
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 min-h-[34px] rounded-lg border border-blue-200 dark:border-blue-800/80 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-xs font-medium text-blue-700 dark:text-blue-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <AudioLines className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Voice</span>
            </button>
            <PWAInstallButton variant="compact" />
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearCurrentChat}
                title="Clear current chat"
                aria-label="Clear Chat"
                className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-800 hover:border-red-200 dark:hover:border-red-900/70 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-medium text-slate-700 hover:text-red-600 dark:text-slate-200 dark:hover:text-red-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear Chat</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center justify-center w-[34px] h-[34px] rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-600" />
              )}
            </button>
            <button
              type="button"
              onClick={handleNewThread}
              title="New chat"
              aria-label="New chat"
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SquarePen className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">New chat</span>
            </button>
          </div>
        </header>

        <OfflineIndicator />

        {messages.length === 0 ? (
          /* Sleek Welcome Screen with fixed mobile-friendly bottom Composer */
          <>
            <main className="flex-1 overflow-y-auto px-4 sm:px-6 flex flex-col items-center justify-center">
              <div className="w-full max-w-[760px] py-6 sm:py-8 space-y-6">
                <div className="flex flex-col items-center text-center space-y-3">
                  <AxiomLogo size={52} className="shadow-sm" />
                  <h2 className="font-display text-2xl sm:text-[32px] font-semibold tracking-tight text-slate-950 dark:text-white text-balance">
                    Welcome to Axionyx AI
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md">
                    Ask anything, draft faster, explore ideas, or solve complex problems step by step.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {STARTER_PROMPTS.map((item) => {
                    const Icon =
                      item.icon === 'email'
                        ? Mail
                        : item.icon === 'explain'
                        ? BookOpen
                        : item.icon === 'ideas'
                        ? Lightbulb
                        : Code2;

                    return (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => handleSend(item.prompt, [])}
                        className="group text-left p-4 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#191D24] hover:bg-slate-50 dark:hover:bg-[#1E232C] hover:border-blue-300 dark:hover:border-blue-700/80 transition-all cursor-pointer flex items-start gap-3.5 shadow-[0_1px_4px_rgba(15,23,42,0.03)]"
                      >
                        <span className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-300">
                            {item.title}
                          </span>
                          <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {item.subtitle}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                <p className="text-center text-xs text-slate-500 dark:text-slate-400 pt-1">
                  Axionyx AI · Created by <span className="font-medium text-slate-700 dark:text-slate-300">Go Fast</span> · Founded by <span className="font-medium text-slate-700 dark:text-slate-300">Soumyadeep Mahanti</span>
                </p>
              </div>
            </main>

            <Composer
              enableSearch={prefs.enableSearch}
              autoSpeak={prefs.autoSpeak}
              responseLength={prefs.responseLength}
              isStreaming={isStreaming}
              onToggleSearch={() =>
                setPrefs((prev) => ({ ...prev, enableSearch: !prev.enableSearch }))
              }
              onToggleAutoSpeak={() => {
                stopSpeaking();
                setPrefs((prev) => ({ ...prev, autoSpeak: !prev.autoSpeak }));
              }}
              onChangeResponseLength={(mode) =>
                setPrefs((prev) => ({ ...prev, responseLength: mode }))
              }
              onOpenVoiceMode={() => {
                stopSpeaking();
                setVoiceModeOpen(true);
              }}
              onSend={handleSend}
              onStop={handleStop}
            />
          </>
        ) : (
          /* Active Conversation Thread + Bottom Floating Composer */
          <>
            <main className="flex-1 overflow-y-auto px-4 sm:px-6">
              <div className="max-w-[760px] mx-auto pt-4 pb-8 space-y-7">
                {messages.map((msg, index) => {
                  const isMsgStreaming =
                    isStreaming && msg.id === streamingMessageId;
                  const isLastAssistant =
                    msg.role === 'assistant' && index === messages.length - 1;

                  return (
                    <ChatMessageItem
                      key={msg.id}
                      message={msg}
                      isStreaming={isMsgStreaming}
                      isLastAssistant={isLastAssistant}
                      isSpeaking={speakingMessageId === msg.id}
                      onRegenerate={() => handleRegenerate()}
                      onRetryWithoutSearch={() => handleRegenerate(false)}
                      onExportThread={handleExportThread}
                      onToggleSpeak={() => speakMessage(msg.id, msg.content)}
                      onSelectFollowUp={(question) => void handleSend(question, [])}
                      onOpenUsageDashboard={() => setUsageDashboardOpen(true)}
                    />
                  );
                })}
                <div ref={scrollAnchorRef} className="h-2" />
              </div>
            </main>

            <Composer
              enableSearch={prefs.enableSearch}
              autoSpeak={prefs.autoSpeak}
              responseLength={prefs.responseLength}
              isStreaming={isStreaming}
              onToggleSearch={() =>
                setPrefs((prev) => ({ ...prev, enableSearch: !prev.enableSearch }))
              }
              onToggleAutoSpeak={() => {
                stopSpeaking();
                setPrefs((prev) => ({ ...prev, autoSpeak: !prev.autoSpeak }));
              }}
              onChangeResponseLength={(mode) =>
                setPrefs((prev) => ({ ...prev, responseLength: mode }))
              }
              onOpenVoiceMode={() => {
                stopSpeaking();
                setVoiceModeOpen(true);
              }}
              onSend={handleSend}
              onStop={handleStop}
            />
          </>
        )}
      </div>

      {voiceModeOpen && (
        <VoiceModeOverlay onClose={() => setVoiceModeOpen(false)} />
      )}

      <Suspense fallback={null}>
        {usageDashboardOpen && (
          <UsageDashboardModal
            thread={activeThread}
            theme={theme}
            onClose={() => setUsageDashboardOpen(false)}
          />
        )}

        {musicStudioOpen && (
          <MusicStudioModal onClose={() => setMusicStudioOpen(false)} />
        )}

        {videoStudioOpen && (
          <VideoStudioModal onClose={() => setVideoStudioOpen(false)} />
        )}

        {threeStudioOpen && (
          <ThreeSceneStudio onClose={() => setThreeStudioOpen(false)} />
        )}

        {threeGameOpen && (
          <ThreeGameArena onClose={() => setThreeGameOpen(false)} />
        )}
      </Suspense>
    </div>
  );
}
