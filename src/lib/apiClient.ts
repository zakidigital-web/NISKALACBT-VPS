// In-memory Bearer session token (never persisted to localStorage/sessionStorage)
let memoryAuthToken: string | null = null;
let simulatedOffline = false;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export function setSimulatedOffline(offline: boolean): void {
  simulatedOffline = offline;
  window.dispatchEvent(new CustomEvent('cbt-network-override', { detail: { offline } }));
}

export function isSimulatedOffline(): boolean {
  return simulatedOffline;
}

export function isEffectivelyOnline(): boolean {
  if (simulatedOffline) return false;
  return typeof navigator !== 'undefined' ? navigator.onLine : true;
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  if (!isEffectivelyOnline()) {
    throw new Error('Koneksi internet sedang offline. Data disimpan aman secara lokal.');
  }

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Permintaan gagal (HTTP ${response.status})`;
    throw new Error(message);
  }

  return data as T;
}

export type WsEventHandler = (event: string, payload: unknown) => void;

export function connectRealtimeSocket(
  token: string,
  onEvent: WsEventHandler,
  onStatusChange?: (connected: boolean) => void
): () => void {
  let ws: WebSocket | null = null;
  let closedByUser = false;
  let reconnectTimer: number | null = null;

  const connect = () => {
    if (closedByUser || !isEffectivelyOnline()) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      ws?.send(JSON.stringify({ type: 'auth', token }));
      onStatusChange?.(true);
    };

    ws.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(String(evt.data)) as { event?: string; payload?: unknown };
        if (parsed.event) {
          onEvent(parsed.event, parsed.payload);
        }
      } catch {
        // ignore invalid frames
      }
    };

    ws.onclose = () => {
      onStatusChange?.(false);
      if (!closedByUser) {
        reconnectTimer = window.setTimeout(connect, 3000);
      }
    };

    ws.onerror = () => {
      onStatusChange?.(false);
    };
  };

  connect();

  const handleOnline = () => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      connect();
    }
  };
  window.addEventListener('online', handleOnline);

  return () => {
    closedByUser = true;
    window.removeEventListener('online', handleOnline);
    if (reconnectTimer) window.clearTimeout(reconnectTimer);
    ws?.close();
  };
}
