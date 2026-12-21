import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { db } from './database.ts';
import { validateExternalWebhookUrl } from './cryptoEngine.ts';
import type {
  AiProctoringVerdict,
  AiProviderId,
  AiProviderStatus,
  AiRoutingConfig,
  Question,
  QuestionType,
} from '../src/types/cbt.ts';

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const CONFIG_KEY = 'ai_integration_config';

interface ProviderDefinition {
  id: AiProviderId;
  name: string;
  vendor: string;
  envVarName: string;
  supportsVision: boolean;
  defaultModel: string;
  models: Array<{ id: string; label: string; vision?: boolean }>;
  description: string;
  baseUrl?: string;
  protocol: 'google_genai' | 'openai_compatible' | 'anthropic';
}

const PROVIDER_CATALOG: ProviderDefinition[] = [
  {
    id: 'google_gemini',
    name: 'Google Gemini API',
    vendor: 'Google AI',
    envVarName: 'GEMINI_API_KEY',
    supportsVision: true,
    defaultModel: 'gemini-4-hydrogen',
    models: [
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Flash (Hydrogen · Rekomendasi)', vision: true },
      { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite (Hemat Kuota)', vision: true },
    ],
    description:
      'Mesin AI utama Google (@google/genai) untuk AI Proctoring Kamera Vision, Generator Bank Soal SMP, dan Rekomendasi Koreksi Esai.',
    protocol: 'google_genai',
  },
  {
    id: 'openai',
    name: 'OpenAI API',
    vendor: 'OpenAI',
    envVarName: 'OPENAI_API_KEY',
    supportsVision: true,
    defaultModel: 'gpt-4o-mini',
    models: [
      { id: 'gpt-4o-mini', label: 'GPT-4o Mini (Cepat & Vision)', vision: true },
      { id: 'gpt-4o', label: 'GPT-4o (Akurasi Tinggi & Vision)', vision: true },
    ],
    description:
      'Integrasi model GPT-4o OpenAI melalui server proxy untuk pembuatan soal, koreksi esai, dan analisis kamera proctoring.',
    baseUrl: 'https://api.openai.com/v1',
    protocol: 'openai_compatible',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude API',
    vendor: 'Anthropic',
    envVarName: 'ANTHROPIC_API_KEY',
    supportsVision: true,
    defaultModel: 'claude-3-5-haiku-latest',
    models: [
      { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku (Cepat & Vision)', vision: true },
      { id: 'claude-3-5-sonnet-latest', label: 'Claude 3.5 Sonnet (Penalaran Mendalam)', vision: true },
    ],
    description:
      'Integrasi Anthropic Claude Messages API untuk penyusunan soal HOTS SMP, penilaian rubrik esai, dan verifikasi visual.',
    baseUrl: 'https://api.anthropic.com/v1',
    protocol: 'anthropic',
  },
  {
    id: 'groq',
    name: 'Groq Cloud API',
    vendor: 'Groq',
    envVarName: 'GROQ_API_KEY',
    supportsVision: false,
    defaultModel: 'llama-3.3-70b-versatile',
    models: [
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile (Super Cepat)' },
      { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant' },
    ],
    description:
      'Inferensi berkecepatan sangat tinggi berbasis LPU untuk generasi bank soal massal dan rekomendasi rubrik esai.',
    baseUrl: 'https://api.groq.com/openai/v1',
    protocol: 'openai_compatible',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek API',
    vendor: 'DeepSeek',
    envVarName: 'DEEPSEEK_API_KEY',
    supportsVision: false,
    defaultModel: 'deepseek-chat',
    models: [{ id: 'deepseek-chat', label: 'DeepSeek Chat V3 (Matematika & Sains)' }],
    description:
      'Model kuat untuk soal Matematika, IPA, persamaan rumus LaTeX, serta analisis jawaban uraian siswa SMP.',
    baseUrl: 'https://api.deepseek.com/v1',
    protocol: 'openai_compatible',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter Multi-AI Gateway',
    vendor: 'OpenRouter',
    envVarName: 'OPENROUTER_API_KEY',
    supportsVision: true,
    defaultModel: 'openai/gpt-4o-mini',
    models: [
      { id: 'openai/gpt-4o-mini', label: 'OpenAI GPT-4o Mini (via OpenRouter)', vision: true },
      { id: 'anthropic/claude-3.5-haiku', label: 'Claude 3.5 Haiku (via OpenRouter)', vision: true },
      { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B (via OpenRouter)' },
    ],
    description:
      'Gateway terpadu untuk mengakses berbagai model AI lintas vendor melalui satu koneksi server.',
    baseUrl: 'https://openrouter.ai/api/v1',
    protocol: 'openai_compatible',
  },
  {
    id: 'apimurah',
    name: 'APIMurah (apimurah.com)',
    vendor: 'apimurah.com',
    envVarName: 'APIMURAH_API_KEY',
    supportsVision: true,
    defaultModel: 'apimurah/gpt-6-luna',
    models: [
      { id: 'apimurah/gpt-6-luna', label: 'APIMurah GPT-6 Luna (Rp 50/M · Vision)', vision: true },
      { id: 'apimurah/deepseek-v4.1-flash-1017', label: 'APIMurah DeepSeek V4.1 Flash (Rp 50/M)', vision: false },
      { id: 'apimurah/glm-5.3-flash', label: 'APIMurah GLM 5.3 Flash (Rp 50/M)', vision: false },
      { id: 'apimurah/glm-5.3-flashx', label: 'APIMurah GLM 5.3 FlashX', vision: false },
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Cepat & Vision)', vision: true },
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Vision)', vision: true },
      { id: 'deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash (Hemat & Cepat)', vision: false },
      { id: 'deepseek-v4-pro-0813', label: 'DeepSeek V4 Pro', vision: false },
      { id: 'qwen4-max', label: 'Qwen 4 Max (Penalaran Tinggi)', vision: false },
      { id: 'qwen3.8-max', label: 'Qwen 3.8 Max', vision: false },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (Vision)', vision: true },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (Vision)', vision: true },
      { id: 'gpt-6-luna', label: 'GPT-6 Luna (Vision)', vision: true },
      { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol (Vision)', vision: true },
      { id: 'kimi-k3.1-pro', label: 'Kimi K3.1 Pro', vision: false },
    ],
    description:
      'Gateway AI multi-model Indonesia (https://apimurah.com/v1) yang kompatibel dengan OpenAI Chat Completions.',
    baseUrl: 'https://apimurah.com/v1',
    protocol: 'openai_compatible',
  },
  {
    id: 'custom_openai',
    name: 'Custom OpenAI-Compatible Endpoint',
    vendor: 'Instansi / Mandiri',
    envVarName: 'CUSTOM_AI_BASE_URL + CUSTOM_AI_API_KEY',
    supportsVision: false,
    defaultModel: 'default-model',
    models: [{ id: 'default-model', label: 'Model Bawaan Server Instansi' }],
    description:
      'Hubungkan server AI mandiri sekolah/dinas yang kompatibel dengan protokol OpenAI Chat Completions.',
    protocol: 'openai_compatible',
  },
];

const DEFAULT_ROUTING: AiRoutingConfig = {
  proctoringProvider: 'google_gemini',
  proctoringModel: DEFAULT_GEMINI_MODEL,
  questionGenProvider: 'google_gemini',
  questionGenModel: DEFAULT_GEMINI_MODEL,
  essayGradingProvider: 'google_gemini',
  essayGradingModel: DEFAULT_GEMINI_MODEL,
  lastTestedAt: null,
  lastTestSummary: null,
};

const SECRETS_CONFIG_KEY = 'ai_provider_secrets_json';

interface ManualSecretEntry {
  apiKey: string;
  customBaseUrl?: string;
  updatedAt: string;
}

function getManualProviderSecrets(): Partial<Record<AiProviderId, ManualSecretEntry>> {
  try {
    const row = db
      .prepare('SELECT value FROM system_config WHERE key = ?')
      .get(SECRETS_CONFIG_KEY) as { value: string } | undefined;
    if (!row?.value) return {};
    return JSON.parse(row.value) as Partial<Record<AiProviderId, ManualSecretEntry>>;
  } catch {
    return {};
  }
}

function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function saveProviderSecret(
  providerId: AiProviderId,
  apiKey: string,
  customBaseUrl?: string
): { providers: AiProviderStatus[]; routing: AiRoutingConfig } {
  const validIds = new Set(PROVIDER_CATALOG.map((p) => p.id));
  if (!validIds.has(providerId)) {
    throw new Error('Provider AI tidak valid.');
  }
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('API Key tidak boleh kosong.');
  }

  let cleanUrl: string | undefined;
  if (providerId === 'custom_openai') {
    const rawUrl = (customBaseUrl || '').trim().replace(/\/+$/, '');
    if (!rawUrl) {
      throw new Error('Base URL wajib diisi untuk Custom OpenAI-Compatible Endpoint.');
    }
    const check = validateExternalWebhookUrl(rawUrl);
    if (!check.valid) {
      throw new Error(`Base URL tidak valid: ${check.reason}`);
    }
    cleanUrl = rawUrl;
  }

  const secrets = getManualProviderSecrets();
  secrets[providerId] = {
    apiKey: cleanKey,
    ...(cleanUrl ? { customBaseUrl: cleanUrl } : {}),
    updatedAt: new Date().toISOString(),
  };

  db.prepare('INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)').run(
    SECRETS_CONFIG_KEY,
    JSON.stringify(secrets)
  );

  return getAiIntegrationState();
}

export function deleteProviderSecret(
  providerId: AiProviderId
): { providers: AiProviderStatus[]; routing: AiRoutingConfig } {
  const secrets = getManualProviderSecrets();
  delete secrets[providerId];
  db.prepare('INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)').run(
    SECRETS_CONFIG_KEY,
    JSON.stringify(secrets)
  );
  return getAiIntegrationState();
}

function getCustomBaseUrl(): string {
  const manual = getManualProviderSecrets().custom_openai?.customBaseUrl?.trim();
  if (manual) return manual.replace(/\/+$/, '');
  return (process.env.CUSTOM_AI_BASE_URL || '').trim().replace(/\/+$/, '');
}

function getProviderSecretDetails(id: AiProviderId): {
  key: string | null;
  source: 'manual' | 'env' | null;
  customBaseUrl?: string | null;
} {
  const manualEntry = getManualProviderSecrets()[id];
  if (manualEntry?.apiKey?.trim()) {
    if (id === 'custom_openai') {
      const url = (manualEntry.customBaseUrl || process.env.CUSTOM_AI_BASE_URL || '').trim();
      const check = url ? validateExternalWebhookUrl(url) : { valid: false };
      if (!check.valid) return { key: null, source: null, customBaseUrl: url || null };
      return { key: manualEntry.apiKey.trim(), source: 'manual', customBaseUrl: url };
    }
    return { key: manualEntry.apiKey.trim(), source: 'manual' };
  }

  const read = (key: string) => {
    const val = (process.env[key] || '').trim();
    if (!val || val === 'MY_GEMINI_API_KEY') return null;
    return val;
  };
  let envKey: string | null = null;
  switch (id) {
    case 'google_gemini':
      envKey = read('GEMINI_API_KEY');
      break;
    case 'openai':
      envKey = read('OPENAI_API_KEY');
      break;
    case 'anthropic':
      envKey = read('ANTHROPIC_API_KEY');
      break;
    case 'groq':
      envKey = read('GROQ_API_KEY');
      break;
    case 'deepseek':
      envKey = read('DEEPSEEK_API_KEY');
      break;
    case 'openrouter':
      envKey = read('OPENROUTER_API_KEY');
      break;
    case 'apimurah':
      envKey = read('APIMURAH_API_KEY');
      break;
    case 'custom_openai': {
      const url = read('CUSTOM_AI_BASE_URL');
      const key = read('CUSTOM_AI_API_KEY');
      if (!url || !key) return { key: null, source: null, customBaseUrl: url || null };
      const check = validateExternalWebhookUrl(url);
      return check.valid
        ? { key, source: 'env', customBaseUrl: url }
        : { key: null, source: null, customBaseUrl: url };
    }
  }
  return { key: envKey, source: envKey ? 'env' : null };
}

function getProviderSecret(id: AiProviderId): string | null {
  return getProviderSecretDetails(id).key;
}

function getProviderDef(id: AiProviderId): ProviderDefinition {
  return PROVIDER_CATALOG.find((p) => p.id === id) || PROVIDER_CATALOG[0];
}

export function getAiRoutingConfig(): AiRoutingConfig {
  try {
    const row = db
      .prepare('SELECT value FROM system_config WHERE key = ?')
      .get(CONFIG_KEY) as { value: string } | undefined;
    if (row?.value) {
      const parsed = JSON.parse(row.value) as Partial<AiRoutingConfig>;
      return {
        ...DEFAULT_ROUTING,
        ...parsed,
      };
    }
  } catch {
    // fallback to default
  }
  return { ...DEFAULT_ROUTING };
}

export function getAiIntegrationState(): {
  providers: AiProviderStatus[];
  routing: AiRoutingConfig;
} {
  const providers: AiProviderStatus[] = PROVIDER_CATALOG.map((p) => {
    const details = getProviderSecretDetails(p.id);
    return {
      id: p.id,
      name: p.name,
      vendor: p.vendor,
      envVarName: p.envVarName,
      configured: Boolean(details.key),
      secretSource: details.source,
      maskedKey: details.key ? maskApiKey(details.key) : null,
      customBaseUrl: details.customBaseUrl ?? null,
      supportsVision: p.supportsVision,
      models: p.models,
      defaultModel: p.defaultModel,
      description: p.description,
    };
  });

  return {
    providers,
    routing: getAiRoutingConfig(),
  };
}

export function updateAiIntegrationConfig(patch: Partial<AiRoutingConfig>): AiRoutingConfig {
  const current = getAiRoutingConfig();
  const validIds = new Set(PROVIDER_CATALOG.map((p) => p.id));

  const next: AiRoutingConfig = {
    proctoringProvider:
      patch.proctoringProvider && validIds.has(patch.proctoringProvider)
        ? patch.proctoringProvider
        : current.proctoringProvider,
    proctoringModel:
      typeof patch.proctoringModel === 'string' && patch.proctoringModel.trim()
        ? patch.proctoringModel.trim()
        : current.proctoringModel,
    questionGenProvider:
      patch.questionGenProvider && validIds.has(patch.questionGenProvider)
        ? patch.questionGenProvider
        : current.questionGenProvider,
    questionGenModel:
      typeof patch.questionGenModel === 'string' && patch.questionGenModel.trim()
        ? patch.questionGenModel.trim()
        : current.questionGenModel,
    essayGradingProvider:
      patch.essayGradingProvider && validIds.has(patch.essayGradingProvider)
        ? patch.essayGradingProvider
        : current.essayGradingProvider,
    essayGradingModel:
      typeof patch.essayGradingModel === 'string' && patch.essayGradingModel.trim()
        ? patch.essayGradingModel.trim()
        : current.essayGradingModel,
    lastTestedAt: patch.lastTestedAt !== undefined ? patch.lastTestedAt : current.lastTestedAt,
    lastTestSummary:
      patch.lastTestSummary !== undefined ? patch.lastTestSummary : current.lastTestSummary,
  };

  // Vision safety: proctoring requires a vision-capable provider
  if (!getProviderDef(next.proctoringProvider).supportsVision) {
    next.proctoringProvider = 'google_gemini';
    next.proctoringModel = DEFAULT_GEMINI_MODEL;
  }

  db.prepare('INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)').run(
    CONFIG_KEY,
    JSON.stringify(next)
  );
  return next;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = getProviderSecret('google_gemini');
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY belum tersedia di server. Silakan periksa panel Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

async function callExternalTextJson(params: {
  providerId: AiProviderId;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  imageBase64?: { mimeType: string; data: string };
}): Promise<string> {
  const def = getProviderDef(params.providerId);
  const apiKey = getProviderSecret(params.providerId);
  if (!apiKey) {
    throw new Error(
      `Kredensial server ${def.envVarName} untuk ${def.name} belum diatur di panel Settings > Secrets.`
    );
  }

  if (def.protocol === 'anthropic') {
    const contentBlocks: Array<Record<string, unknown>> = [];
    if (params.imageBase64) {
      contentBlocks.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: params.imageBase64.mimeType,
          data: params.imageBase64.data,
        },
      });
    }
    contentBlocks.push({ type: 'text', text: params.userPrompt });

    const resp = await fetch(`${def.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: params.model || def.defaultModel,
        max_tokens: 2048,
        system: params.systemInstruction,
        messages: [{ role: 'user', content: contentBlocks }],
      }),
    });
    if (!resp.ok) {
      const errText = (await resp.text()).slice(0, 200);
      throw new Error(`${def.name} mengembalikan HTTP ${resp.status}: ${errText}`);
    }
    const data = (await resp.json()) as { content?: Array<{ text?: string }> };
    return stripJsonCodeFences(data.content?.[0]?.text || '{}');
  }

  // OpenAI-compatible protocol (OpenAI, Groq, DeepSeek, OpenRouter, Custom)
  let baseUrl = def.baseUrl || '';
  if (params.providerId === 'custom_openai') {
    const rawCustom = getCustomBaseUrl();
    const check = validateExternalWebhookUrl(rawCustom);
    if (!check.valid) {
      throw new Error(`CUSTOM_AI_BASE_URL tidak valid: ${check.reason}`);
    }
    baseUrl = rawCustom;
  }

  const userContent: unknown = params.imageBase64
    ? [
        { type: 'text', text: params.userPrompt },
        {
          type: 'image_url',
          image_url: {
            url: `data:${params.imageBase64.mimeType};base64,${params.imageBase64.data}`,
          },
        },
      ]
    : params.userPrompt;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (params.providerId === 'openrouter') {
    headers['HTTP-Referer'] = process.env.APP_URL || 'https://niskala-cbt.local';
    headers['X-Title'] = 'Niskala CBT SMP';
  }

  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: params.model || def.defaultModel,
      max_tokens: 8192,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: userContent },
      ],
    }),
  });
  if (!resp.ok) {
    const rawErr = (await resp.text()).slice(0, 400);
    let errDetail = rawErr;
    try {
      const parsed = JSON.parse(rawErr) as { error?: { message?: string } | string; message?: string };
      if (typeof parsed.error === 'object' && parsed.error?.message) {
        errDetail = parsed.error.message;
      } else if (typeof parsed.error === 'string') {
        errDetail = parsed.error;
      } else if (parsed.message) {
        errDetail = parsed.message;
      }
    } catch {
      // keep raw text
    }
    throw new Error(`${def.name} (${params.model || def.defaultModel}) HTTP ${resp.status}: ${errDetail}`);
  }
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return stripJsonCodeFences(data.choices?.[0]?.message?.content || '{}');
}

export async function testAiProviderConnection(
  providerId: AiProviderId,
  model?: string
): Promise<{
  ok: boolean;
  providerId: AiProviderId;
  providerName: string;
  model: string;
  latencyMs: number;
  replyPreview: string;
}> {
  const def = getProviderDef(providerId);
  const chosenModel = (model || def.defaultModel).trim();
  const started = Date.now();

  let reply = '';
  if (providerId === 'google_gemini') {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: chosenModel,
      contents: 'Jawab singkat satu kalimat Bahasa Indonesia: Koneksi API Niskala CBT SMP aktif dan siap.',
      config:
        chosenModel === 'gemini-4-hydrogen'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : undefined,
    });
    reply = (response.text || 'Koneksi Google Gemini API berhasil.').trim();
  } else {
    reply = await callExternalTextJson({
      providerId,
      model: chosenModel,
      systemInstruction: 'Jawab singkat satu kalimat dalam Bahasa Indonesia.',
      userPrompt: 'Konfirmasi bahwa koneksi API untuk Niskala CBT SMP aktif dan siap.',
    });
  }

  const latencyMs = Date.now() - started;
  const now = new Date().toISOString();
  const summary = `${def.name} (${chosenModel}) aktif · ${latencyMs} ms`;
  updateAiIntegrationConfig({ lastTestedAt: now, lastTestSummary: summary });

  return {
    ok: true,
    providerId,
    providerName: def.name,
    model: chosenModel,
    latencyMs,
    replyPreview: reply.slice(0, 200),
  };
}

export async function analyzeProctoringFrame(base64DataUrl: string): Promise<AiProctoringVerdict> {
  const routing = getAiRoutingConfig();
  const matches = base64DataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  const mimeType = matches ? matches[1] : 'image/jpeg';
  const rawBase64 = matches ? matches[2] : base64DataUrl;

  const promptText =
    'Analisis foto webcam peserta ujian CBT SMP ini secara objektif dan akurat untuk pengawasan ujian (AI Proctoring). ' +
    'Periksa: (1) apakah tepat satu siswa terlihat menghadap layar, (2) apakah wajah hilang/kosong atau kamera tertutup, ' +
    '(3) apakah terdapat lebih dari satu orang di dalam frame, (4) apakah siswa menoleh tajam menjauh dari layar, ' +
    '(5) apakah terlihat ponsel/smartphone/tablet tambahan atau buku/kertas contekan yang sedang dibaca. ' +
    'Berikan penilaian adil: jika siswa hanya sedang berpikir atau melihat sedikit ke bawah ke keyboard/layar secara wajar, klasifikasikan sebagai "normal" dengan shouldCountViolation=false. ' +
    'Hanya set shouldCountViolation=true jika anomali sangat jelas dan meyakinkan (confidence >= 0.78). Tulis summary singkat dalam Bahasa Indonesia (maksimal 18 kata).';

  let text = '{}';

  if (routing.proctoringProvider === 'google_gemini') {
    const ai = getGeminiClient();
    const modelName = routing.proctoringModel || DEFAULT_GEMINI_MODEL;
    const response = await ai.models.generateContent({
      model: modelName,
      contents: {
        parts: [
          { inlineData: { mimeType, data: rawBase64 } },
          { text: promptText },
        ],
      },
      config: {
        ...(modelName === 'gemini-4-hydrogen'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        maxOutputTokens: 160,
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            anomalyDetected: { type: Type.BOOLEAN },
            eventType: {
              type: Type.STRING,
              description:
                'Salah satu dari: normal, no_face, multiple_faces, looking_away, phone_or_device, notes_or_book, camera_obstructed',
            },
            severity: {
              type: Type.STRING,
              description: 'Salah satu dari: info, warning, critical',
            },
            confidence: { type: Type.NUMBER },
            summary: { type: Type.STRING },
            shouldCountViolation: { type: Type.BOOLEAN },
          },
          required: [
            'anomalyDetected',
            'eventType',
            'severity',
            'confidence',
            'summary',
            'shouldCountViolation',
          ],
        },
      },
    });
    text = (response.text ?? '{}').trim();
  } else {
    text = await callExternalTextJson({
      providerId: routing.proctoringProvider,
      model: routing.proctoringModel,
      systemInstruction:
        'Kembalikan HANYA objek JSON valid dengan properti: anomalyDetected (boolean), eventType (normal|no_face|multiple_faces|looking_away|phone_or_device|notes_or_book|camera_obstructed), severity (info|warning|critical), confidence (0..1), summary (string Bahasa Indonesia), shouldCountViolation (boolean).',
      userPrompt: promptText,
      imageBase64: { mimeType, data: rawBase64 },
    });
  }

  const parsed = JSON.parse(text) as AiProctoringVerdict;
  const allowedTypes: AiProctoringVerdict['eventType'][] = [
    'normal',
    'no_face',
    'multiple_faces',
    'looking_away',
    'phone_or_device',
    'notes_or_book',
    'camera_obstructed',
  ];

  const eventType = allowedTypes.includes(parsed.eventType) ? parsed.eventType : 'normal';
  const confidence = Math.max(0, Math.min(1, Number(parsed.confidence ?? 0.85)));
  const shouldCountViolation = Boolean(
    parsed.shouldCountViolation && eventType !== 'normal' && confidence >= 0.75
  );

  return {
    anomalyDetected: Boolean(parsed.anomalyDetected && eventType !== 'normal'),
    eventType,
    severity:
      eventType === 'normal'
        ? 'info'
        : parsed.severity === 'critical' ||
            eventType === 'phone_or_device' ||
            eventType === 'multiple_faces'
          ? 'critical'
          : 'warning',
    confidence,
    summary: parsed.summary || 'Pemindaian kamera selesai.',
    shouldCountViolation,
  };
}

function sanitizeGeneratedSvg(rawSvg: unknown): string | null {
  if (typeof rawSvg !== 'string') return null;
  const trimmed = rawSvg.trim();
  const match = trimmed.match(/<svg[\s\S]*<\/svg>/i);
  if (!match) return null;
  let svg = match[0];
  if (/<script|foreignobject|javascript:|\son[a-z]+\s*=/i.test(svg)) {
    return null;
  }
  if (!/\bxmlns\s*=/.test(svg)) {
    svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (svg.length > 150_000) return null;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function extractJsonArraySafe(rawText: string): Array<Record<string, unknown>> {
  const cleaned = stripJsonCodeFences(rawText).trim();
  const tryParse = (candidate: string): Array<Record<string, unknown>> | null => {
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed)) return parsed as Array<Record<string, unknown>>;
      if (parsed && Array.isArray(parsed.questions)) {
        return parsed.questions as Array<Record<string, unknown>>;
      }
    } catch {
      return null;
    }
    return null;
  };

  const direct = tryParse(cleaned);
  if (direct) return direct;

  const firstBracket = cleaned.indexOf('[');
  const lastBracket = cleaned.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    const sliced = tryParse(cleaned.slice(firstBracket, lastBracket + 1));
    if (sliced) return sliced;
  }

  throw new Error(
    'Respons AI tidak berupa JSON valid atau terpotong karena batas panjang token. Coba kurangi jumlah soal per batch.'
  );
}

async function generateRasterQuestionImage(
  providerId: AiProviderId,
  promptText: string,
  imageStyle: string
): Promise<string | null> {
  const cleanPrompt = String(promptText || '').trim();
  if (!cleanPrompt) return null;
  const styleHintMap: Record<string, string> = {
    diagram_2d: 'Clean flat 2D educational diagram, crisp lines, white background, high contrast',
    isometric_3d: '3D isometric educational illustration with soft studio lighting and clean depth',
    caricature: 'Expressive educational cartoon / caricature illustration, vibrant colors, comic style',
    infographic: 'Structured educational infographic diagram with clear visual hierarchy',
    sketch: 'Architectural pencil sketch / technical blueprint illustration on light grid paper',
    auto: 'Clear educational textbook illustration suitable for middle school exam',
  };
  const finalPrompt = `${cleanPrompt}. Style: ${styleHintMap[imageStyle] || styleHintMap.auto}. No blurry text.`;

  try {
    if (providerId === 'google_gemini') {
      const ai = getGeminiClient();
      try {
        const imgResp = await ai.models.generateImages({
          model: 'imagen-3.0-generate-002',
          prompt: finalPrompt,
          config: { numberOfImages: 1, outputMimeType: 'image/png', aspectRatio: '16:9' },
        });
        const bytes = imgResp.generatedImages?.[0]?.image?.imageBytes;
        if (bytes) return `data:image/png;base64,${bytes}`;
      } catch {
        // Fallback to Gemini native image generation
        const gemImg = await ai.models.generateContent({
          model: 'gemini-2.0-flash-preview-image-generation',
          contents: finalPrompt,
          config: { responseModalities: ['TEXT', 'IMAGE'] },
        });
        const parts = gemImg.candidates?.[0]?.content?.parts || [];
        for (const p of parts) {
          if (p.inlineData?.data && p.inlineData?.mimeType?.startsWith('image/')) {
            return `data:${p.inlineData.mimeType};base64,${p.inlineData.data}`;
          }
        }
      }
      return null;
    }

    if (providerId === 'openai' || providerId === 'custom_openai') {
      const apiKey = getProviderSecret(providerId);
      const def = getProviderDef(providerId);
      const baseUrl = providerId === 'custom_openai' ? getCustomBaseUrl() : def.baseUrl || '';
      if (!apiKey || !baseUrl) return null;
      const resp = await fetch(`${baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: providerId === 'openai' ? 'dall-e-3' : 'dall-e-3',
          prompt: finalPrompt,
          n: 1,
          size: '1024x576',
          response_format: 'b64_json',
        }),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        data?: Array<{ b64_json?: string; url?: string }>;
      };
      const first = data.data?.[0];
      if (first?.b64_json) return `data:image/png;base64,${first.b64_json}`;
      if (first?.url) return first.url;
    }
  } catch {
    return null;
  }
  return null;
}

export async function generateSmpQuestions(params: {
  subject: string;
  gradeLevel: string;
  topic: string;
  questionType: QuestionType;
  difficulty: 'mudah' | 'sedang' | 'sukar';
  count: number;
  includeImages?: boolean;
  imageStyle?: string;
  imageFormat?: 'svg' | 'raster';
}): Promise<Array<Partial<Question>>> {
  const safeCount = Math.max(1, Math.min(10, Number(params.count) || 2));
  if (safeCount > 5) {
    const firstHalf = Math.ceil(safeCount / 2);
    const secondHalf = safeCount - firstHalf;
    const part1 = await generateSmpQuestionsBatch({ ...params, count: firstHalf });
    const part2 = await generateSmpQuestionsBatch({ ...params, count: secondHalf });
    return [...part1, ...part2];
  }
  return generateSmpQuestionsBatch({ ...params, count: safeCount });
}

async function generateSmpQuestionsBatch(params: {
  subject: string;
  gradeLevel: string;
  topic: string;
  questionType: QuestionType;
  difficulty: 'mudah' | 'sedang' | 'sukar';
  count: number;
  includeImages?: boolean;
  imageStyle?: string;
  imageFormat?: 'svg' | 'raster';
}): Promise<Array<Partial<Question>>> {
  const routing = getAiRoutingConfig();
  const safeCount = Math.max(1, Math.min(5, Number(params.count) || 2));
  const useRasterImage = Boolean(params.includeImages && params.imageFormat === 'raster');

  const imageStyleGuides: Record<string, string> = {
    diagram_2d:
      'Gaya Visual 2D Datar & Diagram Edukatif: gambar vektor 2D datar yang bersih, garis tegas, warna kontras edukatif, tanpa efek 3D berlebih, dengan label angka/huruf yang jelas.',
    isometric_3d:
      'Gaya Visual 3D / Isometrik: gambar perspektif/isometrik 3D dengan <defs> linearGradient/radialGradient, shading sisi gelap-terang, dan bayangan lembut agar objek tampak bervolume dan nyata.',
    caricature:
      'Gaya Visual Karikatur / Kartun Edukatif: ilustrasi kartun/karikatur ekspresif bergaya komik pendidikan dengan karakter atau objek berproporsi karikatural, garis outline tebal, warna cerah, dan balon/label konteks.',
    infographic:
      'Gaya Visual Infografis / Bagan Alur: susunan kotak info, ikon skematis, panah alur, dan badge angka/poin yang terstruktur rapi.',
    sketch:
      'Gaya Visual Sketsa / Blueprint: tampilan sketsa pensil atau cetak biru teknik dengan garis bantu tipis/putus-putus dan anotasi dimensi.',
    auto:
      'Gaya Visual Otomatis: pilih gaya ilustrasi SVG yang paling sesuai dengan materi (diagram 2D, isometrik 3D, kartun/karikatur kontekstual, atau infografis).',
  };
  const chosenStyleGuide =
    imageStyleGuides[String(params.imageStyle || 'auto')] || imageStyleGuides.auto;

  const typeGuide: Record<QuestionType, string> = {
    single_choice:
      'Pilihan Ganda dengan tepat 4 opsi (A, B, C, D) dan correctChoice berupa satu huruf ("A"/"B"/"C"/"D").',
    complex_choice:
      'Pilihan Ganda Kompleks dengan tepat 4 opsi (A, B, C, D) dan correctChoices berupa array 2 sampai 3 huruf yang benar.',
    true_false:
      'Benar/Salah dengan tepat 3 pernyataan pada array statements (masing-masing punya text dan correct boolean).',
    matching:
      'Menjodohkan dengan tepat 3 pasangan pada array matchingPairs (masing-masing punya left dan right yang tepat).',
    essay:
      'Soal Esai/Uraian HOTS SMP disertai rubric penilaian terperinci dalam Bahasa Indonesia.',
  };

  const userPrompt =
    `Buatkan ${safeCount} soal ujian SMP Kurikulum Merdeka dalam Bahasa Indonesia yang akurat, jelas, dan bermutu tinggi.\n` +
    `Jika soal memuat rumus matematika/IPA (pecahan, akar, pangkat, simbol), tuliskan dalam format LaTeX inline $...$ agar tampil rapi.\n` +
    `Mata Pelajaran: ${params.subject}\n` +
    `Jenjang/Kelas: ${params.gradeLevel}\n` +
    `Topik Materi: ${params.topic}\n` +
    `Tingkat Kesukaran: ${params.difficulty}\n` +
    `Format Soal: ${typeGuide[params.questionType]}\n` +
    `Sertakan juga field "explanation" berisi pembahasan singkat, logis, dan sesuai konten soal.` +
    (params.includeImages
      ? useRasterImage
        ? `\nWAJIB Soal Bergambar: Untuk setiap soal, sertakan field "imagePrompt" (deskripsi singkat ilustrasi dalam bahasa Inggris untuk image generator agar akurat dengan angka/konsep soal) DAN field cadangan "imageSvg" (<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 260" width="480" height="260">...</svg>). ${chosenStyleGuide}`
        : `\nWAJIB Soal Bergambar: Untuk setiap soal, sertakan field "imageSvg" berupa kode SVG edukatif yang valid (<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 260" width="480" height="260">...</svg>) yang angka/labelnya COCOK PERSIS dengan pertanyaan dan pembahasan. ${chosenStyleGuide}`
      : '');

  let rawText = '[]';

  if (routing.questionGenProvider === 'google_gemini') {
    const ai = getGeminiClient();
    const modelName = routing.questionGenModel || DEFAULT_GEMINI_MODEL;

    // Type-specific minimal schema to cut token usage & improve generation speed
    const itemProperties: Record<string, unknown> = {
      prompt: { type: Type.STRING },
      topic: { type: Type.STRING },
      points: { type: Type.INTEGER },
      explanation: { type: Type.STRING },
    };
    const requiredFields = ['prompt', 'topic', 'points', 'explanation'];
    if (params.includeImages) {
      itemProperties.imageSvg = { type: Type.STRING };
      requiredFields.push('imageSvg');
      if (useRasterImage) {
        itemProperties.imagePrompt = { type: Type.STRING };
        requiredFields.push('imagePrompt');
      }
    }

    if (params.questionType === 'single_choice' || params.questionType === 'complex_choice') {
      itemProperties.options = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            label: { type: Type.STRING },
            text: { type: Type.STRING },
          },
          required: ['id', 'label', 'text'],
        },
      };
      requiredFields.push('options');
      if (params.questionType === 'single_choice') {
        itemProperties.correctChoice = { type: Type.STRING };
        requiredFields.push('correctChoice');
      } else {
        itemProperties.correctChoices = {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        };
        requiredFields.push('correctChoices');
      }
    } else if (params.questionType === 'true_false') {
      itemProperties.statements = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            text: { type: Type.STRING },
            correct: { type: Type.BOOLEAN },
          },
          required: ['id', 'text', 'correct'],
        },
      };
      requiredFields.push('statements');
    } else if (params.questionType === 'matching') {
      itemProperties.matchingPairs = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            left: { type: Type.STRING },
            right: { type: Type.STRING },
          },
          required: ['id', 'left', 'right'],
        },
      };
      requiredFields.push('matchingPairs');
    } else if (params.questionType === 'essay') {
      itemProperties.rubric = { type: Type.STRING };
      requiredFields.push('rubric');
    }

    const response = await ai.models.generateContent({
      model: modelName,
      contents: userPrompt,
      config: {
        ...(modelName === 'gemini-4-hydrogen'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        temperature: 0.4,
        maxOutputTokens: 8192,
        systemInstruction:
          'Penyusun soal SMP Kurikulum Merdeka. Jawab ringkas, akurat secara ilmiah/matematis, bebas ambigu.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: itemProperties,
            required: requiredFields,
          },
        },
      },
    });
    rawText = (response.text ?? '[]').trim();
  } else {
    rawText = await callExternalTextJson({
      providerId: routing.questionGenProvider,
      model: routing.questionGenModel,
      systemInstruction:
        'Anda adalah penyusun soal profesional SMP Indonesia. Kembalikan HANYA JSON Array berisi objek dengan field: prompt, topic, points, explanation, options ([{id,label,text}]), correctChoice, correctChoices, statements ([{id,text,correct}]), matchingPairs ([{id,left,right}]), rubric' +
        (params.includeImages
          ? useRasterImage
            ? ', imagePrompt (deskripsi gambar dalam bahasa Inggris), imageSvg (kode SVG edukatif viewBox="0 0 480 260" tanpa script).'
            : ', imageSvg (kode SVG edukatif viewBox="0 0 480 260" tanpa script).'
          : '.'),
      userPrompt,
    });
  }

  const raw = extractJsonArraySafe(rawText);
  const results: Array<Partial<Question>> = [];

  for (let idx = 0; idx < raw.length; idx++) {
    const item = raw[idx];
    let resolvedImageUrl: string | null = null;
    if (params.includeImages) {
      if (useRasterImage) {
        resolvedImageUrl = await generateRasterQuestionImage(
          routing.questionGenProvider,
          String(item.imagePrompt || item.prompt || ''),
          String(params.imageStyle || 'auto')
        );
      }
      if (!resolvedImageUrl) {
        resolvedImageUrl = sanitizeGeneratedSvg(item.imageSvg);
      }
    }

    const base: Partial<Question> = {
      type: params.questionType,
      prompt: String(item.prompt || ''),
      imageUrl: resolvedImageUrl,
      topic: String(item.topic || params.topic),
      difficulty: params.difficulty,
      points: Math.max(5, Math.min(30, Number(item.points) || 15)),
      ...(item.explanation ? { rubric: String(item.explanation).trim() } : {}),
    };

    if (params.questionType === 'single_choice') {
      base.options = (item.options as Question['options']) || [
        { id: 'A', label: 'A', text: 'Pilihan A' },
        { id: 'B', label: 'B', text: 'Pilihan B' },
        { id: 'C', label: 'C', text: 'Pilihan C' },
        { id: 'D', label: 'D', text: 'Pilihan D' },
      ];
      base.correctAnswer = String(item.correctChoice || 'A');
    } else if (params.questionType === 'complex_choice') {
      base.options = (item.options as Question['options']) || [];
      base.correctAnswer = Array.isArray(item.correctChoices) ? item.correctChoices : ['A', 'B'];
    } else if (params.questionType === 'true_false') {
      const stmts = (
        (item.statements as Array<{ id?: string; text: string; correct: boolean }>) || []
      ).map((s, sIdx) => ({
        id: s.id || `s${idx}_${sIdx + 1}`,
        text: s.text,
        correct: Boolean(s.correct),
      }));
      base.statements = stmts.map(({ id, text }) => ({ id, text }));
      const keyMap: Record<string, boolean> = {};
      for (const s of stmts) keyMap[s.id] = s.correct;
      base.correctAnswer = keyMap;
    } else if (params.questionType === 'matching') {
      const pairs = (
        (item.matchingPairs as Array<{ id?: string; left: string; right: string }>) || []
      ).map((p, pIdx) => ({
        id: p.id || `m${idx}_${pIdx + 1}`,
        left: p.left,
        right: p.right,
      }));
      base.matchingPairs = pairs;
      const keyMap: Record<string, string> = {};
      for (const p of pairs) keyMap[p.id] = p.right;
      base.correctAnswer = keyMap;
    } else {
      base.correctAnswer = '';
      base.rubric = String(
        item.rubric || 'Penilaian berdasarkan ketepatan konsep dan kelengkapan alasan.'
      );
    }

    results.push(base);
  }
  return results;
}

export async function suggestEssayGrade(params: {
  prompt: string;
  rubric: string;
  maxPoints: number;
  studentAnswer: string;
}): Promise<{ suggestedScore: number; feedback: string }> {
  const routing = getAiRoutingConfig();
  const userPrompt =
    `Soal Esai SMP: ${params.prompt}\n` +
    `Rubrik Penilaian (Skor Maksimal ${params.maxPoints}): ${params.rubric || 'Nilai ketepatan konsep, langkah logis, dan contoh.'}\n` +
    `Jawaban Siswa: ${params.studentAnswer || '(Tidak menjawab)'}\n\n` +
    `Berikan rekomendasi skor numerik (0 sampai ${params.maxPoints}) dan umpan balik konstruktif singkat dalam Bahasa Indonesia untuk siswa.`;

  let rawText = '{}';

  if (routing.essayGradingProvider === 'google_gemini') {
    const ai = getGeminiClient();
    const modelName = routing.essayGradingModel || DEFAULT_GEMINI_MODEL;
    const response = await ai.models.generateContent({
      model: modelName,
      contents: userPrompt,
      config: {
        ...(modelName === 'gemini-4-hydrogen'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        maxOutputTokens: 160,
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            suggestedScore: { type: Type.NUMBER },
            feedback: { type: Type.STRING },
          },
          required: ['suggestedScore', 'feedback'],
        },
      },
    });
    rawText = (response.text ?? '{}').trim();
  } else {
    rawText = await callExternalTextJson({
      providerId: routing.essayGradingProvider,
      model: routing.essayGradingModel,
      systemInstruction:
        'Kembalikan HANYA objek JSON valid dengan properti: suggestedScore (number) dan feedback (string Bahasa Indonesia).',
      userPrompt,
    });
  }

  const parsed = JSON.parse(rawText) as {
    suggestedScore?: number;
    feedback?: string;
  };

  return {
    suggestedScore: Math.max(
      0,
      Math.min(params.maxPoints, Math.round(Number(parsed.suggestedScore ?? 0) * 10) / 10)
    ),
    feedback: String(parsed.feedback || 'Jawaban telah dievaluasi sesuai rubrik.'),
  };
}
