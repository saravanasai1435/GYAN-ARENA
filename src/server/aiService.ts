import { GoogleGenAI } from '@google/genai';
import type { DocTopic, QuestionStage, QuizParams, QuizQuestion } from '../types';
import { dedupeNonRepeatingQuestions } from '../utils/clanAndAdaptive';
import { normalizeParsedTopics } from '../utils/docTopics';
import {
  computeProgressiveStageCounts,
  enforceProgressiveQuestionOrder,
  normalizeIntegerAnswer,
} from '../utils/quizScoring';

export type AiProviderName = 'google' | 'openrouter' | 'nvidia';

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'image/png',
  'image/jpeg',
]);

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const NVIDIA_CHAT_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';

const DEFAULT_GOOGLE_MODELS = ['gemini-4-hydrogen'];

export const DEFAULT_NVIDIA_TEXT_MODELS = [
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'nvidia/nemotron-3.5-bolt-e4b',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
];

export const DEFAULT_NVIDIA_VISION_MODELS = [
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
];

const DEFAULT_OPENROUTER_TEXT_MODELS = [
  'openrouter/free',
  'meta-llama/llama-3.3-70b-instruct',
];

const DEFAULT_OPENROUTER_VISION_MODELS = [
  'openrouter/free',
  'qwen/qwen2.5-vl-72b-instruct',
];

export interface UploadedFileData {
  mimeType: string;
  base64: string;
  fileName?: string;
}

// Per-user daily AI generation quota tracking (in-memory per server/function instance)
const dailyAiUsage = new Map<string, number>();

export function checkAndIncrementAiQuota(
  userId: string,
  dailyLimit = 10
): { allowed: boolean; used: number; limit: number } {
  const today = new Date().toISOString().slice(0, 10);
  const key = `${userId || 'anon'}:${today}`;
  const limit = Math.max(1, Math.min(100, Number(dailyLimit) || 10));
  const used = dailyAiUsage.get(key) ?? 0;
  if (used >= limit) {
    return { allowed: false, used, limit };
  }
  dailyAiUsage.set(key, used + 1);
  return { allowed: true, used: used + 1, limit };
}

function readEnv(name: string): string | undefined {
  if (typeof process !== 'undefined' && process.env && typeof process.env[name] === 'string') {
    return process.env[name];
  }
  const g = globalThis as Record<string, unknown>;
  const cfEnv = g.__CF_ENV__ as Record<string, unknown> | undefined;
  if (cfEnv && typeof cfEnv[name] === 'string') {
    return cfEnv[name] as string;
  }
  return undefined;
}

function sanitizeApiKey(raw: string | undefined): string {
  return (raw || '').trim().replace(/^['"]|['"]$/g, '').trim();
}

export function getGoogleApiKey(): string {
  return sanitizeApiKey(readEnv('GEMINI_API_KEY') || readEnv('GOOGLE_API_KEY'));
}

export function getNvidiaNimKey(): string {
  return sanitizeApiKey(readEnv('NVIDIA_NIM_API_KEY') || readEnv('NVIDIA_API_KEY'));
}

export function getOpenRouterKey(): string {
  return sanitizeApiKey(readEnv('OPENROUTER_API_KEY'));
}

export interface ProviderAvailability {
  google: boolean;
  openrouter: boolean;
  nvidia: boolean;
  hasBinaryPdf?: boolean;
}

export function getActiveNvidiaTextModel(): string {
  return (readEnv('NVIDIA_NIM_MODEL') || DEFAULT_NVIDIA_TEXT_MODELS[0]).trim();
}

export function getActiveNvidiaVisionModel(): string {
  return (readEnv('NVIDIA_NIM_VISION_MODEL') || DEFAULT_NVIDIA_VISION_MODELS[0]).trim();
}

export function getConfiguredProviderStatus(): {
  google: boolean;
  openRouter: boolean;
  nvidiaNim: boolean;
  priority: AiProviderName[];
  models: {
    google: string;
    nvidia: string;
    nvidiaVision: string;
  };
} {
  const hasGoogle = Boolean(getGoogleApiKey());
  const hasOpenRouter = Boolean(getOpenRouterKey());
  const hasNvidia = Boolean(getNvidiaNimKey());
  return {
    google: hasGoogle,
    openRouter: hasOpenRouter,
    nvidiaNim: hasNvidia,
    priority: buildProviderOrder(readEnv('AI_PROVIDER_PRIORITY'), {
      google: hasGoogle,
      openrouter: hasOpenRouter,
      nvidia: hasNvidia,
    }),
    models: {
      google: (readEnv('GEMINI_MODEL') || readEnv('GOOGLE_GEMINI_MODEL') || DEFAULT_GOOGLE_MODELS[0]).trim(),
      nvidia: getActiveNvidiaTextModel(),
      nvidiaVision: getActiveNvidiaVisionModel(),
    },
  };
}

export function isQuotaOrRateLimitError(message: string): boolean {
  const text = (message || '').toLowerCase();
  if (!text) return false;
  return (
    /\b429\b/.test(text) ||
    text.includes('resource_exhausted') ||
    text.includes('resource exhausted') ||
    text.includes('quota') ||
    text.includes('exceeded') ||
    text.includes('rate limit') ||
    text.includes('rate-limit') ||
    text.includes('rate_limit') ||
    text.includes('too many requests') ||
    text.includes('insufficient_quota') ||
    text.includes('billing') ||
    text.includes('credit')
  );
}

export function buildProviderOrder(
  priorityEnv: string | undefined,
  availability: ProviderAvailability
): AiProviderName[] {
  const raw = (priorityEnv || 'google,openrouter,nvidia')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is AiProviderName => s === 'google' || s === 'openrouter' || s === 'nvidia');

  const unique: AiProviderName[] = [];
  for (const p of [
    ...raw,
    'google' as AiProviderName,
    'openrouter' as AiProviderName,
    'nvidia' as AiProviderName,
  ]) {
    if (!unique.includes(p)) unique.push(p);
  }

  return unique.filter((p) => {
    if (p === 'google') return availability.google;
    if (p === 'openrouter') return availability.openrouter;
    if (availability.hasBinaryPdf) return false;
    return availability.nvidia;
  });
}

export function extractJsonObject<T = Record<string, unknown>>(rawText: string): T {
  let cleaned = (rawText || '').trim();
  // Strip reasoning blocks emitted by thinking models
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  // Strip markdown code fences if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new Error('Model returned malformed JSON.');
  }
}

export function normalizeQuestionType(
  rawType: unknown,
  fallback: QuizQuestion['type']
): QuizQuestion['type'] {
  if (typeof rawType !== 'string') return fallback;
  const lower = rawType.trim().toLowerCase();
  if (lower === 'mcq' || lower === 'mcqs' || lower === 'multiple choice') return 'MCQ';
  if (lower === 'integers' || lower === 'integer' || lower === 'numerical' || lower === 'numeric') {
    return 'Integers';
  }
  if (lower === 'true/false' || lower === 'true / false' || lower === 'boolean') return 'True/False';
  if (
    lower === 'fill in the blank' ||
    lower === 'fill in the blanks' ||
    lower === 'blank' ||
    lower === 'blanks'
  ) {
    return 'Fill in the blank';
  }
  if (lower === 'short answer' || lower === 'short-answer') return 'Short answer';
  if (lower === 'match the following' || lower === 'matching') return 'Match the following';
  return fallback;
}

export function validateGeneratedQuestions(
  raw: unknown,
  fallbackParams: QuizParams
): QuizQuestion[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const validDiffs = new Set(['Easy', 'Medium', 'Hard']);
  const validBlooms = new Set(['Remember', 'Understand', 'Apply', 'Analyze', 'Evaluate']);
  const validStages = new Set<QuestionStage>(['Understanding', 'Applicative', 'Capability']);

  const cleaned: QuizQuestion[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;
    let question = typeof item.question === 'string' ? item.question.trim() : '';
    let correctAnswer =
      typeof item.correctAnswer === 'string'
        ? item.correctAnswer.trim()
        : typeof item.correctAnswer === 'number'
          ? String(item.correctAnswer)
          : '';
    const explanation =
      typeof item.explanation === 'string' && item.explanation.trim()
        ? item.explanation.trim()
        : 'Review the source material for details.';

    let qType = normalizeQuestionType(item.type, fallbackParams.questionTypes[0] || 'MCQ');

    const matchPairs = Array.isArray(item.matchPairs)
      ? item.matchPairs.filter(
          (p): p is { left: string; right: string } =>
            Boolean(
              p &&
                typeof p === 'object' &&
                typeof (p as { left?: unknown }).left === 'string' &&
                typeof (p as { right?: unknown }).right === 'string' &&
                (p as { left: string }).left.trim().length > 0 &&
                (p as { right: string }).right.trim().length > 0
            )
        )
      : undefined;

    if (qType === 'Match the following') {
      if (matchPairs && matchPairs.length >= 2) {
        if (!question) question = 'Match each concept on the left with its correct description on the right.';
        const mapping = Object.fromEntries(matchPairs.map((p) => [p.left.trim(), p.right.trim()]));
        correctAnswer = JSON.stringify(mapping);
      } else {
        qType = 'Short answer';
      }
    }

    if (!question || !correctAnswer) continue;

    let options = Array.isArray(item.options)
      ? item.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
      : [];
    if (qType === 'True/False') {
      options = ['True', 'False'];
      const lowerAns = correctAnswer.toLowerCase();
      if (lowerAns === 'true' || lowerAns === 'false') {
        correctAnswer = lowerAns === 'true' ? 'True' : 'False';
      }
    }
    if (qType === 'MCQ' && options.length < 2) {
      qType = 'Short answer';
      options = [];
    }
    if (qType === 'Integers') {
      let normalizedInt = normalizeIntegerAnswer(correctAnswer);
      if (normalizedInt === null) {
        const leadingInt = correctAnswer.match(/^\s*([+-]?\d+)(?:\s+[a-zA-Z%]+)?\s*$/);
        if (leadingInt) {
          normalizedInt = normalizeIntegerAnswer(leadingInt[1]);
        }
      }
      if (normalizedInt === null) {
        qType = 'Short answer';
      } else {
        correctAnswer = normalizedInt;
      }
      options = [];
    }
    if (qType === 'Fill in the blank' || qType === 'Short answer' || qType === 'Match the following') {
      options = [];
    }

    const stage =
      typeof item.stage === 'string' && validStages.has(item.stage as QuestionStage)
        ? (item.stage as QuestionStage)
        : undefined;

    cleaned.push({
      id: `gq_${Date.now()}_${i + 1}`,
      question,
      type: qType,
      options,
      matchPairs,
      correctAnswer,
      explanation,
      difficulty:
        typeof item.difficulty === 'string' && validDiffs.has(item.difficulty)
          ? (item.difficulty as QuizQuestion['difficulty'])
          : fallbackParams.difficulty === 'Mixed'
            ? 'Medium'
            : fallbackParams.difficulty,
      stage,
      bloomLevel:
        typeof item.bloomLevel === 'string' && validBlooms.has(item.bloomLevel)
          ? (item.bloomLevel as QuizQuestion['bloomLevel'])
          : fallbackParams.bloomLevel,
      subject:
        typeof item.subject === 'string' && item.subject.trim()
          ? item.subject.trim()
          : fallbackParams.subject || 'General',
      chapter:
        typeof item.chapter === 'string' && item.chapter.trim()
          ? item.chapter.trim()
          : fallbackParams.chapter || 'Core Concepts',
      topic:
        typeof item.topic === 'string' && item.topic.trim()
          ? item.topic.trim()
          : fallbackParams.topic || 'Topic Review',
    });
  }
  if (cleaned.length === 0) return null;
  return enforceProgressiveQuestionOrder(cleaned);
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const cleaned = base64.replace(/\s+/g, '');
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return Uint8Array.from(Buffer.from(base64, 'base64'));
}

async function extractPdfTextFromBase64(base64: string): Promise<string> {
  try {
    const { extractText } = await import('unpdf');
    const bytes = decodeBase64ToUint8Array(base64);
    const result = await extractText(bytes, { mergePages: true });
    const text = Array.isArray(result.text) ? result.text.join('\n') : String(result.text || '');
    return text.trim();
  } catch {
    return '';
  }
}

function validateUploadedFile(fileData?: UploadedFileData): string | null {
  if (!fileData) return null;
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(fileData.mimeType)) {
    return 'Unsupported file type. Allowed: PDF, DOCX, TXT, PNG, JPG.';
  }
  const approxBytes = Math.ceil((fileData.base64.length * 3) / 4);
  if (approxBytes > MAX_UPLOAD_BYTES) {
    return 'File exceeds the 20 MB maximum upload limit.';
  }
  return null;
}

type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'file'; file: { filename: string; file_data: string } };

interface CompletionOptions {
  systemPrompt: string;
  userPrompt: string;
  jsonMode: boolean;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  imageFile?: UploadedFileData;
  pdfFile?: UploadedFileData;
  validateResponse?: (text: string) => void;
}

function getProviderLabel(provider: AiProviderName): string {
  if (provider === 'google') return 'Google Gemini';
  if (provider === 'openrouter') return 'OpenRouter';
  return 'NVIDIA NIM';
}

function cleanModelAnswer(rawText: string): string {
  return (rawText || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

async function callGoogleGemini(params: {
  apiKey: string;
  model: string;
  options: CompletionOptions;
}): Promise<string> {
  const { apiKey, model, options } = params;
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (options.imageFile?.base64 && options.imageFile.mimeType.startsWith('image/')) {
    parts.push({
      inlineData: {
        mimeType: options.imageFile.mimeType,
        data: options.imageFile.base64,
      },
    });
  }
  if (options.pdfFile?.base64 && options.pdfFile.mimeType === 'application/pdf') {
    parts.push({
      inlineData: {
        mimeType: options.pdfFile.mimeType,
        data: options.pdfFile.base64,
      },
    });
  }
  parts.push({ text: options.userPrompt });

  const response = await ai.models.generateContent({
    model,
    contents: parts.length === 1 ? options.userPrompt : { parts },
    config: {
      systemInstruction: options.systemPrompt,
      ...(options.jsonMode ? { responseMimeType: 'application/json' } : {}),
      abortSignal: AbortSignal.timeout(55000),
    },
  });

  const text = cleanModelAnswer(response.text ?? '');
  if (!text) {
    throw new Error(`Google Gemini (${model}): Empty completion (no answer).`);
  }
  return text;
}

async function callOpenAiCompatibleEndpoint(params: {
  provider: Exclude<AiProviderName, 'google'>;
  url: string;
  apiKey: string;
  model: string;
  options: CompletionOptions;
  useResponseFormat: boolean;
}): Promise<string> {
  const { provider, url, apiKey, model, options, useResponseFormat } = params;
  const providerLabel = getProviderLabel(provider);

  const contentParts: OpenAiContentPart[] = [{ type: 'text', text: options.userPrompt }];
  if (options.imageFile?.base64 && options.imageFile.mimeType.startsWith('image/')) {
    contentParts.push({
      type: 'image_url',
      image_url: {
        url: `data:${options.imageFile.mimeType};base64,${options.imageFile.base64}`,
      },
    });
  }
  if (provider === 'openrouter' && options.pdfFile?.base64 && options.pdfFile.mimeType === 'application/pdf') {
    contentParts.push({
      type: 'file',
      file: {
        filename: options.pdfFile.fileName || 'study_material.pdf',
        file_data: `data:application/pdf;base64,${options.pdfFile.base64}`,
      },
    });
  }

  const useArrayContent = contentParts.length > 1;
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: options.systemPrompt },
      { role: 'user', content: useArrayContent ? contentParts : options.userPrompt },
    ],
    temperature: options.temperature ?? 0.3,
    max_tokens: options.maxTokens ?? 4096,
  };

  if (options.jsonMode && useResponseFormat) {
    body.response_format = { type: 'json_object' };
  }

  if (provider === 'openrouter' && options.pdfFile?.base64) {
    body.plugins = [
      {
        id: 'file-parser',
        pdf: {
          engine: readEnv('OPENROUTER_PDF_ENGINE') || 'pdf-text',
        },
      },
    ];
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (provider === 'openrouter') {
    headers['HTTP-Referer'] =
      readEnv('APP_URL') ||
      readEnv('CF_PAGES_URL') ||
      readEnv('URL') ||
      'https://kvsr-happy-learn.pages.dev';
    headers['X-Title'] = 'KVSR HAPpy LEARN';
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(options.timeoutMs ?? 55000),
  });

  const rawBody = await resp.text();
  const trimmedBody = rawBody.trim();
  const isHtmlBody =
    trimmedBody.startsWith('<') ||
    /^<!doctype\s+html/i.test(trimmedBody) ||
    /^<html[\s>]/i.test(trimmedBody);

  if (!resp.ok) {
    let errMsg = `HTTP ${resp.status}`;
    if (isHtmlBody) {
      errMsg = `HTTP ${resp.status} HTML gateway response`;
    } else {
      try {
        const parsedErr = JSON.parse(rawBody) as {
          error?: { message?: string } | string;
          message?: string;
          detail?: string;
          title?: string;
        };
        if (typeof parsedErr.error === 'string' && parsedErr.error) errMsg = parsedErr.error;
        else if (typeof parsedErr.error === 'object' && parsedErr.error?.message) errMsg = parsedErr.error.message;
        else if (parsedErr.detail) errMsg = `HTTP ${resp.status}: ${parsedErr.detail}`;
        else if (parsedErr.message) errMsg = `HTTP ${resp.status}: ${parsedErr.message}`;
        else if (parsedErr.title) errMsg = `HTTP ${resp.status}: ${parsedErr.title}`;
        else if (rawBody) errMsg = `HTTP ${resp.status}: ${rawBody.slice(0, 240)}`;
      } catch {
        if (rawBody) errMsg = `HTTP ${resp.status}: ${rawBody.slice(0, 240)}`;
      }
    }
    throw new Error(`${providerLabel} (${model}): ${errMsg}`);
  }

  if (isHtmlBody) {
    throw new Error(`${providerLabel} (${model}): Upstream endpoint returned HTML instead of JSON.`);
  }

  let data: {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
  };
  try {
    data = JSON.parse(rawBody) as {
      choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    };
  } catch {
    throw new Error(`${providerLabel} (${model}): Invalid JSON payload from provider.`);
  }

  const content = data.choices?.[0]?.message?.content;
  let text = '';
  if (typeof content === 'string') {
    text = cleanModelAnswer(content);
  } else if (Array.isArray(content)) {
    text = cleanModelAnswer(content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('\n'));
  }
  if (!text) {
    throw new Error(`${providerLabel} (${model}): Empty completion (no answer).`);
  }
  return text;
}

function getModelsForProvider(provider: AiProviderName, hasImageOrPdf: boolean): string[] {
  if (provider === 'google') {
    const custom = readEnv('GEMINI_MODEL') || readEnv('GOOGLE_GEMINI_MODEL');
    return Array.from(new Set([custom, ...DEFAULT_GOOGLE_MODELS].filter((m): m is string => Boolean(m && m.trim()))));
  }
  if (provider === 'nvidia') {
    const custom = hasImageOrPdf ? readEnv('NVIDIA_NIM_VISION_MODEL') : readEnv('NVIDIA_NIM_MODEL');
    const defaults = hasImageOrPdf ? DEFAULT_NVIDIA_VISION_MODELS : DEFAULT_NVIDIA_TEXT_MODELS;
    return Array.from(new Set([custom, ...defaults].filter((m): m is string => Boolean(m && m.trim()))));
  }
  const custom = hasImageOrPdf ? readEnv('OPENROUTER_VISION_MODEL') : readEnv('OPENROUTER_MODEL');
  const defaults = hasImageOrPdf ? DEFAULT_OPENROUTER_VISION_MODELS : DEFAULT_OPENROUTER_TEXT_MODELS;
  return Array.from(new Set([custom, ...defaults].filter((m): m is string => Boolean(m && m.trim()))));
}

function assertNonEmptyValidatedAnswer(text: string, provider: AiProviderName, model: string, options: CompletionOptions): string {
  const cleaned = cleanModelAnswer(text);
  if (!cleaned) {
    throw new Error(`${getProviderLabel(provider)} (${model}): Empty response (no answer).`);
  }
  if (options.jsonMode) {
    // Throws if JSON cannot be extracted cleanly, triggering provider fallback
    extractJsonObject(cleaned);
  }
  if (options.validateResponse) {
    options.validateResponse(cleaned);
  }
  return cleaned;
}

export async function runAiCompletionWithFallback(
  options: CompletionOptions,
  overrides?: {
    keys?: Partial<Record<AiProviderName, string>>;
    priorityEnv?: string;
    invokeProvider?: (params: {
      provider: AiProviderName;
      apiKey: string;
      model: string;
      options: CompletionOptions;
    }) => Promise<string>;
  }
): Promise<{ text: string; provider: AiProviderName; model: string; attemptedProviders: AiProviderName[] }> {
  const googleKey = (overrides?.keys?.google ?? getGoogleApiKey()).trim();
  const openRouterKey = (overrides?.keys?.openrouter ?? getOpenRouterKey()).trim();
  const nvidiaKey = (overrides?.keys?.nvidia ?? getNvidiaNimKey()).trim();
  const hasGoogle = Boolean(googleKey);
  const hasOpenRouter = Boolean(openRouterKey);
  const hasNvidia = Boolean(nvidiaKey);

  if (!hasGoogle && !hasOpenRouter && !hasNvidia) {
    throw new Error(
      'No AI provider key configured. Set GEMINI_API_KEY, OPENROUTER_API_KEY, or NVIDIA_NIM_API_KEY in your environment variables.'
    );
  }

  const needsVision = Boolean(options.imageFile?.base64);
  const hasBinaryPdf = Boolean(options.pdfFile?.base64);
  const providerOrder = buildProviderOrder(overrides?.priorityEnv ?? readEnv('AI_PROVIDER_PRIORITY'), {
    google: hasGoogle,
    openrouter: hasOpenRouter,
    nvidia: hasNvidia,
    hasBinaryPdf: hasBinaryPdf && !needsVision,
  });

  const errors: string[] = [];
  const attemptedProviders: AiProviderName[] = [];
  const triedProviders = new Set<AiProviderName>();
  const queue: AiProviderName[] = [...providerOrder];
  const nvidiaAllowed = hasNvidia && !(hasBinaryPdf && !needsVision);

  while (queue.length > 0) {
    const provider = queue.shift()!;
    if (triedProviders.has(provider)) continue;
    triedProviders.add(provider);

    const apiKey =
      provider === 'google' ? googleKey : provider === 'openrouter' ? openRouterKey : nvidiaKey;
    const models = getModelsForProvider(
      provider,
      needsVision || (provider === 'openrouter' && hasBinaryPdf)
    );
    attemptedProviders.push(provider);

    let sawQuotaErrorOnProvider = false;

    for (const model of models) {
      if (provider === 'nvidia' && hasBinaryPdf && !needsVision) {
        continue;
      }

      try {
        let rawText: string;
        if (overrides?.invokeProvider) {
          rawText = await overrides.invokeProvider({ provider, apiKey, model, options });
        } else if (provider === 'google') {
          rawText = await callGoogleGemini({ apiKey, model, options });
        } else {
          const url = provider === 'nvidia' ? NVIDIA_CHAT_URL : OPENROUTER_CHAT_URL;
          rawText = await callOpenAiCompatibleEndpoint({
            provider,
            url,
            apiKey,
            model,
            options,
            useResponseFormat: options.jsonMode,
          });
        }
        const validated = assertNonEmptyValidatedAnswer(rawText, provider, model, options);
        return { text: validated, provider, model, attemptedProviders };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (isQuotaOrRateLimitError(msg)) {
          sawQuotaErrorOnProvider = true;
        }
        // Retry once without response_format if OpenRouter/NVIDIA rejects json_object mode
        if (
          !overrides?.invokeProvider &&
          provider !== 'google' &&
          options.jsonMode &&
          /response_format|json_object|unsupported/i.test(msg)
        ) {
          try {
            const url = provider === 'nvidia' ? NVIDIA_CHAT_URL : OPENROUTER_CHAT_URL;
            const rawText = await callOpenAiCompatibleEndpoint({
              provider,
              url,
              apiKey,
              model,
              options,
              useResponseFormat: false,
            });
            const validated = assertNonEmptyValidatedAnswer(rawText, provider, model, options);
            return { text: validated, provider, model, attemptedProviders };
          } catch (retryErr) {
            const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
            if (isQuotaOrRateLimitError(retryMsg)) {
              sawQuotaErrorOnProvider = true;
            }
            errors.push(retryMsg);
            continue;
          }
        }
        errors.push(msg);
      }
    }

    // If Google or any other API returned a quota / rate-limit error, immediately retry with NVIDIA key next
    if (sawQuotaErrorOnProvider && provider !== 'nvidia' && nvidiaAllowed && !triedProviders.has('nvidia')) {
      const existingIdx = queue.indexOf('nvidia');
      if (existingIdx !== -1) {
        queue.splice(existingIdx, 1);
      }
      queue.unshift('nvidia');
    }
  }

  throw new Error(errors[errors.length - 1] || 'All configured AI providers failed.');
}

export async function handleTestNvidiaModels(maxCandidates = 10): Promise<ApiResponsePayload> {
  const nvidiaKey = getNvidiaNimKey();
  if (!nvidiaKey) {
    return {
      status: 400,
      body: { ok: false, error: 'NVIDIA_NIM_API_KEY is not configured in server environment.' },
    };
  }

  let catalogModels: string[] = [];
  let catalogError: string | undefined;
  try {
    const modelsResp = await fetch('https://integrate.api.nvidia.com/v1/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${nvidiaKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (modelsResp.ok) {
      const json = (await modelsResp.json()) as { data?: Array<{ id?: string }> };
      catalogModels = (json.data || [])
        .map((m) => (m?.id || '').trim())
        .filter(Boolean);
    } else {
      catalogError = `HTTP ${modelsResp.status}`;
    }
  } catch (err) {
    catalogError = err instanceof Error ? err.message : String(err);
  }

  const nonChatPattern = /(embed|nvclip|gliner|detector|safety|guard|topic-control|ising)/i;
  const preferredOrder = [
    ...getModelsForProvider('nvidia', false).filter((id) => catalogModels.length === 0 || catalogModels.includes(id)),
    ...catalogModels.filter(
      (id) =>
        /(nemotron-3\.5-lightning|nemotron-3\.5-bolt|nemotron-3\.5-super|gemma-3-12b-it|gemma-3-4b-it|minimax|mistral-large|nemotron-3-ultra|kimi|glm-5)/i.test(
          id
        ) && !nonChatPattern.test(id)
    ),
    ...catalogModels.filter((id) => !nonChatPattern.test(id)),
    ...getModelsForProvider('nvidia', false),
  ];
  const limit = Math.max(1, Math.min(25, Number(maxCandidates) || 10));
  const candidates = Array.from(new Set(preferredOrder)).slice(0, limit);

  const probeModel = async (model: string) => {
    const start = Date.now();
    try {
      let txt: string;
      try {
        txt = await callOpenAiCompatibleEndpoint({
          provider: 'nvidia',
          url: NVIDIA_CHAT_URL,
          apiKey: nvidiaKey,
          model,
          options: {
            systemPrompt: 'Respond with a single valid JSON object only.',
            userPrompt: 'Return strictly {"status":"ok","topic":"Pharmacokinetics"}',
            jsonMode: true,
            maxTokens: 120,
            temperature: 0.1,
            timeoutMs: 15000,
          },
          useResponseFormat: true,
        });
      } catch (rfErr) {
        const msg = rfErr instanceof Error ? rfErr.message : String(rfErr);
        if (/response_format|json_object|unsupported/i.test(msg)) {
          txt = await callOpenAiCompatibleEndpoint({
            provider: 'nvidia',
            url: NVIDIA_CHAT_URL,
            apiKey: nvidiaKey,
            model,
            options: {
              systemPrompt: 'Respond with a single valid JSON object only.',
              userPrompt: 'Return strictly {"status":"ok","topic":"Pharmacokinetics"}',
              jsonMode: true,
              maxTokens: 120,
              temperature: 0.1,
              timeoutMs: 15000,
            },
            useResponseFormat: false,
          });
        } else {
          throw rfErr;
        }
      }
      const parsed = extractJsonObject<{ status?: string; topic?: string }>(txt);
      return {
        model,
        ok: Boolean(parsed),
        latencyMs: Date.now() - start,
        preview: JSON.stringify(parsed),
      };
    } catch (err) {
      return {
        model,
        ok: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };

  const results: Array<{
    model: string;
    ok: boolean;
    latencyMs: number;
    preview?: string;
    error?: string;
  }> = [];

  for (let i = 0; i < candidates.length; i += 5) {
    const batch = candidates.slice(i, i + 5);
    const batchResults = await Promise.all(batch.map(probeModel));
    results.push(...batchResults);
  }

  const working = results.filter((r) => r.ok).sort((a, b) => a.latencyMs - b.latencyMs);
  return {
    status: working.length > 0 ? 200 : 502,
    body: {
      ok: working.length > 0,
      hasNvapiPrefix: nvidiaKey.startsWith('nvapi-'),
      keyLength: nvidiaKey.length,
      fastestModel: working[0]?.model || null,
      configuredModel: getActiveNvidiaTextModel(),
      catalogCount: catalogModels.length,
      catalogError,
      testedCount: results.length,
      workingCount: working.length,
      results,
    },
  };
}

export async function handleTestAllProviders(): Promise<ApiResponsePayload> {
  const googleKey = getGoogleApiKey();
  const openRouterKey = getOpenRouterKey();
  const nvidiaKey = getNvidiaNimKey();

  const out: Record<string, unknown> = {
    configured: getConfiguredProviderStatus(),
  };

  if (googleKey) {
    const start = Date.now();
    try {
      const text = await callGoogleGemini({
        apiKey: googleKey,
        model: getModelsForProvider('google', false)[0],
        options: {
          systemPrompt: 'Return valid JSON only.',
          userPrompt: 'Return {"ok":true}',
          jsonMode: true,
          maxTokens: 64,
          temperature: 0.1,
        },
      });
      out.google = { ok: true, model: getModelsForProvider('google', false)[0], latencyMs: Date.now() - start, preview: text.slice(0, 120) };
    } catch (err) {
      out.google = { ok: false, model: getModelsForProvider('google', false)[0], latencyMs: Date.now() - start, error: err instanceof Error ? err.message : String(err) };
    }
  } else {
    out.google = { ok: false, error: 'Not configured' };
  }

  if (openRouterKey) {
    const start = Date.now();
    const orModels = getModelsForProvider('openrouter', false);
    let orResult: Record<string, unknown> | null = null;
    for (const orModel of orModels) {
      try {
        const text = await callOpenAiCompatibleEndpoint({
          provider: 'openrouter',
          url: OPENROUTER_CHAT_URL,
          apiKey: openRouterKey,
          model: orModel,
          options: {
            systemPrompt: 'Return valid JSON only.',
            userPrompt: 'Return {"ok":true}',
            jsonMode: true,
            maxTokens: 64,
            temperature: 0.1,
          },
          useResponseFormat: false,
        });
        orResult = { ok: true, model: orModel, latencyMs: Date.now() - start, preview: text.slice(0, 120) };
        break;
      } catch (err) {
        orResult = { ok: false, model: orModel, latencyMs: Date.now() - start, error: err instanceof Error ? err.message : String(err) };
      }
    }
    out.openrouter = orResult || { ok: false, error: 'No OpenRouter model succeeded.' };
  } else {
    out.openrouter = { ok: false, error: 'Not configured' };
  }

  if (nvidiaKey) {
    const nvTest = await handleTestNvidiaModels();
    out.nvidia = nvTest.body;
  } else {
    out.nvidia = { ok: false, error: 'Not configured' };
  }

  return { status: 200, body: out };
}

async function runAiCompletion(
  options: CompletionOptions
): Promise<{ text: string; provider: AiProviderName; model: string }> {
  const result = await runAiCompletionWithFallback(options);
  return { text: result.text, provider: result.provider, model: result.model };
}

async function prepareStudyInputs(
  sourceText?: string,
  fileData?: UploadedFileData
): Promise<{
  combinedText: string;
  imageFile?: UploadedFileData;
  pdfFile?: UploadedFileData;
  error?: string;
}> {
  const fileErr = validateUploadedFile(fileData);
  if (fileErr) {
    return { combinedText: '', error: fileErr };
  }

  let combinedText = (sourceText || '').trim();
  let imageFile: UploadedFileData | undefined;
  let pdfFile: UploadedFileData | undefined;

  if (fileData?.base64) {
    if (fileData.mimeType.startsWith('image/')) {
      imageFile = fileData;
    } else if (fileData.mimeType === 'application/pdf') {
      const extracted = await extractPdfTextFromBase64(fileData.base64);
      if (extracted.length >= 40) {
        combinedText = combinedText ? `${combinedText}\n\n${extracted}` : extracted;
      } else if (getGoogleApiKey() || getOpenRouterKey()) {
        pdfFile = fileData;
      } else {
        return {
          combinedText: '',
          error:
            'Could not extract selectable text from this PDF. Upload a page image (PNG/JPG), paste the text, or configure GEMINI_API_KEY / OPENROUTER_API_KEY for PDF parsing.',
        };
      }
    }
  }

  return { combinedText, imageFile, pdfFile };
}

export interface ApiResponsePayload {
  status: number;
  body: unknown;
}

export async function handleGenerateQuiz(rawBody: unknown): Promise<ApiResponsePayload> {
  const {
    userId,
    dailyLimit,
    params,
    sourceText,
    fileData,
    isAssignedTopicQuiz,
    excludeQuestions,
    attemptNumber,
    adaptiveTargets,
  } = (rawBody || {}) as {
    userId?: string;
    dailyLimit?: number;
    params?: QuizParams;
    sourceText?: string;
    fileData?: UploadedFileData;
    isAssignedTopicQuiz?: boolean;
    excludeQuestions?: string[];
    attemptNumber?: number;
    adaptiveTargets?: Array<{
      topic: string;
      sectionLabel: string;
      action: 'reinforce_same' | 'step_up';
      previousDifficulty: 'Easy' | 'Medium' | 'Hard';
      targetDifficulty: 'Easy' | 'Medium' | 'Hard';
      questionCount: number;
      missedConcepts?: string[];
      acedCount?: number;
      targetBloom?: string;
    }>;
  };

  if (!params || !params.numQuestions) {
    return { status: 400, body: { error: 'Quiz parameters are required.' } };
  }

  const prepared = await prepareStudyInputs(sourceText, fileData);
  if (prepared.error) {
    return { status: 400, body: { error: prepared.error } };
  }
  if (!prepared.combinedText && !prepared.imageFile && !prepared.pdfFile) {
    return { status: 400, body: { error: 'Study material text or file upload is required.' } };
  }

  let quota: { allowed: boolean; used: number; limit: number | string } = {
    allowed: true,
    used: 0,
    limit: 'unlimited',
  };
  if (!isAssignedTopicQuiz) {
    quota = checkAndIncrementAiQuota(userId || 'guest', dailyLimit);
    if (!quota.allowed) {
      return {
        status: 429,
        body: {
          error: `Daily AI generation limit reached (${quota.used}/${quota.limit}). Try again tomorrow or ask your institute admin.`,
        },
      };
    }
  }

  const count = Math.max(5, Math.min(50, Number(params.numQuestions) || 10));
  const allowedTypesStr = (params.questionTypes?.length ? params.questionTypes : ['Match the following', 'Fill in the blank', 'True/False']).join(', ');
  const stageCounts = computeProgressiveStageCounts(count);
  const cleanedExclusions = Array.isArray(excludeQuestions)
    ? excludeQuestions.map((q) => String(q).trim()).filter(Boolean).slice(0, 120)
    : [];
  const cleanedAdaptiveTargets = Array.isArray(adaptiveTargets)
    ? adaptiveTargets.filter((t) => t && typeof t.topic === 'string' && Number(t.questionCount) > 0).slice(0, 12)
    : [];
  const attemptNo = Math.max(1, Number(attemptNumber) || 1);

  const systemPrompt = `You are an expert academic assessment creator for KVSR HAPpy LEARN.
Always respond with a single valid JSON object only (no markdown fences, no commentary outside JSON).`;

  const exclusionBlock =
    cleanedExclusions.length > 0
      ? `\nNON-REPETITION REQUIREMENT (Attempt #${attemptNo} — Fresh Evaluation Set):
You MUST create brand-new, unseen questions from different angles, mechanisms, examples, or reasoning steps.
Do NOT repeat, reword, or closely paraphrase ANY of these previously asked questions:\n${cleanedExclusions.map((q, i) => `${i + 1}. ${q}`).join('\n')}\n`
      : '';

  const adaptiveBlock =
    cleanedAdaptiveTargets.length > 0
      ? `\nADAPTIVE DIFFICULTY CALIBRATION BASED ON PREVIOUS ATTEMPTS:
Follow these exact section-by-section rules:
${cleanedAdaptiveTargets
  .map((t, idx) =>
    t.action === 'reinforce_same'
      ? `${idx + 1}. [WRONG ON PREVIOUS QUIZ — KEEP SAME DIFFICULTY "${t.targetDifficulty}"] Topic "${t.topic}": Generate ~${t.questionCount} DIFFERENT, non-repeating question(s) at difficulty "${t.targetDifficulty}" (same difficulty level, fresh scenario/angle).${t.missedConcepts?.length ? ` Avoid repeating missed prompts like: ${t.missedConcepts.join(' | ')}` : ''}`
      : `${idx + 1}. [${t.acedCount && t.acedCount >= 2 ? `ACED ${t.acedCount}x BEFORE — STRICTLY ESCALATE` : 'ACED ON PREVIOUS QUIZ — INCREASE DIFFICULTY'} "${t.previousDifficulty}" -> "${t.targetDifficulty}"${t.targetBloom ? ` & USE BLOOM LEVEL "${t.targetBloom}"` : ''}] Topic "${t.topic}": Generate ~${t.questionCount} fresh, non-repeating question(s) strictly at difficulty "${t.targetDifficulty}"${t.targetBloom ? ` (Bloom: ${t.targetBloom})` : ''} to test deeper mastery.`
  )
  .join('\n')}\n`
      : '';

  const buildUserPrompt = (extraExcludeHint = '') => `Generate exactly ${count} high-quality questions grounded in the provided study material (Attempt #${attemptNo}).
${exclusionBlock}${extraExcludeHint}${adaptiveBlock}
MANDATORY 3-STAGE PROGRESSIVE QUESTION ORDER & BLOOM'S TAXONOMY EVALUATION (apply regardless of target difficulty "${params.difficulty}"):
1. First ${stageCounts.understanding} question(s) — stage: "Understanding" (Bloom levels: Remember / Understand):
   Design conceptual comprehension questions that only students who truly understood the underlying mechanism/concept of the topic can answer (avoid trivial keyword guessing).
2. Next ${stageCounts.applicative} question(s) — stage: "Applicative" (Bloom level: Apply):
   Design applied, scenario-based, or multi-step reasoning questions that only students who both understood the topic deeply AND can apply it to new situations or calculations can answer.
3. Final ${stageCounts.capability} question(s) — stage: "Capability" (must have difficulty: "Hard"; Bloom levels: Analyze / Evaluate):
   Design challenging, analytical capability-check questions that rigorously test mastery ceiling, edge cases, and multi-concept synthesis.

Requirements:
- Overall difficulty calibration: ${params.difficulty} (individual question difficulty must be "Easy", "Medium", or "Hard", with Capability-stage questions strictly set to "Hard")
- Allowed question types: ${allowedTypesStr} (ensure every listed type appears cleanly across the ${count} questions when multiple types are specified)
- Bloom's Taxonomy progression: progress naturally across Remember, Understand, Apply, Analyze, and Evaluate centered around target "${params.bloomLevel || 'Understand'}"
- Subject: ${params.subject || 'General'}
- Chapter: ${params.chapter || 'Core Concepts'}
- Topic focus: ${params.topic || 'Key Concepts'}
- Output language: ${params.language || 'English'}
- For MCQ: provide 4 distinct options and set correctAnswer equal to the exact winning option string.
- For Integers: options must be [] and correctAnswer MUST be a single exact integer string only (e.g. "42", "0", "-15") with no units, words, or decimals; include any needed unit inside the question prompt itself.
- For True/False: options must be ["True", "False"] and correctAnswer must be "True" or "False".
- For Fill in the blank: include a clear "_____" blank in the question, options must be [], and correctAnswer is the concise missing term/phrase (1-3 words).
- For Short answer: options must be [] and correctAnswer is the concise model grading answer.
- For Match the following: provide 3-4 distinct items in matchPairs (each { "left": "...", "right": "..." }), options must be [], and correctAnswer MUST be a JSON string mapping each left key to its exact right value.
- Every single question MUST carry non-empty subject, chapter, topic, difficulty, stage ("Understanding" | "Applicative" | "Capability"), and bloomLevel tags.

Return strictly this JSON schema:
{
  "title": "Quiz title string",
  "questions": [
    {
      "question": "Question prompt",
      "type": "MCQ | Integers | True/False | Fill in the blank | Short answer | Match the following",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "matchPairs": [{"left": "Item", "right": "Match"}],
      "correctAnswer": "Exact answer string",
      "explanation": "Concise step-by-step explanation",
      "difficulty": "Easy | Medium | Hard",
      "stage": "Understanding | Applicative | Capability",
      "bloomLevel": "Remember | Understand | Apply | Analyze | Evaluate",
      "subject": "${params.subject || 'General'}",
      "chapter": "${params.chapter || 'Core Concepts'}",
      "topic": "${params.topic || 'Key Concepts'}"
    }
  ]
}

Study Material:
${prepared.combinedText.slice(0, 30000)}`;

  const temp = cleanedExclusions.length > 0 || attemptNo > 1 ? 0.55 : 0.35;
  let lastError = 'Invalid quiz JSON returned.';
  let attemptSeenExclusions = [...cleanedExclusions];
  let bestCollected: QuizQuestion[] = [];
  let bestMeta: { title?: string; provider?: AiProviderName; model?: string } = {};

  for (let attempt = 0; attempt < 2; attempt++) {
    const extraHint =
      attempt > 0 && attemptSeenExclusions.length > cleanedExclusions.length
        ? `\nCRITICAL RETRY CORRECTION: Your previous output repeated already-asked questions. Generate 100% NEW stems and do NOT output any of these stems either:\n${attemptSeenExclusions
            .slice(cleanedExclusions.length)
            .map((q, i) => `- ${q}`)
            .join('\n')}\n`
        : '';

    try {
      const completion = await runAiCompletion({
        systemPrompt,
        userPrompt: buildUserPrompt(extraHint),
        jsonMode: true,
        maxTokens: 6000,
        temperature: attempt === 0 ? temp : 0.65,
        imageFile: prepared.imageFile,
        pdfFile: prepared.pdfFile,
        validateResponse: (text) => {
          const candidate = extractJsonObject<{ questions?: unknown }>(text);
          const check = validateGeneratedQuestions(candidate.questions, params);
          if (!check || check.length === 0) {
            throw new Error('Generated questions failed schema validation (no usable questions).');
          }
        },
      });
      const parsed = extractJsonObject<{ title?: string; questions?: unknown }>(completion.text);
      const validated = validateGeneratedQuestions(parsed.questions, params);
      if (validated && validated.length > 0) {
        const uniqueNew = dedupeNonRepeatingQuestions(validated, attemptSeenExclusions);
        bestCollected = enforceProgressiveQuestionOrder([...bestCollected, ...uniqueNew]);
        bestMeta = {
          title: parsed.title?.trim() || bestMeta.title,
          provider: completion.provider,
          model: completion.model,
        };

        if (bestCollected.length >= Math.min(count, validated.length)) {
          return {
            status: 200,
            body: {
              title: bestMeta.title || `${params.subject || 'Study'} — ${params.chapter || 'Quiz'}`,
              questions: bestCollected.slice(0, count),
              quota,
              provider: bestMeta.provider,
              model: bestMeta.model,
            },
          };
        }

        // Record all returned stems so the second pass cannot repeat them
        attemptSeenExclusions = Array.from(
          new Set([...attemptSeenExclusions, ...validated.map((q) => q.question)])
        ).slice(0, 140);
        if (attempt === 0) {
          continue;
        }
      }
      lastError = 'Generated questions failed schema validation.';
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  if (bestCollected.length > 0) {
    return {
      status: 200,
      body: {
        title: bestMeta.title || `${params.subject || 'Study'} — ${params.chapter || 'Quiz'}`,
        questions: bestCollected.slice(0, count),
        quota,
        provider: bestMeta.provider,
        model: bestMeta.model,
      },
    };
  }

  return { status: 502, body: { error: `Quiz generation failed: ${lastError}` } };
}

export async function handleParseDocTopics(rawBody: unknown): Promise<ApiResponsePayload> {
  const { title, subject, chapter, sourceText, fileData } = (rawBody || {}) as {
    title?: string;
    subject?: string;
    chapter?: string;
    sourceText?: string;
    fileData?: UploadedFileData;
  };

  if (!sourceText?.trim() && !fileData?.base64) {
    return { status: 400, body: { error: 'Provide document text or upload a PDF, DOCX, TXT, or image.' } };
  }

  const prepared = await prepareStudyInputs(sourceText, fileData);
  if (prepared.error) {
    return { status: 400, body: { error: prepared.error } };
  }

  const systemPrompt = `You are an academic curriculum architect for KVSR HAPpy LEARN.
Always respond with a single valid JSON object only (no markdown fences, no extra prose).`;

  const userPrompt = `Read the uploaded study document carefully and divide ALL of its material cleanly into Chapters and Topics (between 2 and 12 topics depending on length).
Each topic should be structured as a focused ~20-minute deep reading module ("readMinutes": 20) followed by a ~10-minute Bloom's taxonomy evaluation quiz ("quizMinutes": 10).

CRITICAL CONTENT REQUIREMENT FOR "sourceExcerpt":
- Do NOT write a short 1-paragraph summary or abbreviated overview in "sourceExcerpt".
- Put the COMPLETE, DETAILED, UNABRIDGED information from the uploaded PDF for that topic into "sourceExcerpt", organized cleanly into multiple readable paragraphs and subsections.
- Preserve every definition, anatomical/physiological mechanism, pathway, classification, table/list point, formula, clinical correlation, drug/biological example, and numerical reference value from the document.
- Every section of the uploaded document must appear in full detail across the topics so students can read the complete topic material directly without losing any facts.

Context hints (if provided):
- Suggested Title: ${title || fileData?.fileName || 'Infer from document'}
- Subject: ${subject || 'Infer from document'}
- Chapter: ${chapter || 'Infer from document'}

Return strictly this JSON structure:
{
  "title": "Document title",
  "subject": "Subject name",
  "chapter": "Primary Unit or Chapter overview",
  "topics": [
    {
      "chapterTitle": "Chapter 1: Clear chapter name",
      "title": "Clear topic title (3-10 words)",
      "summary": "Concise 2-3 sentence academic overview",
      "keyPoints": ["Key takeaway 1", "Key takeaway 2", "Key takeaway 3", "Key takeaway 4", "Key takeaway 5"],
      "sourceExcerpt": "Complete, multi-paragraph detailed textbook/lecture content from the uploaded PDF for this topic (include all definitions, mechanisms, classifications, pathways, values, examples, and clinical notes in full detail)",
      "difficulty": "Easy | Medium | Hard",
      "readMinutes": 20,
      "quizMinutes": 10
    }
  ]
}

Document Text:
${prepared.combinedText.slice(0, 75000)}`;

  const docPrefix = `doc_${Date.now()}`;
  let lastError = 'Invalid topic structure returned by AI.';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const completion = await runAiCompletion({
        systemPrompt,
        userPrompt,
        jsonMode: true,
        maxTokens: 8192,
        temperature: 0.2,
        imageFile: prepared.imageFile,
        pdfFile: prepared.pdfFile,
        validateResponse: (text) => {
          const candidate = extractJsonObject<{ chapter?: string; topics?: unknown }>(text);
          const candidateChapter = candidate.chapter?.trim() || chapter?.trim() || 'Core Unit';
          const candidateTopics = normalizeParsedTopics(candidate.topics, docPrefix, candidateChapter);
          if (candidateTopics.length === 0) {
            throw new Error('No valid topics could be extracted.');
          }
        },
      });
      const parsed = extractJsonObject<{
        title?: string;
        subject?: string;
        chapter?: string;
        topics?: unknown;
      }>(completion.text);
      const resolvedChapter = parsed.chapter?.trim() || chapter?.trim() || 'Core Unit';
      const topics: DocTopic[] = normalizeParsedTopics(parsed.topics, docPrefix, resolvedChapter);
      if (topics.length > 0) {
        return {
          status: 200,
          body: {
            title: parsed.title?.trim() || title?.trim() || fileData?.fileName || 'Uploaded Study Document',
            subject: parsed.subject?.trim() || subject?.trim() || 'General',
            chapter: resolvedChapter,
            topics,
            extractedSourceText: prepared.combinedText ? prepared.combinedText.slice(0, 120000) : undefined,
            provider: completion.provider,
            model: completion.model,
          },
        };
      }
      lastError = 'No valid topics could be extracted from the document.';
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return { status: 502, body: { error: `Document topic extraction failed: ${lastError}` } };
}

export async function handleExplain(rawBody: unknown): Promise<ApiResponsePayload> {
  try {
    const { question, userAnswer, correctAnswer, subject, chapter, mode } = (rawBody || {}) as {
      question: string;
      userAnswer?: string;
      correctAnswer: string;
      subject?: string;
      chapter?: string;
      mode?: 'simpler' | 'example';
    };
    const completion = await runAiCompletion({
      systemPrompt: 'You are a patient, crystal-clear academic tutor on KVSR HAPpy LEARN.',
      userPrompt: `Subject: ${subject || 'General'} · Chapter: ${chapter || 'Core'}
Question: ${question}
Student Answer: ${userAnswer || 'Not answered'}
Correct Answer: ${correctAnswer}

${
  mode === 'example'
    ? 'Provide a concrete, real-world analogy or worked example that makes the concept click immediately.'
    : 'Explain why the correct answer is right in plain, simple language in 3-5 concise sentences, and clarify the common misconception.'
}`,
      jsonMode: false,
      maxTokens: 700,
      temperature: 0.4,
    });
    return {
      status: 200,
      body: { explanation: completion.text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() },
    };
  } catch (err) {
    return { status: 500, body: { error: err instanceof Error ? err.message : 'Tutor error.' } };
  }
}

export async function handleSummarize(rawBody: unknown): Promise<ApiResponsePayload> {
  try {
    const { sourceText, fileData, subject, chapter } = (rawBody || {}) as {
      sourceText?: string;
      fileData?: UploadedFileData;
      subject?: string;
      chapter?: string;
    };
    const prepared = await prepareStudyInputs(sourceText, fileData);
    if (prepared.error) {
      return { status: 400, body: { error: prepared.error } };
    }
    const completion = await runAiCompletion({
      systemPrompt: 'You are an academic study assistant. Respond with a single valid JSON object only.',
      userPrompt: `Summarize the following study material for ${subject || 'General'} (${chapter || 'Topic'}) and extract concise high-yield revision key points.

Return strictly this JSON schema:
{
  "summary": "Comprehensive academic summary",
  "keyPoints": ["Key point 1", "Key point 2", "Key point 3"]
}

Study Material:
${prepared.combinedText.slice(0, 25000)}`,
      jsonMode: true,
      maxTokens: 2500,
      temperature: 0.3,
      imageFile: prepared.imageFile,
      pdfFile: prepared.pdfFile,
      validateResponse: (text) => {
        const candidate = extractJsonObject<{ summary?: string; keyPoints?: string[] }>(text);
        if (!candidate.summary?.trim() && (!Array.isArray(candidate.keyPoints) || candidate.keyPoints.length === 0)) {
          throw new Error('Empty summary returned (no answer).');
        }
      },
    });
    const parsed = extractJsonObject<{
      summary?: string;
      keyPoints?: string[];
    }>(completion.text);
    return {
      status: 200,
      body: {
        summary: parsed.summary || '',
        keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints : [],
      },
    };
  } catch (err) {
    return { status: 500, body: { error: err instanceof Error ? err.message : 'Summarization failed.' } };
  }
}

export async function handleGradeShortAnswer(rawBody: unknown): Promise<ApiResponsePayload> {
  try {
    const { question, referenceAnswer, studentAnswer } = (rawBody || {}) as {
      question: string;
      referenceAnswer: string;
      studentAnswer: string;
    };
    const completion = await runAiCompletion({
      systemPrompt: 'You are a fair academic grader. Respond with a single valid JSON object only.',
      userPrompt: `Grade this short-answer response fairly.
Question: ${question}
Reference Answer: ${referenceAnswer}
Student Answer: ${studentAnswer}

Return strictly this JSON schema:
{
  "suggestedCorrect": true,
  "suggestedScoreRatio": 0.0,
  "feedback": "1-2 sentence grading feedback"
}`,
      jsonMode: true,
      maxTokens: 600,
      temperature: 0.2,
    });
    return { status: 200, body: extractJsonObject(completion.text) };
  } catch (err) {
    return { status: 500, body: { error: err instanceof Error ? err.message : 'AI grading failed.' } };
  }
}

export async function handleAnalyticsInsight(rawBody: unknown): Promise<ApiResponsePayload> {
  try {
    const { scope, label, statsSummary } = (rawBody || {}) as {
      scope: 'student' | 'batch';
      label: string;
      statsSummary: string;
    };
    const completion = await runAiCompletion({
      systemPrompt: 'You are an academic performance analyst on KVSR HAPpy LEARN.',
      userPrompt: `Analyze this ${scope} performance summary for "${label}" and write a crisp 3-4 sentence diagnostic insight highlighting strengths, weak chapters, difficulty/Bloom patterns, and one concrete next teaching/study action.\n\nData:\n${statsSummary}`,
      jsonMode: false,
      maxTokens: 600,
      temperature: 0.35,
    });
    return {
      status: 200,
      body: { insight: completion.text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() || 'No insight generated.' },
    };
  } catch (err) {
    return { status: 500, body: { error: err instanceof Error ? err.message : 'Analytics insight failed.' } };
  }
}
