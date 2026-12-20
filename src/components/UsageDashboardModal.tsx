import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Clock, Cpu, Wrench, X } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Thread } from '../types';

interface UsageDashboardModalProps {
  thread: Thread | null;
  theme: 'light' | 'dark';
  onClose: () => void;
}

type ChartView = 'tokens' | 'latency' | 'composition';

interface TurnMetricRow {
  turnLabel: string;
  turnIndex: number;
  promptPreview: string;
  promptTokens: number;
  thoughtTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  durationSec: number;
  toolCount: number;
  toolsUsed: string[];
  searchQueries: number;
  sourceCount: number;
}

interface ToolUsageRow {
  toolKey: string;
  label: string;
  count: number;
}

interface TooltipPayloadEntry {
  name?: string;
  value?: number | string;
  color?: string;
  payload?: TurnMetricRow & { label?: string; count?: number; sharePct?: number };
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
  unit?: string;
}

const TOOL_LABELS: Record<string, string> = {
  searchLiveKnowledge: 'Knowledge Search',
  evaluateMathExpression: 'Math Evaluator',
  getCurrentDateTime: 'Date & Time',
  fetchWebPage: 'Web Fetch',
  getLiveWeather: 'Live Weather',
  getLiveExchangeRates: 'FX Rates',
  generateImage: 'Image Generator',
  webSearch: 'Web Search',
};

function formatToolLabel(name: string): string {
  return TOOL_LABELS[name] || name.replace(/([a-z])([A-Z])/g, '$1 $2');
}

function formatNumber(val: number): string {
  return val.toLocaleString();
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function ChartTooltip({ active, payload, label, unit = '' }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#14171D] px-3.5 py-2.5 shadow-lg text-xs max-w-[260px]">
      <div className="font-medium text-slate-900 dark:text-slate-100 mb-1">
        {label || row?.label || row?.turnLabel}
      </div>
      {row?.promptPreview && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mb-2">
          {row.promptPreview}
        </div>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span
                className="w-2 h-2 rounded-sm shrink-0"
                style={{ backgroundColor: entry.color || '#2563EB' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
              {typeof entry.value === 'number' ? entry.value.toLocaleString() : entry.value}
              {unit}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function UsageDashboardModal({ thread, theme, onClose }: UsageDashboardModalProps) {
  const [chartView, setChartView] = useState<ChartView>('tokens');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const analytics = useMemo(() => {
    const messages = thread?.messages ?? [];
    const turnRows: TurnMetricRow[] = [];
    const toolCounter = new Map<string, number>();

    let totalPromptTokens = 0;
    let totalThoughtTokens = 0;
    let totalOutputTokens = 0;
    let totalDurationMs = 0;
    let totalToolCalls = 0;
    let totalSearchQueries = 0;
    let totalSources = 0;
    let totalImages = 0;

    let assistantCount = 0;
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      if (msg.role !== 'assistant') continue;
      assistantCount++;

      // Find preceding user message for context label
      let promptPreview = 'Assistant response';
      for (let j = i - 1; j >= 0; j--) {
        if (messages[j].role === 'user') {
          const clean = messages[j].content.replace(/\s+/g, ' ').trim();
          if (clean) {
            promptPreview = clean.length > 48 ? `${clean.slice(0, 48)}...` : clean;
          } else if (messages[j].attachments?.length) {
            promptPreview = messages[j].attachments![0].name;
          }
          break;
        }
      }

      const usage = msg.usage;
      const promptTokens = usage?.promptTokens ?? 0;
      const thoughtTokens = usage?.thoughtTokens ?? 0;
      const outputTokens = usage?.outputTokens ?? 0;
      const durationMs = usage?.durationMs ?? 0;

      const toolsUsed = (msg.tools ?? []).map((t) => t.name);
      for (const name of toolsUsed) {
        toolCounter.set(name, (toolCounter.get(name) ?? 0) + 1);
      }

      const searchQueries = msg.webSearchQueries?.length ?? 0;
      if (searchQueries > 0) {
        toolCounter.set('webSearch', (toolCounter.get('webSearch') ?? 0) + searchQueries);
      }

      const sourceCount = msg.sources?.length ?? 0;
      const imageCount = msg.images?.length ?? 0;

      totalPromptTokens += promptTokens;
      totalThoughtTokens += thoughtTokens;
      totalOutputTokens += outputTokens;
      totalDurationMs += durationMs;
      totalToolCalls += toolsUsed.length;
      totalSearchQueries += searchQueries;
      totalSources += sourceCount;
      totalImages += imageCount;

      if (usage || toolsUsed.length > 0 || searchQueries > 0) {
        turnRows.push({
          turnLabel: `Turn ${assistantCount}`,
          turnIndex: assistantCount,
          promptPreview,
          promptTokens,
          thoughtTokens,
          outputTokens,
          totalTokens: promptTokens + thoughtTokens + outputTokens,
          durationMs,
          durationSec: Number((durationMs / 1000).toFixed(2)),
          toolCount: toolsUsed.length + searchQueries,
          toolsUsed,
          searchQueries,
          sourceCount,
        });
      }
    }

    const totalTokens = totalPromptTokens + totalThoughtTokens + totalOutputTokens;
    const avgDurationMs = turnRows.length > 0 ? totalDurationMs / turnRows.length : 0;

    const toolRows: ToolUsageRow[] = Array.from(toolCounter.entries())
      .map(([toolKey, count]) => ({
        toolKey,
        label: formatToolLabel(toolKey),
        count,
      }))
      .sort((a, b) => b.count - a.count);

    const compositionRows = [
      { name: 'Prompt', value: totalPromptTokens, color: '#2563EB' },
      { name: 'Output', value: totalOutputTokens, color: '#0EA5E9' },
      { name: 'Thought', value: totalThoughtTokens, color: '#6366F1' },
    ].filter((d) => d.value > 0);

    return {
      turnRows,
      toolRows,
      compositionRows,
      totalPromptTokens,
      totalThoughtTokens,
      totalOutputTokens,
      totalTokens,
      totalDurationMs,
      avgDurationMs,
      totalToolCalls,
      totalSearchQueries,
      totalSources,
      totalImages,
    };
  }, [thread]);

  const isDark = theme === 'dark';
  const axisTickColor = isDark ? '#94A3B8' : '#64748B';
  const gridStrokeColor = isDark ? '#272D38' : '#E2E8F0';
  const barColors = {
    prompt: '#2563EB',
    output: '#0EA5E9',
    thought: '#6366F1',
    latency: '#2563EB',
    tools: '#0284C7',
  };

  const hasData = analytics.turnRows.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="usage-dashboard-title"
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191D24] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2
              id="usage-dashboard-title"
              className="font-display text-base sm:text-lg font-semibold tracking-tight text-slate-950 dark:text-white truncate"
            >
              Thread Usage Metrics
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="truncate max-w-[320px]">
                {thread ? thread.title : 'No active thread'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {analytics.turnRows.length} {analytics.turnRows.length === 1 ? 'turn' : 'turns'}
              </span>
              {analytics.totalDurationMs > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {formatDuration(analytics.totalDurationMs)} cumulative
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close usage dashboard"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {!hasData ? (
            <div className="px-6 py-16 flex flex-col items-center justify-center text-center">
              <div className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#14171D] flex items-center justify-center mb-3.5">
                <BarChart3 className="w-5 h-5 text-slate-500 dark:text-slate-400" />
              </div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                No usage metrics recorded yet
              </h3>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
                Send a message in this thread to record prompt tokens, output tokens, response latency, and tool executions.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer"
              >
                Back to Thread
              </button>
            </div>
          ) : (
            <>
              {/* 4-Column KPI Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
                <div className="px-6 py-4">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Total Tokens</span>
                    <Cpu className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-950 dark:text-white">
                    {formatNumber(analytics.totalTokens)}
                  </div>
                  <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {formatNumber(analytics.totalPromptTokens)} in / {formatNumber(analytics.totalOutputTokens)} out
                  </div>
                </div>

                <div className="px-6 py-4 border-l border-slate-200 dark:border-slate-800 lg:border-l-0">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Thought Tokens</span>
                    <BarChart3 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  </div>
                  <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-950 dark:text-white">
                    {formatNumber(analytics.totalThoughtTokens)}
                  </div>
                  <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {analytics.totalTokens > 0
                      ? `${((analytics.totalThoughtTokens / analytics.totalTokens) * 100).toFixed(1)}% of thread tokens`
                      : '0.0% of thread tokens'}
                  </div>
                </div>

                <div className="px-6 py-4">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Avg Turn Latency</span>
                    <Clock className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  </div>
                  <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-950 dark:text-white">
                    {formatDuration(analytics.avgDurationMs)}
                  </div>
                  <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {formatDuration(analytics.totalDurationMs)} total active
                  </div>
                </div>

                <div className="px-6 py-4 border-l border-slate-200 dark:border-slate-800 lg:border-l-0">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Tool &amp; Search Activity</span>
                    <Wrench className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-950 dark:text-white">
                    {formatNumber(analytics.totalToolCalls + analytics.totalSearchQueries)}
                  </div>
                  <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {formatNumber(analytics.totalSources)} sources · {formatNumber(analytics.totalImages)} images
                  </div>
                </div>
              </div>

              {/* Primary Chart + Tool Breakdown Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
                {/* Left 2 Columns: Token & Latency Recharts View */}
                <div className="lg:col-span-2 p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {chartView === 'tokens'
                          ? 'Token Distribution by Turn'
                          : chartView === 'latency'
                          ? 'Response Duration by Turn'
                          : 'Thread Token Composition'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {chartView === 'tokens'
                          ? 'Prompt, output, and reasoning tokens per assistant response'
                          : chartView === 'latency'
                          ? 'End-to-end generation time per turn in milliseconds'
                          : 'Share of prompt, output, and thought tokens across this thread'}
                      </p>
                    </div>

                    <div
                      className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#14171D] rounded-lg border border-slate-200/80 dark:border-slate-800"
                      role="tablist"
                      aria-label="Chart view"
                    >
                      {(
                        [
                          { id: 'tokens', label: 'Tokens' },
                          { id: 'latency', label: 'Latency' },
                          { id: 'composition', label: 'Share' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={chartView === tab.id}
                          onClick={() => setChartView(tab.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            chartView === tab.id
                              ? 'bg-white dark:bg-[#22262F] text-slate-950 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="h-[240px] w-full">
                    {chartView === 'tokens' && (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={analytics.turnRows}
                          margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                          <XAxis
                            dataKey="turnLabel"
                            tick={{ fill: axisTickColor, fontSize: 11 }}
                            axisLine={{ stroke: gridStrokeColor }}
                            tickLine={false}
                          />
                          <YAxis
                            tick={{ fill: axisTickColor, fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip content={<ChartTooltip />} cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)' }} />
                          <Legend
                            wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                            iconType="square"
                            iconSize={8}
                          />
                          <Bar
                            dataKey="promptTokens"
                            name="Prompt"
                            stackId="tokens"
                            fill={barColors.prompt}
                            radius={[0, 0, 0, 0]}
                          />
                          <Bar
                            dataKey="outputTokens"
                            name="Output"
                            stackId="tokens"
                            fill={barColors.output}
                            radius={[0, 0, 0, 0]}
                          />
                          <Bar
                            dataKey="thoughtTokens"
                            name="Thought"
                            stackId="tokens"
                            fill={barColors.thought}
                            radius={[4, 4, 0, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    )}

                    {chartView === 'latency' && (
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={analytics.turnRows}
                          margin={{ top: 8, right: 8, left: -8, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="latencyFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={barColors.latency} stopOpacity={0.28} />
                              <stop offset="95%" stopColor={barColors.latency} stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                          <XAxis
                            dataKey="turnLabel"
                            tick={{ fill: axisTickColor, fontSize: 11 }}
                            axisLine={{ stroke: gridStrokeColor }}
                            tickLine={false}
                          />
                          <YAxis
                            tick={{ fill: axisTickColor, fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            unit="ms"
                          />
                          <Tooltip content={<ChartTooltip unit=" ms" />} />
                          <Area
                            type="monotone"
                            dataKey="durationMs"
                            name="Duration"
                            stroke={barColors.latency}
                            strokeWidth={2}
                            fill="url(#latencyFill)"
                            dot={{ r: 3.5, fill: barColors.latency }}
                            activeDot={{ r: 5 }}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    )}

                    {chartView === 'composition' && (
                      <div className="h-full flex flex-col sm:flex-row items-center justify-center gap-6">
                        {analytics.compositionRows.length > 0 ? (
                          <>
                            <div className="w-full sm:w-1/2 h-[220px]">
                              <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                  <Pie
                                    data={analytics.compositionRows}
                                    dataKey="value"
                                    nameKey="name"
                                    innerRadius={54}
                                    outerRadius={82}
                                    paddingAngle={2}
                                    stroke="none"
                                  >
                                    {analytics.compositionRows.map((entry) => (
                                      <Cell key={entry.name} fill={entry.color} />
                                    ))}
                                  </Pie>
                                  <Tooltip content={<ChartTooltip unit=" tokens" />} />
                                </PieChart>
                              </ResponsiveContainer>
                            </div>
                            <div className="w-full sm:w-1/2 space-y-2.5 pr-2">
                              {analytics.compositionRows.map((item) => {
                                const pct =
                                  analytics.totalTokens > 0
                                    ? ((item.value / analytics.totalTokens) * 100).toFixed(1)
                                    : '0.0';
                                return (
                                  <div
                                    key={item.name}
                                    className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
                                  >
                                    <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300 font-medium">
                                      <span
                                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                                        style={{ backgroundColor: item.color }}
                                      />
                                      <span>{item.name} Tokens</span>
                                    </span>
                                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                      {formatNumber(item.value)} ({pct}%)
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        ) : (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Token counts for these turns were zero (instant deterministic replies).
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Column: Tool Usage Breakdown */}
                <div className="p-6 flex flex-col">
                  <div className="mb-4">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Tool Invocations
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Live tools and search queries triggered
                    </p>
                  </div>

                  {analytics.toolRows.length > 0 ? (
                    <div className="h-[240px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={analytics.toolRows}
                          layout="vertical"
                          margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} horizontal={false} />
                          <XAxis
                            type="number"
                            allowDecimals={false}
                            tick={{ fill: axisTickColor, fontSize: 11 }}
                            axisLine={{ stroke: gridStrokeColor }}
                            tickLine={false}
                          />
                          <YAxis
                            type="category"
                            dataKey="label"
                            width={108}
                            tick={{ fill: axisTickColor, fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip content={<ChartTooltip unit=" calls" />} cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)' }} />
                          <Bar
                            dataKey="count"
                            name="Calls"
                            fill={barColors.tools}
                            radius={[0, 4, 4, 0]}
                            barSize={18}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="flex-1 min-h-[180px] flex flex-col items-center justify-center text-center px-3">
                      <Wrench className="w-5 h-5 text-slate-400 dark:text-slate-500 mb-2" />
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        No external tools used
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        Weather, math, FX rates, web search, and image generation calls appear here when triggered.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Per-Turn Telemetry Table */}
              <div className="px-6 py-5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  Turn-by-Turn Breakdown
                </h3>
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#14171D] text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-3.5 font-medium whitespace-nowrap">Turn</th>
                        <th className="py-2.5 px-3.5 font-medium">Prompt</th>
                        <th className="py-2.5 px-3.5 font-medium text-right whitespace-nowrap">Prompt</th>
                        <th className="py-2.5 px-3.5 font-medium text-right whitespace-nowrap">Output</th>
                        <th className="py-2.5 px-3.5 font-medium text-right whitespace-nowrap">Thought</th>
                        <th className="py-2.5 px-3.5 font-medium text-right whitespace-nowrap">Tools</th>
                        <th className="py-2.5 px-3.5 font-medium text-right whitespace-nowrap">Duration</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {analytics.turnRows.map((row) => (
                        <tr
                          key={row.turnIndex}
                          className="h-10 hover:bg-slate-50/80 dark:hover:bg-[#1E232C] transition-colors"
                        >
                          <td className="py-2 px-3.5 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {row.turnLabel}
                          </td>
                          <td className="py-2 px-3.5 text-slate-600 dark:text-slate-300 max-w-[240px] truncate">
                            {row.promptPreview}
                          </td>
                          <td className="py-2 px-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {formatNumber(row.promptTokens)}
                          </td>
                          <td className="py-2 px-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {formatNumber(row.outputTokens)}
                          </td>
                          <td className="py-2 px-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {formatNumber(row.thoughtTokens)}
                          </td>
                          <td className="py-2 px-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {row.toolCount > 0 ? formatNumber(row.toolCount) : '—'}
                          </td>
                          <td className="py-2 px-3.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {formatDuration(row.durationMs)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
