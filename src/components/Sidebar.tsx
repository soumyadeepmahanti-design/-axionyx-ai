import { useState } from 'react';
import {
  Moon,
  Search,
  Settings,
  SquarePen,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { Thread } from '../types';
import { AxiomLogo } from './AxiomLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarProps {
  threads: Thread[];
  activeThreadId: string | null;
  isOpen: boolean;
  theme: 'light' | 'dark';
  onClose: () => void;
  onSelectThread: (id: string) => void;
  onNewThread: () => void;
  onDeleteThread: (id: string) => void;
  onClearAll: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

function groupThreadsByDate(threads: Thread[]): Array<{ label: string; items: Thread[] }> {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const sevenDaysAgo = startOfToday - 7 * 24 * 60 * 60 * 1000;

  const today: Thread[] = [];
  const last7: Thread[] = [];
  const older: Thread[] = [];

  for (const t of threads) {
    if (t.updatedAt >= startOfToday) {
      today.push(t);
    } else if (t.updatedAt >= sevenDaysAgo) {
      last7.push(t);
    } else {
      older.push(t);
    }
  }

  const groups: Array<{ label: string; items: Thread[] }> = [];
  if (today.length > 0) groups.push({ label: 'Today', items: today });
  if (last7.length > 0) groups.push({ label: 'Previous 7 days', items: last7 });
  if (older.length > 0) groups.push({ label: 'Older', items: older });
  return groups;
}

function extractContentSnippet(thread: Thread, normalizedQuery: string): string | null {
  if (!normalizedQuery) return null;
  for (const msg of thread.messages) {
    const content = msg.content.replace(/\s+/g, ' ').trim();
    const idx = content.toLowerCase().indexOf(normalizedQuery);
    if (idx >= 0) {
      const start = Math.max(0, idx - 22);
      const end = Math.min(content.length, idx + normalizedQuery.length + 46);
      const prefix = start > 0 ? '...' : '';
      const suffix = end < content.length ? '...' : '';
      return `${prefix}${content.slice(start, end).trim()}${suffix}`;
    }
    const matchingAtt = (msg.attachments ?? []).find((att) =>
      att.name.toLowerCase().includes(normalizedQuery)
    );
    if (matchingAtt) {
      return `Attachment: ${matchingAtt.name}`;
    }
  }
  return null;
}

export function Sidebar({
  threads,
  activeThreadId,
  isOpen,
  theme,
  onClose,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  onClearAll,
  onToggleTheme,
  onOpenSettings,
}: SidebarProps) {
  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredThreads = normalizedQuery
    ? threads.filter(
        (t) =>
          t.title.toLowerCase().includes(normalizedQuery) ||
          t.messages.some(
            (m) =>
              m.content.toLowerCase().includes(normalizedQuery) ||
              (m.attachments ?? []).some((a) => a.name.toLowerCase().includes(normalizedQuery))
          )
      )
    : threads;

  const grouped = groupThreadsByDate(filteredThreads);

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/30 backdrop-blur-[1px] lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[260px] shrink-0 flex flex-col border-r border-slate-200/80 dark:border-slate-800/80 bg-[#F9F9FA] dark:bg-[#0E1015] transition-transform duration-200 ease-out lg:static lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full lg:hidden'
        }`}
        aria-label="Chat history"
      >
        {/* Top Brand + New Chat */}
        <div className="h-14 px-3.5 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={onNewThread}
            className="inline-flex items-center gap-2.5 px-1.5 py-1 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
          >
            <AxiomLogo size={26} />
            <span className="font-display text-[15px] font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap">
              Axionyx AI
            </span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onNewThread}
              title="New chat"
              aria-label="New chat"
              className="p-2 rounded-lg text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
            >
              <SquarePen className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white lg:hidden cursor-pointer"
              aria-label="Close sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="px-3 pb-2 shrink-0 space-y-1.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  setQuery('');
                }
              }}
              placeholder="Search title or snippet..."
              aria-label="Search conversations by title or snippet"
              className="w-full pl-8 pr-8 py-2 text-xs rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#171A21] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 dark:focus:border-slate-600 transition-colors [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          {normalizedQuery && (
            <p className="px-1 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {filteredThreads.length} {filteredThreads.length === 1 ? 'match' : 'matches'}
            </p>
          )}
        </div>

        {/* Grouped Thread List */}
        <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-4">
          {grouped.length === 0 ? (
            <div className="px-3 py-8 text-center">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {threads.length === 0
                  ? 'No conversations yet.'
                  : 'No chats match your search.'}
              </p>
            </div>
          ) : (
            grouped.map((group) => (
              <div key={group.label} className="space-y-0.5">
                <p className="px-2.5 pb-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {group.label}
                </p>
                {group.items.map((thread) => {
                  const isActive = thread.id === activeThreadId;
                  const matchSnippet = extractContentSnippet(thread, normalizedQuery);
                  return (
                    <div
                      key={thread.id}
                      className={`group flex items-center justify-between gap-1.5 rounded-xl px-2.5 py-2 transition-colors ${
                        isActive
                          ? 'bg-slate-200/80 dark:bg-slate-800/90 text-slate-950 dark:text-white'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectThread(thread.id);
                          if (window.innerWidth < 1024) {
                            onClose();
                          }
                        }}
                        className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-none"
                      >
                        <p className="text-[13px] font-normal truncate">
                          {thread.title}
                        </p>
                        {matchSnippet && (
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {matchSnippet}
                          </p>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteThread(thread.id);
                        }}
                        aria-label={`Delete ${thread.title}`}
                        className="p-1 rounded-md opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-300/50 dark:hover:bg-slate-700/60 transition-opacity cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Footer Controls */}
        <div className="p-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1.5 shrink-0">
          <PWAInstallButton variant="sidebar" />
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-full flex items-center gap-2.5 px-3 py-2 min-h-[38px] rounded-xl hover:bg-slate-200/60 dark:hover:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Settings className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            <span>Settings (API Key)</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full flex items-center justify-between px-3 py-2 min-h-[38px] rounded-xl hover:bg-slate-200/60 dark:hover:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-500" />
              ) : (
                <Moon className="w-4 h-4 text-slate-600" />
              )}
              <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
            </span>
          </button>

          {threads.length > 0 && (
            confirmClear ? (
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                  }}
                  className="flex-1 py-2 px-3 min-h-[36px] rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  Confirm clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="flex-1 py-2 px-3 min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="w-full flex items-center gap-2.5 px-3 py-2 min-h-[38px] rounded-xl text-xs text-slate-600 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" />
                <span>Clear all chats</span>
              </button>
            )
          )}

          <p className="px-3 pt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            Created by <span className="font-medium text-slate-700 dark:text-slate-300">Go Fast</span>
            <br />
            Founder: <span className="font-medium text-slate-700 dark:text-slate-300">Soumyadeep Mahanti</span>
          </p>
        </div>
      </aside>
    </>
  );
}
