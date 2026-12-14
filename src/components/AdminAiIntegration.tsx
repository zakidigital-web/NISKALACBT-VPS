import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Cpu,
  KeyRound,
  Play,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import type {
  AiProviderId,
  AiProviderStatus,
  AiRoutingConfig,
  LmsApiKeyRecord,
} from '../types/cbt';

interface AiIntegrationResponse {
  providers: AiProviderStatus[];
  routing: AiRoutingConfig;
  dataApiKeys: LmsApiKeyRecord[];
}

interface ProviderTestResult {
  ok: boolean;
  providerId: AiProviderId;
  model: string;
  latencyMs: number;
  replyPreview: string;
  error?: string;
}

export const AdminAiIntegration: React.FC = () => {
  const [providers, setProviders] = useState<AiProviderStatus[]>([]);
  const [routing, setRouting] = useState<AiRoutingConfig | null>(null);
  const [dataApiKeys, setDataApiKeys] = useState<LmsApiKeyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingRouting, setSavingRouting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Per-provider live test state
  const [testingId, setTestingId] = useState<AiProviderId | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ProviderTestResult>>({});
  const [testModelByProvider, setTestModelByProvider] = useState<Partial<Record<AiProviderId, string>>>({});

  // Manual API Key input state
  const [editingSecretId, setEditingSecretId] = useState<AiProviderId | null>(null);
  const [secretInput, setSecretInput] = useState('');
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [savingSecretId, setSavingSecretId] = useState<AiProviderId | null>(null);

  // Read-only Google Sheets / Apps Script Data API Key state
  const [keyLabel, setKeyLabel] = useState('Sinkronisasi Rekap Google Sheets SMP');
  const [keyPlatform, setKeyPlatform] = useState('Google Sheets / Apps Script');
  const [creatingKey, setCreatingKey] = useState(false);
  const [newlyIssuedKey, setNewlyIssuedKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadConfig = async () => {
    try {
      setErrorMsg(null);
      const data = await apiFetch<AiIntegrationResponse>('/api/ai/integrations');
      setProviders(data.providers);
      setRouting(data.routing);
      setDataApiKeys(data.dataApiKeys);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat konfigurasi integrasi API.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const copyText = (id: string, value: string) => {
    void navigator.clipboard.writeText(value);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSaveSecret = async (providerId: AiProviderId) => {
    if (!secretInput.trim()) {
      setErrorMsg('API Key tidak boleh kosong.');
      return;
    }
    setSavingSecretId(providerId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ providers: AiProviderStatus[]; routing: AiRoutingConfig }>(
        '/api/ai/integrations/secret',
        {
          method: 'POST',
          body: JSON.stringify({
            providerId,
            apiKey: secretInput.trim(),
            ...(providerId === 'custom_openai' ? { customBaseUrl: customUrlInput.trim() } : {}),
          }),
        }
      );
      setProviders(res.providers);
      setRouting(res.routing);
      setEditingSecretId(null);
      setSecretInput('');
      setCustomUrlInput('');
      setStatusMsg(`API Key manual untuk provider ${providerId} berhasil disimpan.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan API Key manual.');
    } finally {
      setSavingSecretId(null);
    }
  };

  const handleDeleteSecret = async (providerId: AiProviderId) => {
    setSavingSecretId(providerId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ providers: AiProviderStatus[]; routing: AiRoutingConfig }>(
        `/api/ai/integrations/secret/${providerId}`,
        { method: 'DELETE' }
      );
      setProviders(res.providers);
      setRouting(res.routing);
      setEditingSecretId(null);
      setStatusMsg(`API Key manual untuk provider ${providerId} dihapus.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus API Key manual.');
    } finally {
      setSavingSecretId(null);
    }
  };

  const handleProviderChange = (
    task: 'proctoring' | 'questionGen' | 'essayGrading',
    nextProviderId: AiProviderId
  ) => {
    if (!routing) return;
    const providerMeta = providers.find((p) => p.id === nextProviderId);
    const defaultModel = providerMeta?.defaultModel || '';
    if (task === 'proctoring') {
      const visionModel =
        providerMeta?.models.find((m) => m.vision)?.id || defaultModel;
      setRouting({
        ...routing,
        proctoringProvider: nextProviderId,
        proctoringModel: visionModel,
      });
    } else if (task === 'questionGen') {
      setRouting({
        ...routing,
        questionGenProvider: nextProviderId,
        questionGenModel: defaultModel,
      });
    } else {
      setRouting({
        ...routing,
        essayGradingProvider: nextProviderId,
        essayGradingModel: defaultModel,
      });
    }
  };

  const handleSaveRouting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!routing) return;
    setSavingRouting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ routing: AiRoutingConfig }>('/api/ai/integrations', {
        method: 'PATCH',
        body: JSON.stringify({
          proctoringProvider: routing.proctoringProvider,
          proctoringModel: routing.proctoringModel,
          questionGenProvider: routing.questionGenProvider,
          questionGenModel: routing.questionGenModel,
          essayGradingProvider: routing.essayGradingProvider,
          essayGradingModel: routing.essayGradingModel,
        }),
      });
      setRouting(res.routing);
      setStatusMsg(
        'Pemetaan provider AI untuk Proctoring, Generator Soal, dan Koreksi Esai berhasil disimpan.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pemetaan AI.');
    } finally {
      setSavingRouting(false);
    }
  };

  const getEffectiveTestModel = (provider: AiProviderStatus): string => {
    const manual = testModelByProvider[provider.id]?.trim();
    if (manual) return manual;
    if (routing?.questionGenProvider === provider.id && routing.questionGenModel) {
      return routing.questionGenModel;
    }
    if (routing?.essayGradingProvider === provider.id && routing.essayGradingModel) {
      return routing.essayGradingModel;
    }
    if (routing?.proctoringProvider === provider.id && routing.proctoringModel) {
      return routing.proctoringModel;
    }
    return provider.defaultModel;
  };

  const handleTestProvider = async (provider: AiProviderStatus) => {
    const chosenModel = getEffectiveTestModel(provider);
    setTestingId(provider.id);
    setErrorMsg(null);
    try {
      const result = await apiFetch<ProviderTestResult>('/api/ai/integrations/test', {
        method: 'POST',
        body: JSON.stringify({
          providerId: provider.id,
          model: chosenModel,
        }),
      });
      setTestResults((prev) => ({ ...prev, [provider.id]: result }));
      setStatusMsg(
        `Uji koneksi ${provider.name} (${chosenModel}) berhasil (${result.latencyMs} ms): "${result.replyPreview}"`
      );
      await loadConfig();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Koneksi API gagal.';
      setTestResults((prev) => ({
        ...prev,
        [provider.id]: {
          ok: false,
          providerId: provider.id,
          model: chosenModel,
          latencyMs: 0,
          replyPreview: '',
          error: msg,
        },
      }));
      setErrorMsg(`${provider.name}: ${msg}`);
    } finally {
      setTestingId(null);
    }
  };

  const handleCreateDataKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyLabel.trim()) return;
    setCreatingKey(true);
    setErrorMsg(null);
    setNewlyIssuedKey(null);
    try {
      const res = await apiFetch<{ plainTextKey: string; apiKey: LmsApiKeyRecord }>(
        '/api/integrations/keys',
        {
          method: 'POST',
          body: JSON.stringify({ label: keyLabel.trim(), platform: keyPlatform }),
        }
      );
      setNewlyIssuedKey(res.plainTextKey);
      setDataApiKeys((prev) => [res.apiKey, ...prev]);
      setStatusMsg(
        `Kunci akses REST API untuk "${res.apiKey.label}" berhasil dibuat. Salin sekarang sebelum ditutup.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat kunci akses API.');
    } finally {
      setCreatingKey(false);
    }
  };

  const handleDeleteDataKey = async (id: string) => {
    try {
      await apiFetch(`/api/integrations/keys/${id}`, { method: 'DELETE' });
      setDataApiKeys((prev) => prev.filter((k) => k.id !== id));
      setStatusMsg('Kunci akses REST API berhasil dicabut.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mencabut kunci API.');
    }
  };

  const visionProviders = providers.filter((p) => p.supportsVision);
  const configuredCount = providers.filter((p) => p.configured).length;
  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://server-cbt-sekolah.sch.id';

  const appsScriptSnippet = `function tarikHasilCbtKeSheets() {
  const apiKey = 'TEMPEL_X_API_KEY_DISINI';
  const url = '${originUrl}/api/v1/google/results';
  const res = UrlFetchApp.fetch(url, {
    headers: { 'X-API-Key': apiKey }
  });
  const data = JSON.parse(res.getContentText()).results;
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  sheet.clearContents();
  sheet.appendRow(['NISN', 'Nama Siswa', 'Kelas', 'Mata Pelajaran', 'Nilai', 'Tuntas KKM']);
  data.forEach(r => sheet.appendRow([r.nisn, r.student_name, r.class_name, r.subject, r.score, r.passed_kkm ? 'Ya' : 'Tidak']));
}`;

  if (loading || !routing) {
    return (
      <div className="space-y-4">
        <div className="h-32 rounded-xl border border-slate-200 bg-white animate-pulse" />
        <div className="h-64 rounded-xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6 min-w-0 max-w-full">
      {/* Header Banner */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-semibold text-[#1D4ED8]">
              Integrasi API Google & Multi-Provider AI · Server-Side Aman
            </p>
            <h1 className="mt-1 text-xl font-bold text-slate-900">
              Pusat Integrasi API Google Gemini, AI Eksternal & Google Sheets
            </h1>
            <p className="mt-1 text-xs text-slate-500 max-w-2xl leading-relaxed">
              Pilih mesin AI terbaik untuk AI Proctoring kamera, AI Generator soal SMP, dan rekomendasi koreksi esai. Seluruh kredensial API dikelola aman di lingkungan server tanpa pernah terekspos ke browser siswa.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-4 py-2.5 text-right">
              <p className="text-[11px] text-slate-500">Provider AI Aktif di Server</p>
              <p className="font-mono text-sm font-bold text-[#0F294D] tabular-nums">
                {configuredCount} / {providers.length} Terkonfigurasi
              </p>
            </div>
          </div>
        </div>
      </section>

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#B91C1C]">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline cursor-pointer shrink-0">
            Tutup
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-[#15803D]">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {statusMsg}
          </span>
          <button type="button" onClick={() => setStatusMsg(null)} className="underline cursor-pointer shrink-0">
            Tutup
          </button>
        </div>
      )}

      {/* SECTION 1: PER-TASK AI PROVIDER ROUTING */}
      <form
        onSubmit={handleSaveRouting}
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-[#1D4ED8] shrink-0" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Pemetaan Provider AI per Tugas CBT
              </h2>
              <p className="text-xs text-slate-500">
                Atur Google Gemini atau provider AI lain secara terpisah untuk pengawasan kamera, pembuatan soal, dan koreksi esai.
              </p>
            </div>
          </div>
          <button
            type="submit"
            disabled={savingRouting}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {savingRouting ? 'Menyimpan...' : 'Simpan Pemetaan AI'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Task 1: AI Proctoring Vision */}
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
            <div>
              <p className="text-xs font-bold text-[#0F294D]">
                1. AI Proctoring Kamera (Multimodal Vision)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Mendeteksi wajah ganda, gawai, buku catatan, atau siswa meninggalkan layar. Hanya menampilkan provider berfitur Vision.
              </p>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Provider AI</label>
              <select
                value={routing.proctoringProvider}
                onChange={(e) =>
                  handleProviderChange('proctoring', e.target.value as AiProviderId)
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
              >
                {visionProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.configured ? '✓ Siap' : '(Belum diatur di server)'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Model Aktif</label>
              <select
                value={routing.proctoringModel}
                onChange={(e) =>
                  setRouting({ ...routing, proctoringModel: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800"
              >
                {(
                  providers.find((p) => p.id === routing.proctoringProvider)?.models.filter(
                    (m) => m.vision !== false
                  ) || []
                ).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Task 2: AI Question Generator */}
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
            <div>
              <p className="text-xs font-bold text-[#0F294D]">
                2. AI Generator Soal SMP (5 Tipe)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Menyusun paket soal Kurikulum Merdeka lengkap dengan kunci jawaban, rumus matematika, dan rubrik penilaian.
              </p>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Provider AI</label>
              <select
                value={routing.questionGenProvider}
                onChange={(e) =>
                  handleProviderChange('questionGen', e.target.value as AiProviderId)
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.configured ? '✓ Siap' : '(Belum diatur di server)'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Model Aktif</label>
              <select
                value={routing.questionGenModel}
                onChange={(e) =>
                  setRouting({ ...routing, questionGenModel: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800"
              >
                {(providers.find((p) => p.id === routing.questionGenProvider)?.models || []).map(
                  (m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  )
                )}
              </select>
            </div>
          </div>

          {/* Task 3: AI Essay Grading Assistant */}
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
            <div>
              <p className="text-xs font-bold text-[#0F294D]">
                3. AI Rekomendasi Koreksi Esai
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Membantu guru mengevaluasi jawaban uraian siswa berdasarkan rubrik penskoran secara objektif dan cepat.
              </p>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Provider AI</label>
              <select
                value={routing.essayGradingProvider}
                onChange={(e) =>
                  handleProviderChange('essayGrading', e.target.value as AiProviderId)
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.configured ? '✓ Siap' : '(Belum diatur di server)'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Model Aktif</label>
              <select
                value={routing.essayGradingModel}
                onChange={(e) =>
                  setRouting({ ...routing, essayGradingModel: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800"
              >
                {(providers.find((p) => p.id === routing.essayGradingProvider)?.models || []).map(
                  (m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  )
                )}
              </select>
            </div>
          </div>
        </div>
      </form>

      {/* SECTION 2: SERVER-MANAGED AI PROVIDERS CATALOG & LIVE CONNECTION TEST */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-5 w-5 text-[#1D4ED8] shrink-0" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Katalog Provider AI & Uji Koneksi Server Live
              </h2>
              <p className="text-xs text-slate-500">
                Kredensial API disimpan terenkripsi sebagai rahasia server (Environment Secrets) agar tidak pernah bocor di sisi klien.
              </p>
            </div>
          </div>
          {routing.lastTestedAt && routing.lastTestSummary && (
            <p className="text-[11px] text-slate-500 font-mono">
              Uji terakhir: {routing.lastTestSummary}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {providers.map((p) => {
            const testRes = testResults[p.id];
            const isTesting = testingId === p.id;
            return (
              <div
                key={p.id}
                className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#1D4ED8]">{p.vendor}</span>
                    <span
                      className={`font-semibold ${
                        p.configured ? 'text-[#15803D]' : 'text-slate-400'
                      }`}
                    >
                      {p.configured ? 'Siap di Server' : 'Belum Diatur'}
                    </span>
                  </div>

                  <h3 className="text-sm font-bold text-slate-900">{p.name}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{p.description}</p>

                  <div className="text-[11px] text-slate-500 space-y-0.5 pt-1">
                    <p>
                      Kapabilitas:{' '}
                      <strong className="text-slate-700">
                        {p.supportsVision ? 'Teks + Vision Kamera' : 'Teks (Soal & Esai)'}
                      </strong>
                    </p>
                    <p>
                      Rahasia Server:{' '}
                      <code className="font-mono text-[#0F294D]">{p.envVarName}</code>
                    </p>
                    {p.configured && p.maskedKey && (
                      <p>
                        Kunci Aktif:{' '}
                        <code className="font-mono text-slate-800">{p.maskedKey}</code>{' '}
                        <span className="text-[10px] font-semibold text-[#15803D]">
                          ({p.secretSource === 'manual' ? 'Manual UI' : 'Env Server'})
                        </span>
                      </p>
                    )}
                  </div>

                  {editingSecretId === p.id && (
                    <div className="rounded-lg border border-blue-200 bg-slate-50 p-3 space-y-2">
                      {p.id === 'custom_openai' && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700">
                            Base URL Endpoint
                          </label>
                          <input
                            type="url"
                            value={customUrlInput}
                            onChange={(e) => setCustomUrlInput(e.target.value)}
                            placeholder="https://ai.sekolah.sch.id/v1"
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                          />
                        </div>
                      )}
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          API Key ({p.vendor})
                        </label>
                        <input
                          type="password"
                          value={secretInput}
                          onChange={(e) => setSecretInput(e.target.value)}
                          placeholder="Tempel API Key di sini..."
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          disabled={savingSecretId === p.id || !secretInput.trim()}
                          onClick={() => void handleSaveSecret(p.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#1D4ED8] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                        >
                          <Save className="h-3 w-3" />
                          {savingSecretId === p.id ? 'Menyimpan...' : 'Simpan Key'}
                        </button>
                        {p.secretSource === 'manual' && (
                          <button
                            type="button"
                            disabled={savingSecretId === p.id}
                            onClick={() => void handleDeleteSecret(p.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            Hapus
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSecretId(null);
                            setSecretInput('');
                            setCustomUrlInput('');
                          }}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  )}

                  {testRes && (
                    <div
                      className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                        testRes.ok
                          ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                          : 'border-red-200 bg-red-50 text-[#B91C1C]'
                      }`}
                    >
                      {testRes.ok ? (
                        <span>
                          OK · <strong className="font-mono">{testRes.latencyMs} ms</strong> ·{' '}
                          {testRes.replyPreview}
                        </span>
                      ) : (
                        <span>{testRes.error}</span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <span className="font-mono text-[11px] text-slate-500 truncate">
                    {p.defaultModel}
                  </span>
                  <div className="space-y-2 pt-1">
                    {p.configured && (
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500">
                          Model untuk Uji Koneksi (bisa diketik manual)
                        </label>
                        <input
                          type="text"
                          list={`test-models-${p.id}`}
                          value={testModelByProvider[p.id] ?? getEffectiveTestModel(p)}
                          onChange={(e) =>
                            setTestModelByProvider((prev) => ({
                              ...prev,
                              [p.id]: e.target.value,
                            }))
                          }
                          placeholder={p.defaultModel}
                          className="mt-0.5 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                        />
                        <datalist id={`test-models-${p.id}`}>
                          {p.models.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                        </datalist>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSecretId(editingSecretId === p.id ? null : p.id);
                          setSecretInput('');
                          setCustomUrlInput(p.customBaseUrl || '');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                      >
                        <KeyRound className="h-3 w-3" />
                        {p.configured ? 'Ubah Key' : 'Atur Key'}
                      </button>
                      <button
                        type="button"
                        disabled={!p.configured || isTesting}
                        onClick={() => void handleTestProvider(p)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                      >
                        <Play className="h-3 w-3" />
                        {isTesting ? 'Menguji...' : 'Uji Koneksi'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 flex items-start gap-3 text-xs text-slate-600">
          <ShieldCheck className="h-4 w-4 text-[#1D4ED8] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong className="text-slate-900">Keamanan Kredensial AI:</strong> Untuk mengaktifkan provider tambahan (OpenAI, Anthropic Claude, Groq, DeepSeek, OpenRouter, atau server AI internal sekolah), tambahkan variabel lingkungan yang tertera pada masing-masing kartu melalui pengaturan Rahasia Server (Environment Secrets) lalu muat ulang layanan.
          </p>
        </div>
      </section>

      {/* SECTION 3: GOOGLE SHEETS / APPS SCRIPT READ-ONLY REST API v1 */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
          <Table2 className="h-5 w-5 text-[#1D4ED8] shrink-0" />
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Integrasi Data Google Sheets / Google Apps Script (REST API v1)
            </h2>
            <p className="text-xs text-slate-500">
              Tarik daftar jadwal ujian dan rekap nilai terverifikasi E2EE secara langsung ke Google Sheets atau Google Looker Studio menggunakan header <code className="font-mono">X-API-Key</code>.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: API Key Manager */}
          <div className="lg:col-span-6 space-y-4">
            <form onSubmit={handleCreateDataKey} className="space-y-3 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
              <p className="text-xs font-bold text-[#0F294D]">Buat Kunci Akses Baca (X-API-Key)</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={keyLabel}
                  onChange={(e) => setKeyLabel(e.target.value)}
                  placeholder="Label integrasi Google..."
                  required
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                />
                <select
                  value={keyPlatform}
                  onChange={(e) => setKeyPlatform(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <option value="Google Sheets / Apps Script">Google Sheets / Apps Script</option>
                  <option value="Google Looker Studio">Google Looker Studio</option>
                  <option value="Pipeline Analitik AI Eksternal">Pipeline Analitik AI Eksternal</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={creatingKey}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173a6b] cursor-pointer disabled:opacity-60"
              >
                <Plus className="h-3.5 w-3.5" />
                {creatingKey ? 'Membuat Kunci...' : 'Terbitkan X-API-Key'}
              </button>
            </form>

            {newlyIssuedKey && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 space-y-2">
                <p className="text-xs font-bold text-[#15803D]">
                  Kunci Akses Baru (Tampil Satu Kali — Simpan Sekarang):
                </p>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2">
                  <code className="font-mono text-xs text-slate-900 break-all">
                    {newlyIssuedKey}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText('new-key', newlyIssuedKey)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-[#0F294D] shrink-0 cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copiedId === 'new-key' ? 'Tersalin' : 'Salin'}
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">
                Daftar Kunci Akses Aktif ({dataApiKeys.length})
              </p>
              {dataApiKeys.length === 0 ? (
                <p className="rounded-lg border border-slate-200 p-4 text-xs text-slate-500">
                  Belum ada kunci akses Google Sheets / REST API yang diterbitkan.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {dataApiKeys.map((k) => (
                    <div key={k.id} className="flex items-center justify-between gap-3 p-3.5 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{k.label}</p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {k.platform} · {k.keyPrefix}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteDataKey(k.id)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-red-200 hover:text-[#B91C1C] cursor-pointer shrink-0"
                        title="Cabut kunci API"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Endpoints & Google Apps Script Snippet */}
          <div className="lg:col-span-6 space-y-3">
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-2 text-xs">
              <p className="font-bold text-[#0F294D] inline-flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-[#1D4ED8]" />
                Endpoint REST API v1 (Header: X-API-Key)
              </p>
              <div className="space-y-1.5 font-mono text-[11px] text-slate-700">
                <div className="rounded-md bg-white border border-slate-200 px-2.5 py-1.5">
                  <strong className="text-[#15803D]">GET</strong> {originUrl}/api/v1/google/exams
                </div>
                <div className="rounded-md bg-white border border-slate-200 px-2.5 py-1.5">
                  <strong className="text-[#15803D]">GET</strong> {originUrl}/api/v1/google/results?examId=...
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#0F294D]">
                  Contoh Skrip Google Apps Script (Google Sheets)
                </p>
                <button
                  type="button"
                  onClick={() => copyText('apps-script', appsScriptSnippet)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#0F294D] hover:bg-slate-50 cursor-pointer"
                >
                  <Copy className="h-3 w-3" />
                  {copiedId === 'apps-script' ? 'Tersalin' : 'Salin Skrip'}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-[#0F172A] p-3 font-mono text-[11px] leading-relaxed text-slate-100">
                {appsScriptSnippet}
              </pre>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
