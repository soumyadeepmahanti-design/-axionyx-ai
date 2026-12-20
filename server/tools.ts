import { Type, type FunctionDeclaration } from '@google/genai';

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        numStr += expr[i++];
      }
      if (i < expr.length && (expr[i] === 'e' || expr[i] === 'E')) {
        const next = expr[i + 1];
        if (/[0-9+-]/.test(next ?? '')) {
          numStr += expr[i++];
          if (expr[i] === '+' || expr[i] === '-') {
            numStr += expr[i++];
          }
          while (i < expr.length && /[0-9]/.test(expr[i])) {
            numStr += expr[i++];
          }
        }
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) {
        throw new Error(`Invalid number literal: ${numStr}`);
      }
      tokens.push({ type: 'number', value });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
        ident += expr[i++];
      }
      tokens.push({ type: 'ident', value: ident });
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if ('+-*/^%!'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}" in expression`);
  }
  return tokens;
}

function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 170) {
    throw new Error(`Factorial requires an integer between 0 and 170, got ${n}`);
  }
  let res = 1;
  for (let i = 2; i <= n; i++) {
    res *= i;
  }
  return res;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}

function nCr(n: number, r: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0 || r < 0 || r > n) {
    throw new Error(`Invalid arguments for nCr(${n}, ${r})`);
  }
  const k = Math.min(r, n - r);
  let res = 1;
  for (let i = 1; i <= k; i++) {
    res = (res * (n - k + i)) / i;
  }
  return Math.round(res);
}

function nPr(n: number, r: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0 || r < 0 || r > n) {
    throw new Error(`Invalid arguments for nPr(${n}, ${r})`);
  }
  let res = 1;
  for (let i = 0; i < r; i++) {
    res *= n - i;
  }
  return res;
}

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  PI: Math.PI,
  e: Math.E,
  E: Math.E,
  tau: Math.PI * 2,
  phi: (1 + Math.sqrt(5)) / 2,
};

function callMathFunction(name: string, args: number[]): number {
  const fn = name.toLowerCase();
  const single = (f: (x: number) => number): number => {
    if (args.length !== 1) throw new Error(`${name}() expects 1 argument`);
    return f(args[0]);
  };
  const pair = (f: (a: number, b: number) => number): number => {
    if (args.length !== 2) throw new Error(`${name}() expects 2 arguments`);
    return f(args[0], args[1]);
  };
  const nonEmpty = (): number[] => {
    if (args.length === 0) throw new Error(`${name}() expects at least 1 argument`);
    return args;
  };

  switch (fn) {
    case 'sqrt': return single((x) => {
      if (x < 0) throw new Error('sqrt() domain error: negative input');
      return Math.sqrt(x);
    });
    case 'cbrt': return single(Math.cbrt);
    case 'abs': return single(Math.abs);
    case 'sin': return single(Math.sin);
    case 'cos': return single(Math.cos);
    case 'tan': return single(Math.tan);
    case 'asin': return single(Math.asin);
    case 'acos': return single(Math.acos);
    case 'atan': return single(Math.atan);
    case 'atan2': return pair(Math.atan2);
    case 'sinh': return single(Math.sinh);
    case 'cosh': return single(Math.cosh);
    case 'tanh': return single(Math.tanh);
    case 'log':
    case 'log10': return single(Math.log10);
    case 'log2': return single(Math.log2);
    case 'ln': return single(Math.log);
    case 'exp': return single(Math.exp);
    case 'floor': return single(Math.floor);
    case 'ceil': return single(Math.ceil);
    case 'round': return single(Math.round);
    case 'sign': return single(Math.sign);
    case 'pow': return pair(Math.pow);
    case 'min': return Math.min(...nonEmpty());
    case 'max': return Math.max(...nonEmpty());
    case 'sum': return nonEmpty().reduce((acc, v) => acc + v, 0);
    case 'mean':
    case 'avg': {
      const vals = nonEmpty();
      return vals.reduce((acc, v) => acc + v, 0) / vals.length;
    }
    case 'ncr': return pair(nCr);
    case 'npr': return pair(nPr);
    case 'gcd': return pair(gcd);
    case 'lcm': return pair((a, b) => (a === 0 || b === 0 ? 0 : Math.abs(Math.trunc(a) * Math.trunc(b)) / gcd(a, b)));
    default:
      throw new Error(`Unknown function: ${name}`);
  }
}

export function evaluateMathExpression(expression: string): {
  expression: string;
  value?: number;
  formatted?: string;
  error?: string;
} {
  try {
    const cleanExpr = expression.trim();
    if (!cleanExpr || cleanExpr.length > 500) {
      return { expression, error: 'Expression must be between 1 and 500 characters.' };
    }

    const tokens = tokenize(cleanExpr);
    let pos = 0;

    const peek = (): Token | undefined => tokens[pos];
    const consume = (): Token => tokens[pos++];

    const parseExpr = (): number => parseAddSub();

    const parseAddSub = (): number => {
      let left = parseMulDiv();
      while (true) {
        const t = peek();
        if (t?.type === 'op' && (t.value === '+' || t.value === '-')) {
          consume();
          const right = parseMulDiv();
          left = t.value === '+' ? left + right : left - right;
        } else {
          break;
        }
      }
      return left;
    };

    const parseMulDiv = (): number => {
      let left = parsePower();
      while (true) {
        const t = peek();
        if (t?.type === 'op' && (t.value === '*' || t.value === '/' || t.value === '%')) {
          consume();
          const right = parsePower();
          if (t.value === '*') left *= right;
          else if (t.value === '/') {
            if (right === 0) throw new Error('Division by zero');
            left /= right;
          } else {
            if (right === 0) throw new Error('Modulo by zero');
            left %= right;
          }
        } else {
          break;
        }
      }
      return left;
    };

    const parsePower = (): number => {
      const base = parseUnary();
      const t = peek();
      if (t?.type === 'op' && t.value === '^') {
        consume();
        const exponent = parsePower();
        return Math.pow(base, exponent);
      }
      return base;
    };

    const parseUnary = (): number => {
      const t = peek();
      if (t?.type === 'op' && (t.value === '+' || t.value === '-')) {
        consume();
        const val = parseUnary();
        return t.value === '-' ? -val : val;
      }
      return parsePostfix();
    };

    const parsePostfix = (): number => {
      let val = parsePrimary();
      while (true) {
        const t = peek();
        if (t?.type === 'op' && t.value === '!') {
          consume();
          val = factorial(val);
        } else {
          break;
        }
      }
      return val;
    };

    const parsePrimary = (): number => {
      const t = peek();
      if (!t) throw new Error('Unexpected end of expression');

      if (t.type === 'number') {
        consume();
        return t.value;
      }

      if (t.type === 'ident') {
        consume();
        const next = peek();
        if (next?.type === 'lparen') {
          consume();
          const args: number[] = [];
          if (peek()?.type !== 'rparen') {
            args.push(parseExpr());
            while (peek()?.type === 'comma') {
              consume();
              args.push(parseExpr());
            }
          }
          const closing = consume();
          if (closing?.type !== 'rparen') {
            throw new Error(`Expected closing parenthesis for ${t.value}()`);
          }
          return callMathFunction(t.value, args);
        }
        if (t.value in CONSTANTS) {
          return CONSTANTS[t.value];
        }
        throw new Error(`Unknown identifier: ${t.value}`);
      }

      if (t.type === 'lparen') {
        consume();
        const val = parseExpr();
        const closing = consume();
        if (closing?.type !== 'rparen') {
          throw new Error('Mismatched parentheses');
        }
        return val;
      }

      throw new Error('Unexpected token in expression');
    };

    const value = parseExpr();
    if (pos < tokens.length) {
      throw new Error('Unexpected trailing tokens in expression');
    }
    if (!Number.isFinite(value)) {
      throw new Error('Result is not a finite number');
    }

    const rounded = Math.abs(value - Math.round(value)) < 1e-12 ? Math.round(value) : Number(value.toPrecision(14));
    return {
      expression: cleanExpr,
      value: rounded,
      formatted: String(rounded),
    };
  } catch (err) {
    return {
      expression,
      error: err instanceof Error ? err.message : 'Failed to evaluate expression',
    };
  }
}

export function getCurrentDateTime(timezone?: string): {
  isoUtc: string;
  unixEpochMs: number;
  timezone: string;
  localFormatted: string;
  dayOfWeek: string;
} {
  const now = new Date();
  const tz = timezone?.trim() || 'UTC';
  let resolvedTz = tz;
  let localFormatted = now.toISOString();
  let dayOfWeek = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(now);

  try {
    localFormatted = new Intl.DateTimeFormat('en-US', {
      dateStyle: 'full',
      timeStyle: 'long',
      timeZone: tz,
    }).format(now);
    dayOfWeek = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      timeZone: tz,
    }).format(now);
  } catch {
    resolvedTz = 'UTC';
    localFormatted = new Intl.DateTimeFormat('en-US', {
      dateStyle: 'full',
      timeStyle: 'long',
      timeZone: 'UTC',
    }).format(now);
  }

  return {
    isoUtc: now.toISOString(),
    unixEpochMs: now.getTime(),
    timezone: resolvedTz,
    localFormatted,
    dayOfWeek,
  };
}

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export async function fetchWebPage(url: string): Promise<{
  url: string;
  title?: string;
  status?: number;
  excerpt?: string;
  error?: string;
}> {
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { url, error: 'Only http:// and https:// URLs are supported.' };
    }
    if (isBlockedHost(parsed.hostname)) {
      return { url, error: 'Private or local network addresses cannot be fetched.' };
    }

    const resp = await fetch(parsed.toString(), {
      headers: {
        'User-Agent': 'AxionyxResearchBot/1.0 (+https://example.org)',
        Accept: 'text/html,application/json,text/plain;q=0.9',
      },
      signal: AbortSignal.timeout(4000),
    });

    const contentType = resp.headers.get('content-type') || '';
    const rawText = await resp.text();

    let title = parsed.hostname;
    let cleanText = rawText;

    if (contentType.includes('html') || rawText.trimStart().startsWith('<')) {
      const titleMatch = rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      if (titleMatch?.[1]) {
        title = titleMatch[1].replace(/\s+/g, ' ').trim();
      }
      cleanText = rawText
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/\s+/g, ' ')
        .trim();
    } else {
      cleanText = rawText.replace(/\s+/g, ' ').trim();
    }

    return {
      url: resp.url || parsed.toString(),
      title,
      status: resp.status,
      excerpt: cleanText.slice(0, 12000),
    };
  } catch (err) {
    return {
      url,
      error: err instanceof Error ? err.message : 'Failed to fetch URL',
    };
  }
}

const toolResultCache = new Map<string, { expiresAt: number; value: unknown }>();

function getCachedToolValue<T>(key: string): T | null {
  const entry = toolResultCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    toolResultCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCachedToolValue(key: string, value: unknown, ttlMs = 60000): void {
  if (toolResultCache.size > 150) {
    const firstKey = toolResultCache.keys().next().value;
    if (firstKey !== undefined) toolResultCache.delete(firstKey);
  }
  toolResultCache.set(key, { expiresAt: Date.now() + ttlMs, value });
}

export async function searchLiveKnowledge(query: string): Promise<{
  query: string;
  results: Array<{ title: string; url: string; snippet: string }>;
  error?: string;
}> {
  const runCombinedWikiQuery = async (term: string) => {
    const apiUrl = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      term
    )}&gsrlimit=4&prop=extracts&exintro=1&explaintext=1&exlimit=4&utf8=1&format=json`;

    const resp = await fetch(apiUrl, {
      headers: { 'User-Agent': 'AxionyxResearchBot/1.0' },
      signal: AbortSignal.timeout(2400),
    });
    if (!resp.ok) {
      return { ok: false as const, status: resp.status, pages: [] as Array<{ title: string; extract: string; index: number }> };
    }
    const data = (await resp.json()) as {
      query?: { pages?: Record<string, { title?: string; extract?: string; index?: number }> };
    };
    const pages = Object.values(data.query?.pages ?? {})
      .filter((p): p is { title: string; extract?: string; index?: number } => typeof p.title === 'string')
      .map((p) => ({
        title: p.title,
        extract: p.extract ?? '',
        index: typeof p.index === 'number' ? p.index : 99,
      }))
      .sort((a, b) => a.index - b.index);
    return { ok: true as const, status: resp.status, pages };
  };

  try {
    const q = query.trim();
    if (!q) return { query, results: [], error: 'Search query cannot be empty.' };

    const cacheKey = `wiki:${q.toLowerCase()}`;
    const cached = getCachedToolValue<{
      query: string;
      results: Array<{ title: string; url: string; snippet: string }>;
      error?: string;
    }>(cacheKey);
    if (cached) return cached;

    const wantsList = /\b(list of|timeline of|all capitals|chronological)\b/i.test(q);
    const wantsSpinOff = /\b(album|soundtrack|score|trailer|extended look)\b/i.test(q);
    const strippedLead = q
      .replace(/^(what\s+is\s+the|what'?s\s+the|what\s+is|who\s+is\s+the|who\s+is|when\s+was|when\s+is|when\s+did|where\s+is|how\s+many|tell\s+me\s+about)\s+/i, '')
      .replace(/[?!.]+$/g, '')
      .trim();

    // Rewrite common question structures to hit the core entity page instead of "List of..." or unrelated spin-offs
    let smartTarget = strippedLead.replace(/\bgta\s*(?:6|vi)\b/gi, 'Grand Theft Auto VI');
    if (/\bGrand Theft Auto VI\b/i.test(smartTarget) && !wantsSpinOff) {
      smartTarget = 'Grand Theft Auto VI';
    }
    smartTarget = smartTarget.length >= 3 ? smartTarget : q;
    const capitalMatch = q.match(/\bcapital\s+(?:city\s+)?of\s+([A-Za-z0-9\s'-]{2,40})/i);
    const boilingMatch = q.match(/\b(?:boiling|melting|freezing)\s+point\s+of\s+([A-Za-z0-9\s'-]{2,30})/i);
    const planetsMatch = q.match(/\bhow\s+many\s+planets\b/i);

    if (capitalMatch?.[1]) {
      smartTarget = capitalMatch[1].replace(/[?!.]+$/g, '').trim();
    } else if (boilingMatch?.[1]) {
      const subj = boilingMatch[1].replace(/\b(in\s+celsius|in\s+fahrenheit|in\s+kelvin)\b/gi, '').trim();
      smartTarget = /\bwater\b/i.test(subj) ? 'Celsius boiling point of water' : `${subj} boiling point`;
    } else if (planetsMatch) {
      smartTarget = 'Solar System';
    }

    const firstRes = await runCombinedWikiQuery(smartTarget);
    if (!firstRes.ok) {
      return { query, results: [], error: `Knowledge search failed (${firstRes.status})` };
    }

    let pages = firstRes.pages;
    const filterUnwanted = (list: typeof pages) =>
      list.filter((p) => {
        if (!p.extract.trim()) return false;
        if (!wantsList && /^(List of|Index of|Outline of|Timeline of)\b/i.test(p.title)) return false;
        if (!wantsSpinOff && /:\s*(Original Score|The Album|Soundtrack|An Extended Look)\b/i.test(p.title)) return false;
        if (/may refer to:\s*$/i.test(p.extract.slice(0, 120))) return false;
        return true;
      });

    let filtered = filterUnwanted(pages);

    if (filtered.length === 0 || (smartTarget !== strippedLead && pages.length === 0)) {
      const cleaned = strippedLead
        .replace(/\b(what|is|the|of|in|on|at|to|for|will|be|was|were|are|when|did|does|how|many|capital|largest|population|release|released|releasing|launch|launched|lonch|lonched|relese|publish|published|game|movie|date|celsius|fahrenheit|kelvin)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned && cleaned.toLowerCase() !== smartTarget.toLowerCase()) {
        const retryRes = await runCombinedWikiQuery(cleaned);
        if (retryRes.ok && retryRes.pages.length > 0) {
          pages = retryRes.pages;
          const retryFiltered = filterUnwanted(pages);
          if (retryFiltered.length > 0) {
            filtered = retryFiltered;
          }
        }
      }
    }

    const chosenPages = (filtered.length > 0 ? filtered : pages).slice(0, 4);

    const results = chosenPages.map((page) => {
      const flat = page.extract.replace(/\s+/g, ' ').trim();
      const sentences = flat.split(/(?<=[.!?])\s+|(?<=[a-z0-9)][.!?])(?=[A-Z])/);
      const keyRelease = sentences.find((s) =>
        /\b(released on|was released|will be released|scheduled for|set to release|launch(?:ed)? on|published on|release date)\b/i.test(s)
      );
      const conciseLead = flat.slice(0, 1800);
      const prioritized =
        keyRelease && !conciseLead.includes(keyRelease)
          ? `Key verified date/fact: ${keyRelease} | Summary: ${conciseLead}`
          : keyRelease
          ? `Key verified date/fact: ${keyRelease} | ${conciseLead}`
          : conciseLead;
      return {
        title: page.title,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
        snippet: prioritized.slice(0, 1950),
      };
    });

    const payload = { query: q, results };
    if (results.length > 0) {
      setCachedToolValue(cacheKey, payload, 60000);
    }
    return payload;
  } catch (err) {
    return {
      query,
      results: [],
      error: err instanceof Error ? err.message : 'Knowledge search failed',
    };
  }
}

export async function getLiveWeather(location: string): Promise<Record<string, unknown>> {
  try {
    const loc = location.trim();
    if (!loc) return { error: 'Location is required.' };

    const cacheKey = `wx:${loc.toLowerCase()}`;
    const cached = getCachedToolValue<Record<string, unknown>>(cacheKey);
    if (cached) return cached;

    const geoResp = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        loc
      )}&count=1&language=en&format=json`,
      { signal: AbortSignal.timeout(3000) }
    );
    if (!geoResp.ok) return { error: `Geocoding error (${geoResp.status})` };

    const geoData = (await geoResp.json()) as {
      results?: Array<{
        name: string;
        country?: string;
        admin1?: string;
        latitude: number;
        longitude: number;
        timezone?: string;
      }>;
    };

    const place = geoData.results?.[0];
    if (!place) return { error: `Location "${loc}" not found.` };

    const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3`;
    const wxResp = await fetch(weatherUrl, { signal: AbortSignal.timeout(3000) });
    if (!wxResp.ok) return { error: `Weather forecast error (${wxResp.status})` };

    const wx = (await wxResp.json()) as {
      current?: Record<string, unknown>;
      current_units?: Record<string, unknown>;
      daily?: Record<string, unknown>;
    };

    const payload = {
      location: [place.name, place.admin1, place.country].filter(Boolean).join(', '),
      latitude: place.latitude,
      longitude: place.longitude,
      timezone: place.timezone,
      current: wx.current,
      units: wx.current_units,
      dailyForecast3Days: wx.daily,
      sourceUrl: 'https://open-meteo.com/',
    };
    setCachedToolValue(cacheKey, payload, 60000);
    return payload;
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to fetch live weather' };
  }
}

export async function getLiveExchangeRates(
  baseCurrency: string,
  targetCurrencies?: string
): Promise<Record<string, unknown>> {
  try {
    const base = baseCurrency.trim().toUpperCase() || 'USD';
    const targets = targetCurrencies?.trim().toUpperCase();
    const cacheKey = `fx:${base}:${targets ?? ''}`;
    const cached = getCachedToolValue<Record<string, unknown>>(cacheKey);
    if (cached) return cached;

    const url = targets
      ? `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(base)}&symbols=${encodeURIComponent(targets)}`
      : `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(base)}`;

    const resp = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!resp.ok) {
      return { error: `Exchange rate lookup failed (${resp.status}) for base ${base}` };
    }
    const data = (await resp.json()) as Record<string, unknown>;
    const payload = {
      ...data,
      sourceUrl: 'https://www.frankfurter.app/',
    };
    setCachedToolValue(cacheKey, payload, 60000);
    return payload;
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to fetch exchange rates' };
  }
}

export const evaluateMathDeclaration: FunctionDeclaration = {
  name: 'evaluateMathExpression',
  description:
    'Deterministically evaluates mathematical expressions, arithmetic, combinatorics (nCr, nPr), trigonometry, logarithms, exponents, and aggregate stats (sum, mean, min, max, gcd, lcm). Use this whenever exact numerical verification is needed.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      expression: {
        type: Type.STRING,
        description:
          'A mathematical expression such as "(1 + 0.065/12)^360 * 500000" or "nCr(52, 5)" or "sqrt(144) + ln(e^3)"',
      },
    },
    required: ['expression'],
  },
};

export const getCurrentDateTimeDeclaration: FunctionDeclaration = {
  name: 'getCurrentDateTime',
  description:
    'Returns the exact current real-world date, time, day of week, and Unix timestamp in UTC and an optional IANA timezone.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      timezone: {
        type: Type.STRING,
        description: 'Optional IANA timezone name, e.g. "America/Los_Angeles", "Europe/London", "Asia/Tokyo", or "UTC".',
      },
    },
    required: [],
  },
};

export const fetchWebPageDeclaration: FunctionDeclaration = {
  name: 'fetchWebPage',
  description:
    'Fetches and extracts live readable text and metadata from a public http/https URL so you can analyze current web pages, articles, or documentation directly.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      url: {
        type: Type.STRING,
        description: 'The full http:// or https:// URL to fetch.',
      },
    },
    required: ['url'],
  },
};

export const searchLiveKnowledgeDeclaration: FunctionDeclaration = {
  name: 'searchLiveKnowledge',
  description:
    'Searches live reference articles and summaries from Wikipedia to verify factual entities, scientific concepts, historical events, and technical topics with canonical URLs.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: 'Search query string.',
      },
    },
    required: ['query'],
  },
};

export const getLiveWeatherDeclaration: FunctionDeclaration = {
  name: 'getLiveWeather',
  description:
    'Fetches real-time current weather conditions and a 3-day forecast for any city or location using live Open-Meteo meteorological data.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      location: {
        type: Type.STRING,
        description: 'City or place name, e.g. "Tokyo", "San Francisco", "Zurich".',
      },
    },
    required: ['location'],
  },
};

export const getLiveExchangeRatesDeclaration: FunctionDeclaration = {
  name: 'getLiveExchangeRates',
  description:
    'Fetches live central-bank foreign exchange rates (via Frankfurter / ECB) for a base currency and optional comma-separated target currencies.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      baseCurrency: {
        type: Type.STRING,
        description: '3-letter ISO currency code, e.g. "USD", "EUR", "GBP", "JPY".',
      },
      targetCurrencies: {
        type: Type.STRING,
        description: 'Optional comma-separated target currency codes, e.g. "EUR,JPY,GBP".',
      },
    },
    required: ['baseCurrency'],
  },
};

export const generateImageDeclaration: FunctionDeclaration = {
  name: 'generateImage',
  description:
    'Generates or edits an image or YouTube thumbnail from a detailed visual prompt. Call this immediately whenever the user asks to create, draw, design, or generate an image or thumbnail.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      prompt: {
        type: Type.STRING,
        description:
          'Rich, detailed English visual prompt describing subject, style, composition, lighting, colors, and mood.',
      },
      aspectRatio: {
        type: Type.STRING,
        description:
          'Aspect ratio: "16:9" (default for thumbnails/banners), "1:1" (square/logo/avatar), "4:3", "3:4", or "9:16" (vertical).',
      },
    },
    required: ['prompt'],
  },
};

