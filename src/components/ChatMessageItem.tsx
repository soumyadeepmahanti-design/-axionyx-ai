import { useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  CornerDownRight,
  Download,
  ExternalLink,
  FileText,
  RefreshCw,
  Square,
  Volume2,
} from 'lucide-react';
import type { ChatMessage } from '../types';
import { AxiomLogo } from './AxiomLogo';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ReasoningInspector } from './ReasoningInspector';

interface ChatMessageItemProps {
  message: ChatMessage;
  isStreaming: boolean;
  isLastAssistant: boolean;
  isSpeaking?: boolean;
  onRegenerate?: () => void;
  onRetryWithoutSearch?: () => void;
  onExportThread?: () => void;
  onToggleSpeak?: () => void;
  onSelectFollowUp?: (question: string) => void;
  onOpenUsageDashboard?: () => void;
}

function getDomain(uri: string): string {
  try {
    return new URL(uri).hostname.replace(/^www\./, '');
  } catch {
    return 'source';
  }
}

export function ChatMessageItem({
  message,
  isStreaming,
  isLastAssistant,
  isSpeaking = false,
  onRegenerate,
  onRetryWithoutSearch,
  onExportThread,
  onToggleSpeak,
  onSelectFollowUp,
  onOpenUsageDashboard,
}: ChatMessageItemProps) {
  const [copied, setCopied] = useState(false);
  const [exported, setExported] = useState(false);

  const handleCopy = async () => {
    const text = message.content;
    if (!text) return;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', 'true');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.select();
        ok = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleExport = () => {
    if (!onExportThread) return;
    onExportThread();
    setExported(true);
    setTimeout(() => setExported(false), 1800);
  };

  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] sm:max-w-[75%] rounded-3xl bg-[#F4F4F5] dark:bg-[#22262F] px-5 py-3 text-[15px] leading-[1.6] text-slate-900 dark:text-slate-100">
          {message.attachments && message.attachments.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-2">
              {message.attachments.map((att) =>
                att.previewUrl ? (
                  <div
                    key={att.id}
                    className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      referrerPolicy="no-referrer"
                      className="max-h-44 max-w-[240px] object-cover"
                    />
                  </div>
                ) : (
                  <div
                    key={att.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300"
                  >
                    <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="truncate max-w-[180px]">{att.name}</span>
                  </div>
                )
              )}
            </div>
          )}
          <div className="whitespace-pre-wrap break-words">{message.content}</div>
        </div>
      </div>
    );
  }

  const isThinkingActive = isStreaming && message.content.length === 0 && !message.error;
  const sources = message.sources ?? [];

  return (
    <article className="flex items-start gap-3.5 sm:gap-4">
      <div className="pt-0.5 shrink-0">
        <AxiomLogo size={28} />
      </div>

      <div className="flex-1 min-w-0 space-y-1.5">
        <ReasoningInspector
          thoughts={message.thoughts}
          tools={message.tools}
          webSearchQueries={message.webSearchQueries}
          isStreaming={isStreaming}
          isThinkingActive={isThinkingActive}
          thoughtTokens={message.usage?.thoughtTokens}
          durationMs={message.usage?.durationMs}
        />

        {message.error ? (
          <div className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-4 py-3.5 text-sm text-red-800 dark:text-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
              <div>
                <p className="font-medium">Unable to complete response</p>
                <p className="mt-0.5 text-xs text-red-700 dark:text-red-300">
                  {message.error}
                </p>
              </div>
            </div>
            {isLastAssistant && (onRegenerate || onRetryWithoutSearch) && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {message.enableSearch && onRetryWithoutSearch && (
                  <button
                    type="button"
                    onClick={onRetryWithoutSearch}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Retry with Live Tools</span>
                  </button>
                )}
                {onRegenerate && (
                  <button
                    type="button"
                    onClick={onRegenerate}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            {message.content ? (
              <MarkdownRenderer content={message.content} />
            ) : isStreaming && !(message.images && message.images.length > 0) ? (
              <div
                className="inline-flex items-center gap-2.5 py-2 text-sm text-slate-500 dark:text-slate-400"
                role="status"
                aria-label="AxioDeep AI is typing"
              >
                <span className="inline-flex items-center gap-1" aria-hidden="true">
                  <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400 animate-bounce [animation-delay:0ms]" />
                  <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400 animate-bounce [animation-delay:150ms]" />
                  <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400 animate-bounce [animation-delay:300ms]" />
                </span>
                <span className="text-[13px] font-medium">AxioDeep AI is thinking...</span>
              </div>
            ) : null}

            {message.images && message.images.length > 0 && (
              <div className="pt-2 grid grid-cols-1 gap-3">
                {message.images.map((img) => (
                  <div
                    key={img.id}
                    className="group relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#191D24]"
                  >
                    <img
                      src={img.dataUrl}
                      alt={img.prompt || 'Generated image'}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[480px] object-contain bg-slate-100 dark:bg-[#111318]"
                    />
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 border-t border-slate-200/80 dark:border-slate-800/80 text-xs">
                      <span className="text-slate-600 dark:text-slate-300 truncate">
                        {img.prompt}
                      </span>
                      <a
                        href={img.dataUrl}
                        download={`axiodeep-${img.id.slice(0, 8)}.png`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 font-medium whitespace-nowrap shrink-0 transition-opacity"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {sources.length > 0 && (
              <div className="pt-3 mt-3 border-t border-slate-200/80 dark:border-slate-800">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  Sources ({sources.length})
                </p>
                <ol className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  {sources.map((src, idx) => (
                    <li key={src.uri} className="min-w-0">
                      <a
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex items-center gap-2 py-1 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors min-w-0"
                      >
                        <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                          {idx + 1}.
                        </span>
                        <span className="truncate font-medium">
                          {src.title !== src.uri ? src.title : getDomain(src.uri)}
                        </span>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                          · {getDomain(src.uri)}
                        </span>
                        <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-100 shrink-0 transition-opacity" />
                      </a>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {!isStreaming && (message.content || (message.images && message.images.length > 0)) && (
              <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 dark:text-slate-500">
                <div className="flex flex-wrap items-center gap-1 -ml-1.5">
                  <button
                    type="button"
                    onClick={handleCopy}
                    title="Copy response"
                    aria-label="Copy response"
                    className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  {onToggleSpeak && (
                    <button
                      type="button"
                      onClick={onToggleSpeak}
                      title={isSpeaking ? 'Stop speaking' : 'Listen to response'}
                      aria-label={isSpeaking ? 'Stop speaking' : 'Listen to response'}
                      className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isSpeaking
                          ? 'text-blue-600 dark:text-blue-400 font-medium'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      {isSpeaking ? (
                        <>
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Speak</span>
                        </>
                      )}
                    </button>
                  )}
                  {isLastAssistant && onRegenerate && (
                    <button
                      type="button"
                      onClick={onRegenerate}
                      title="Regenerate response"
                      aria-label="Regenerate response"
                      className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onExportThread && (
                    <button
                      type="button"
                      onClick={handleExport}
                      title="Export conversation as Markdown"
                      aria-label="Export conversation as Markdown"
                      className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {exported ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>Exported</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5" />
                          <span>Export</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {message.usage && (
                  onOpenUsageDashboard ? (
                    <button
                      type="button"
                      onClick={onOpenUsageDashboard}
                      title="View thread usage metrics"
                      className="font-mono tabular-nums text-[11px] hover:text-slate-700 dark:hover:text-slate-300 transition-colors cursor-pointer"
                    >
                      {(message.usage.durationMs / 1000).toFixed(1)}s
                      {message.usage.outputTokens > 0 &&
                        ` · ${message.usage.outputTokens.toLocaleString()} tokens`}
                    </button>
                  ) : (
                    <span className="font-mono tabular-nums text-[11px]">
                      {(message.usage.durationMs / 1000).toFixed(1)}s
                      {message.usage.outputTokens > 0 &&
                        ` · ${message.usage.outputTokens.toLocaleString()} tokens`}
                    </span>
                  )
                )}
              </div>
            )}

            {!isStreaming &&
              isLastAssistant &&
              message.followUps &&
              message.followUps.length > 0 &&
              onSelectFollowUp && (
                <div className="pt-2 flex flex-wrap gap-2">
                  {message.followUps.slice(0, 3).map((question) => (
                    <button
                      key={question}
                      type="button"
                      onClick={() => onSelectFollowUp(question)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#1A1E26] hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:border-blue-300 dark:hover:border-blue-700/80 text-left text-[12.5px] font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-300 transition-colors cursor-pointer"
                    >
                      <CornerDownRight className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span>{question}</span>
                    </button>
                  ))}
                </div>
              )}
          </>
        )}
      </div>
    </article>
  );
}
