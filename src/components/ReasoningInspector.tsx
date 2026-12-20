import { useState } from 'react';
import {
  BookOpen,
  Calculator,
  ChevronDown,
  ChevronRight,
  Clock,
  CloudSun,
  DollarSign,
  Globe,
  ImageIcon,
  Link2,
  Loader2,
  Sparkles,
} from 'lucide-react';
import type { ToolExecution } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ReasoningInspectorProps {
  thoughts?: string;
  tools?: ToolExecution[];
  webSearchQueries?: string[];
  isStreaming: boolean;
  isThinkingActive: boolean;
  thoughtTokens?: number;
  durationMs?: number;
}

function getToolLabel(name: string): string {
  switch (name) {
    case 'evaluateMathExpression':
      return 'Math verification';
    case 'getCurrentDateTime':
      return 'Real-time clock';
    case 'fetchWebPage':
      return 'Live web page fetch';
    case 'searchLiveKnowledge':
      return 'Live knowledge lookup';
    case 'getLiveWeather':
      return 'Live weather telemetry';
    case 'getLiveExchangeRates':
      return 'Live exchange rates';
    case 'generateImage':
      return 'Image generation';
    default:
      return name;
  }
}

function ToolIcon({ name }: { name: string }) {
  const cls = 'w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0';
  switch (name) {
    case 'evaluateMathExpression':
      return <Calculator className={cls} />;
    case 'getCurrentDateTime':
      return <Clock className={cls} />;
    case 'fetchWebPage':
      return <Link2 className={cls} />;
    case 'searchLiveKnowledge':
      return <BookOpen className={cls} />;
    case 'getLiveWeather':
      return <CloudSun className={cls} />;
    case 'getLiveExchangeRates':
      return <DollarSign className={cls} />;
    case 'generateImage':
      return <ImageIcon className={cls} />;
    default:
      return <Globe className={cls} />;
  }
}

function formatToolSummary(tool: ToolExecution): { input: string; output?: string } {
  const { name, args, result } = tool;
  if (name === 'evaluateMathExpression') {
    return {
      input: String(args.expression ?? ''),
      output: result
        ? result.error
          ? `Error: ${String(result.error)}`
          : `= ${String(result.formatted ?? '')}`
        : undefined,
    };
  }
  if (name === 'getCurrentDateTime') {
    return {
      input: `timezone: ${String(args.timezone ?? 'UTC')}`,
      output: result ? String(result.localFormatted ?? result.isoUtc ?? '') : undefined,
    };
  }
  if (name === 'fetchWebPage') {
    return {
      input: String(args.url ?? ''),
      output: result
        ? result.error
          ? `Error: ${String(result.error)}`
          : `${String(result.title ?? 'Fetched')} (HTTP ${String(result.status ?? 200)})`
        : undefined,
    };
  }
  if (name === 'searchLiveKnowledge') {
    const count = Array.isArray(result?.results) ? result.results.length : 0;
    return {
      input: `"${String(args.query ?? '')}"`,
      output: result
        ? result.error
          ? `Error: ${String(result.error)}`
          : `${count} live reference ${count === 1 ? 'article' : 'articles'} retrieved`
        : undefined,
    };
  }
  if (name === 'getLiveWeather') {
    const current = result?.current as Record<string, unknown> | undefined;
    return {
      input: String(args.location ?? ''),
      output: result
        ? result.error
          ? `Error: ${String(result.error)}`
          : `${String(result.location ?? '')}: ${String(current?.temperature_2m ?? '--')}°C, wind ${String(current?.wind_speed_10m ?? '--')} km/h`
        : undefined,
    };
  }
  if (name === 'getLiveExchangeRates') {
    const rates = result?.rates as Record<string, number> | undefined;
    const ratePreview = rates
      ? Object.entries(rates)
          .slice(0, 4)
          .map(([k, v]) => `${k}: ${v}`)
          .join(', ')
      : '';
    return {
      input: `${String(args.baseCurrency ?? 'USD')}${args.targetCurrencies ? ` -> ${String(args.targetCurrencies)}` : ''}`,
      output: result
        ? result.error
          ? `Error: ${String(result.error)}`
          : `${String(result.date ?? 'Latest')}: ${ratePreview}`
        : undefined,
    };
  }
  if (name === 'generateImage') {
    return {
      input: String(args.prompt ?? ''),
      output: result
        ? result.error
          ? `Error: ${String(result.error)}`
          : `Generated (${String(result.aspectRatio ?? '16:9')})`
        : undefined,
    };
  }
  return { input: JSON.stringify(args) };
}

export function ReasoningInspector({
  thoughts,
  tools = [],
  webSearchQueries = [],
  isStreaming,
  isThinkingActive,
  thoughtTokens,
  durationMs,
}: ReasoningInspectorProps) {
  const [expanded, setExpanded] = useState<boolean>(false);

  const hasContent =
    Boolean(thoughts?.trim()) || tools.length > 0 || webSearchQueries.length > 0;

  if (!hasContent && !isThinkingActive) {
    return null;
  }

  const runningTool = tools.find((t) => t.status === 'running');
  let headerLabel = 'Reasoning trace';
  if (runningTool) {
    headerLabel = `Checking ${getToolLabel(runningTool.name).toLowerCase()}...`;
  } else if (isThinkingActive) {
    headerLabel = 'Thinking...';
  } else if (typeof durationMs === 'number' && durationMs > 0 && !isStreaming) {
    headerLabel = `Thought for ${(durationMs / 1000).toFixed(1)}s`;
  }

  const metaParts: string[] = [];
  if (tools.length > 0) {
    metaParts.push(`${tools.length} live ${tools.length === 1 ? 'check' : 'checks'}`);
  }
  if (webSearchQueries.length > 0) {
    metaParts.push(`${webSearchQueries.length} ${webSearchQueries.length === 1 ? 'query' : 'queries'}`);
  }
  if (typeof thoughtTokens === 'number' && thoughtTokens > 0 && !isStreaming) {
    metaParts.push(`${thoughtTokens.toLocaleString()} tokens`);
  }

  return (
    <div className="mb-2.5">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex items-center gap-2 py-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors cursor-pointer"
        aria-expanded={expanded}
      >
        {isThinkingActive || runningTool ? (
          <Loader2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
        ) : (
          <Sparkles className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
        )}
        <span className="whitespace-nowrap">{headerLabel}</span>
        {metaParts.length > 0 && (
          <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
            · {metaParts.join(' · ')}
          </span>
        )}
        {hasContent && (
          <span className="text-slate-400 dark:text-slate-500 shrink-0">
            {expanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </span>
        )}
      </button>

      {expanded && hasContent && (
        <div className="mt-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#1A1D24] px-4 py-3 space-y-3">
          {webSearchQueries.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
                <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Live queries</span>
              </div>
              <ul className="space-y-1 pl-5 text-xs font-mono text-slate-600 dark:text-slate-300 list-disc">
                {webSearchQueries.map((q) => (
                  <li key={q} className="break-words">
                    {q}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {tools.length > 0 && (
            <div className="space-y-2">
              {tools.map((tool, idx) => {
                const formatted = formatToolSummary(tool);
                return (
                  <div
                    key={tool.id || `${tool.name}-${idx}`}
                    className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#14171D] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300 font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        <ToolIcon name={tool.name} />
                        <span>{getToolLabel(tool.name)}</span>
                      </span>
                      <span
                        className={`font-mono text-[11px] ${
                          tool.result && 'error' in tool.result && tool.result.error
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {tool.status === 'running'
                          ? 'Running...'
                          : tool.result && 'error' in tool.result && tool.result.error
                          ? 'Failed'
                          : 'Verified'}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[12px] text-slate-600 dark:text-slate-400 break-all">
                      {formatted.input}
                      {formatted.output && (
                        <div className="mt-1 text-slate-900 dark:text-slate-100">
                          {formatted.output}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {thoughts && thoughts.trim().length > 0 && (
            <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-h-72 overflow-y-auto pr-1 [&_p]:text-[13px] [&_p]:leading-[1.6] [&_li]:text-[13px] [&_h1]:text-sm [&_h2]:text-sm [&_h3]:text-xs">
              <MarkdownRenderer content={thoughts} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
