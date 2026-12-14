import React, { useState } from 'react';
import { Download, Wifi, WifiOff, RefreshCw, X } from 'lucide-react';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWA';
import { isSimulatedOffline, setSimulatedOffline } from '../lib/apiClient';

interface PWAInstallButtonProps {
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ className = '' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 sm:gap-2 rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3.5 py-2 text-xs font-medium text-[#0F294D] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${className}`.trim()}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>Pasang<span className="hidden sm:inline"> Aplikasi</span></span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 sm:gap-2 rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3.5 py-2 text-xs font-medium text-[#0F294D] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${className}`.trim()}
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span>Pasang<span className="hidden sm:inline"> di iOS</span></span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900">
                  Pasang Niskala CBT di iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Tutup panduan"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-slate-600 list-decimal list-inside">
                <li>Ketuk ikon <strong>Bagikan (Share)</strong> pada bilah bawah Safari.</li>
                <li>Gulir ke bawah lalu pilih <strong>Tambah ke Layar Utama</strong>.</li>
                <li>Buka Niskala CBT langsung dari layar utama untuk dukungan mode offline penuh.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#0F294D] py-2.5 text-sm font-medium text-white hover:bg-[#173a6b] transition-colors cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

interface NetworkControlProps {
  pendingSyncCount: number;
  isSyncing: boolean;
  onSyncNow?: () => void;
}

export const NetworkControlBar: React.FC<NetworkControlProps> = ({
  pendingSyncCount,
  isSyncing,
  onSyncNow,
}) => {
  const isOnline = useOnlineStatus();
  const simOffline = isSimulatedOffline();

  return (
    <div className="flex flex-wrap items-center gap-3 text-xs">
      <div className="inline-flex items-center gap-1.5 font-medium">
        {isOnline ? (
          <>
            <Wifi className="h-3.5 w-3.5 text-[#15803D]" />
            <span className="text-[#15803D]">Koneksi Online</span>
          </>
        ) : (
          <>
            <WifiOff className="h-3.5 w-3.5 text-[#B45309]" />
            <span className="text-[#B45309]">Mode Offline (Simpan Lokal)</span>
          </>
        )}
      </div>

      {pendingSyncCount > 0 && (
        <div className="inline-flex items-center gap-2 text-[#1D4ED8] font-medium">
          <span>·</span>
          <span className="font-mono tabular-nums">{pendingSyncCount} antrean E2EE</span>
          {isOnline && onSyncNow && (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={isSyncing}
              className="inline-flex items-center gap-1 underline hover:text-[#0F294D] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Menyinkronkan...' : 'Sinkronkan'}
            </button>
          )}
        </div>
      )}

      <span className="text-slate-300" aria-hidden="true">|</span>

      <button
        type="button"
        onClick={() => setSimulatedOffline(!simOffline)}
        className="text-slate-600 hover:text-[#0F294D] underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
      >
        {simOffline ? 'Pulihkan Koneksi' : 'Simulasikan Offline'}
      </button>
    </div>
  );
};
