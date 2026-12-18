import type { TimelineEvent } from './schemas';

const REDACTED = '[REDACTED]';

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
  'x-csrf-token',
  'x-xsrf-token',
]);

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'api_key',
  'apikey',
  'key',
  'password',
  'passwd',
  'secret',
  'code',
  'auth',
  'session',
]);

const SENSITIVE_JSON_KEY_RE =
  /^(password|passwd|pass|secret|token|access_?token|refresh_?token|id_?token|api_?key|auth(orization)?|cookie|session_?id|credit_?card|card_?number|cvv|cvc|ssn)$/i;

const BEARER_RE = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;

export function scrubText(value: string, maxLen = 4096): string {
  const scrubbed = value
    .replace(BEARER_RE, `Bearer ${REDACTED}`)
    .replace(JWT_RE, REDACTED);
  return scrubbed.length > maxLen ? `${scrubbed.slice(0, maxLen - 3)}...` : scrubbed;
}

export function scrubUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        parsed.searchParams.set(key, REDACTED);
      }
    }
    if (parsed.username) parsed.username = REDACTED;
    if (parsed.password) parsed.password = REDACTED;
    return parsed.toString();
  } catch {
    return scrubText(rawUrl, 2048);
  }
}

export function scrubHeaders(
  headers?: Record<string, string>,
): Record<string, string> | undefined {
  if (!headers) return undefined;
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(headers)) {
    if (SENSITIVE_HEADER_KEYS.has(key.toLowerCase())) {
      result[key] = REDACTED;
    } else {
      result[key] = scrubText(val, 1024);
    }
  }
  return result;
}

function redactJsonValue(input: unknown, depth = 0): unknown {
  if (depth > 8 || input === null || input === undefined) return input;
  if (typeof input === 'string') return scrubText(input, 2048);
  if (typeof input !== 'object') return input;

  if (Array.isArray(input)) {
    return input.slice(0, 50).map((item) => redactJsonValue(item, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_JSON_KEY_RE.test(key)) {
      out[key] = REDACTED;
    } else {
      out[key] = redactJsonValue(val, depth + 1);
    }
  }
  return out;
}

export function scrubBodySnippet(rawBody?: string, maxLen = 4096): string | undefined {
  if (!rawBody) return undefined;
  const trimmed = rawBody.trim();
  if (!trimmed) return undefined;

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const serialized = JSON.stringify(redactJsonValue(parsed));
      return serialized.length > maxLen
        ? `${serialized.slice(0, maxLen - 3)}...`
        : serialized;
    } catch {
      // Fall through to plain text scrubbing for truncated or non-JSON payloads
    }
  }

  return scrubText(trimmed, maxLen);
}

export function scrubTimelineEvent(event: TimelineEvent): TimelineEvent {
  if (event.type === 'network') {
    return {
      ...event,
      url: scrubUrl(event.url),
      reqHeaders: scrubHeaders(event.reqHeaders),
      resHeaders: scrubHeaders(event.resHeaders),
      reqBodySnippet: scrubBodySnippet(event.reqBodySnippet),
      resBodySnippet: scrubBodySnippet(event.resBodySnippet),
      errorMessage: event.errorMessage ? scrubText(event.errorMessage, 1024) : undefined,
    };
  }

  if (event.type === 'console') {
    return {
      ...event,
      message: scrubText(event.message, 4096),
      stack: event.stack ? scrubText(event.stack, 8192) : undefined,
    };
  }

  return {
    ...event,
    text: event.text ? scrubText(event.text, 256) : undefined,
  };
}
