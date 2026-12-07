export interface SafeJsonResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
}

export function looksLikeHtmlResponse(rawText: string): boolean {
  const trimmed = (rawText || '').trimStart();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('<') ||
    /^<!doctype\s+html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed)
  );
}

export function parseJsonResponseSafe<T = Record<string, unknown>>(
  rawText: string,
  status = 200,
  httpOk = status >= 200 && status < 300
): SafeJsonResult<T> {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      status,
      data: null,
      error: httpOk
        ? 'Server returned an empty response.'
        : `Request failed with HTTP ${status}.`,
    };
  }

  if (looksLikeHtmlResponse(trimmed)) {
    return {
      ok: false,
      status,
      data: null,
      error:
        'API endpoint returned an HTML page instead of JSON. Verify the backend server, Cloudflare Pages Functions, or Netlify Functions API route is active.',
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T & { error?: unknown; message?: unknown };
    if (!httpOk) {
      const serverErr =
        typeof parsed?.error === 'string' && parsed.error.trim()
          ? parsed.error
          : typeof parsed?.message === 'string' && parsed.message.trim()
            ? parsed.message
            : `Request failed with HTTP ${status}.`;
      return {
        ok: false,
        status,
        data: parsed,
        error: serverErr,
      };
    }

    return {
      ok: true,
      status,
      data: parsed,
    };
  } catch {
    return {
      ok: false,
      status,
      data: null,
      error: httpOk
        ? 'Server returned malformed JSON.'
        : `Request failed (HTTP ${status}).`,
    };
  }
}

export function toNetlifyFunctionFallbackUrl(input: RequestInfo | URL): string | null {
  if (typeof input !== 'string') return null;
  if (!input.startsWith('/api/')) return null;
  return `/.netlify/functions/api/${input.slice('/api/'.length)}`;
}

export async function safeFetchJson<T = Record<string, unknown>>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<SafeJsonResult<T>> {
  try {
    const headers = new Headers(init?.headers);
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json');
    }
    const resp = await fetch(input, { ...init, headers });
    const rawText = await resp.text();

    if (looksLikeHtmlResponse(rawText)) {
      const fallbackUrl = toNetlifyFunctionFallbackUrl(input);
      if (fallbackUrl) {
        try {
          const fallbackResp = await fetch(fallbackUrl, { ...init, headers });
          const fallbackText = await fallbackResp.text();
          if (!looksLikeHtmlResponse(fallbackText)) {
            return parseJsonResponseSafe<T>(fallbackText, fallbackResp.status, fallbackResp.ok);
          }
        } catch {
          // ignore fallback error and return standard HTML diagnostic below
        }
      }
    }

    return parseJsonResponseSafe<T>(rawText, resp.status, resp.ok);
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: err instanceof Error ? err.message : 'Network request failed.',
    };
  }
}
