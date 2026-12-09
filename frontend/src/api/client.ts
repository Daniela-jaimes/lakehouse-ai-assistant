import type { StreamEvent } from '../types/stream';

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'
).replace(/\/$/, '');

export interface HealthResult {
  ok: boolean;
  status: string;
}

export interface BackendErrorEntry {
  timestamp: string;
  source: string;
  context: string;
  error: string;
}

export async function fetchBackendErrors(): Promise<{
  count: number;
  errors: BackendErrorEntry[];
}> {
  const res = await fetch(`${API_BASE_URL}/errors`, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`No se pudieron cargar los errores (HTTP ${res.status})`);
  }
  return (await res.json()) as { count: number; errors: BackendErrorEntry[] };
}

export async function checkHealth(signal?: AbortSignal): Promise<HealthResult> {
  try {
    const res = await fetch(`${API_BASE_URL}/health`, {
      method: 'GET',
      signal,
    });
    if (!res.ok) {
      return { ok: false, status: `HTTP ${res.status}` };
    }
    const data = (await res.json()) as { status?: string };
    return { ok: data.status === 'ok', status: data.status || 'ok' };
  } catch {
    return { ok: false, status: 'offline' };
  }
}

export async function clearBackendCache(
  question?: string,
): Promise<{ cleared: number; remaining: number }> {
  const url = question
    ? `${API_BASE_URL}/cache?question=${encodeURIComponent(question)}`
    : `${API_BASE_URL}/cache`;
  const res = await fetch(url, { method: 'DELETE' });
  if (!res.ok) {
    throw new Error(`No se pudo limpiar la caché (HTTP ${res.status})`);
  }
  return (await res.json()) as { cleared: number; remaining: number };
}

export function parseNdjsonChunk(
  buffer: string,
  chunkText: string,
): { events: StreamEvent[]; remaining: string } {
  const combined = buffer + chunkText;
  const lines = combined.split('\n');
  const remaining = lines.pop() ?? '';
  const events: StreamEvent[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as StreamEvent;
      if (parsed && typeof parsed.type === 'string') {
        events.push(parsed);
      }
    } catch {
      // Ignore malformed partial line safely
    }
  }

  return { events, remaining };
}

export async function streamAsk(
  question: string,
  options: { bypassCache?: boolean; signal?: AbortSignal },
  onEvent: (event: StreamEvent) => void,
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/ask`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/x-ndjson',
    },
    body: JSON.stringify({
      question,
      bypass_cache: Boolean(options.bypassCache),
    }),
    signal: options.signal,
  });

  if (!response.ok) {
    let detail = `Error del servidor (HTTP ${response.status})`;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body.detail === 'string') {
        detail = body.detail;
      } else if (Array.isArray(body.detail) && body.detail[0]?.msg) {
        detail = String(body.detail[0].msg);
      }
    } catch {
      // keep generic detail
    }
    throw new Error(detail);
  }

  if (!response.body) {
    const text = await response.text();
    const { events } = parseNdjsonChunk('', text + '\n');
    for (const ev of events) onEvent(ev);
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      const { events, remaining } = parseNdjsonChunk(buffer, text);
      buffer = remaining;
      for (const ev of events) {
        onEvent(ev);
      }
    }

    const tail = decoder.decode();
    const { events } = parseNdjsonChunk(buffer, tail + '\n');
    for (const ev of events) {
      onEvent(ev);
    }
  } finally {
    reader.releaseLock();
  }
}
