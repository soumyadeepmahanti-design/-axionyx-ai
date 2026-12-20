import type { ResponseLengthMode, Thread } from '../types';

const THREADS_KEY = 'axiom_threads_v1';
const THEME_KEY = 'axiom_theme';
const PREFS_KEY = 'axiom_prefs_v3';

export interface UserPreferences {
  enableSearch: boolean;
  autoSpeak: boolean;
  responseLength: ResponseLengthMode;
}

export function loadThreads(): Thread[] {
  try {
    const raw = localStorage.getItem(THREADS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveThreads(threads: Thread[]): void {
  const serialize = (includeImages: boolean, maxThreads?: number): string =>
    JSON.stringify(
      (typeof maxThreads === 'number' ? threads.slice(0, maxThreads) : threads).map((thread) => ({
        ...thread,
        messages: thread.messages.map((msg) => ({
          ...msg,
          images: includeImages ? msg.images : undefined,
          attachments: msg.attachments?.map((att) => ({
            id: att.id,
            name: att.name,
            mimeType: att.mimeType,
            size: att.size,
            textContent: att.textContent,
          })),
        })),
      }))
    );

  try {
    localStorage.setItem(THREADS_KEY, serialize(true));
  } catch {
    try {
      localStorage.setItem(THREADS_KEY, serialize(false));
    } catch {
      try {
        localStorage.setItem(THREADS_KEY, serialize(false, 100));
      } catch {
        // Ignore storage quota errors gracefully
      }
    }
  }
}

export function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { enableSearch: false, autoSpeak: false, responseLength: 'auto' };
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const rl =
      parsed.responseLength === 'short' || parsed.responseLength === 'long'
        ? parsed.responseLength
        : 'auto';
    return {
      enableSearch: typeof parsed.enableSearch === 'boolean' ? parsed.enableSearch : false,
      autoSpeak: typeof parsed.autoSpeak === 'boolean' ? parsed.autoSpeak : false,
      responseLength: rl,
    };
  } catch {
    return { enableSearch: false, autoSpeak: false, responseLength: 'auto' };
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore
  }
}

export function loadTheme(): 'light' | 'dark' {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function saveTheme(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
}

export const API_KEY_STORAGE_KEY = 'axionyx_gemini_api_key';

export function loadApiKey(): string {
  try {
    return (localStorage.getItem(API_KEY_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function saveApiKey(apiKey: string): void {
  try {
    const cleaned = apiKey.trim();
    if (cleaned) {
      localStorage.setItem(API_KEY_STORAGE_KEY, cleaned);
    } else {
      localStorage.removeItem(API_KEY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearApiKey(): void {
  try {
    localStorage.removeItem(API_KEY_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

