import React, { Component, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

const RETRY_STORAGE_KEY = 'niskala_chunk_reload_at';

/**
 * Wraps React.lazy with a single automatic reload guard when a stale chunk hash
 * fails to load after a fresh server deployment.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<Record<string, T>>,
  exportName: string
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    try {
      const mod = await factory();
      return { default: mod[exportName] };
    } catch (err) {
      try {
        const lastReload = Number(sessionStorage.getItem(RETRY_STORAGE_KEY) || 0);
        if (Date.now() - lastReload > 15_000) {
          sessionStorage.setItem(RETRY_STORAGE_KEY, String(Date.now()));
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
      } catch {
        // ignore sessionStorage error
      }
      throw err;
    }
  });
}

interface ChunkErrorBoundaryProps {
  children: ReactNode;
}

interface ChunkErrorBoundaryState {
  hasError: boolean;
}

export class ChunkErrorBoundary extends Component<
  ChunkErrorBoundaryProps,
  ChunkErrorBoundaryState
> {
  constructor(props: ChunkErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ChunkErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Handled by fallback UI
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-xs space-y-3 my-8">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h2 className="text-sm font-bold text-[#0F294D]">
            Modul Halaman Perlu Dimuat Ulang
          </h2>
          <p className="text-xs text-slate-600">
            Koneksi terputus atau terdapat pembaruan versi aplikasi terbaru di server.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F294D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173B6E] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Muat Ulang Halaman
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
