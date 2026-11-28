import type { DocTopic, QuestionStage, QuizParams, QuizQuestion } from '../types';
import { normalizeParsedTopics } from '../utils/docTopics';
import {
  computeProgressiveStageCounts,
  enforceProgressiveQuestionOrder,
  normalizeIntegerAnswer,
} from '../utils/quizScoring';

export type AiProviderName = 'nvidia' | 'openrouter';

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

const DEFAULT_NVIDIA_TEXT_MODELS = [
  'meta/llama-3.3-70b-instruct',
  'qwen/qwen2.5-72b-instruct',
  'nvidia/llama-3.1-nemotron-70b-instruct',
];

const DEFAULT_NVIDIA_VISION_MODELS = [
  'meta/llama-3.2-90b-vision-instruct',
  'meta/llama-3.2-11b-vision-instruct',
];

const DEFAULT_OPENROUTER_TEXT_MODELS = [
  'meta-llama/llama-3.3-70b-instruct:free',
  'openrouter/free',
];

const DEFAULT_OPENROUTER_VISION_MODELS = [
  'qwen/qwen2.5-vl-72b-instruct:free',
  'openrouter/free',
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

export function getNvidiaNimKey(): string {
  return (process.env.NVIDIA_NIM_API_KEY || process.env.NVIDIA_API_KEY || '').trim();
}

export function getOpenRouterKey(): string {
  return (process.env.OPENROUTER_API_KEY || '').trim();
}

export function getConfiguredProviderStatus(): {
  nvidiaNim: boolean;
  openRouter: boolean;
  priority: AiProviderName[];
} {
  const hasNvidia = Boolean(getNvidiaNimKey());
  const hasOpenRouter = Boolean(getOpenRouterKey());
  return {
    nvidiaNim: hasNvidia,
    openRouter: hasOpenRouter,
    priority: buildProviderOrder(process.env.AI_PROVIDER_PRIORITY, hasNvidia, hasOpenRouter, false),
  };
}

export function buildProviderOrder(
  priorityEnv: string | undefined,
  hasNvidia: boolean,
  hasOpenRouter: boolean,
  preferOpenRouterForBinaryPdf: boolean
): AiProviderName[] {
  const raw = (priorityEnv || 'nvidia,openrouter')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is AiProviderName => s === 'nvidia' || s === 'openrouter');

  const unique: AiProviderName[] = [];
  for (const p of [...raw, 'nvidia' as AiProviderName, 'openrouter' as AiProviderName]) {
    if (!unique.includes(p)) unique.push(p);
  }

  const available = unique.filter((p) => (p === 'nvidia' ? hasNvidia : hasOpenRouter));
  if (preferOpenRouterForBinaryPdf && available.includes('openrouter')) {
    return ['openrouter', ...available.filter((p) => p !== 'openrouter')];
  }
  return available;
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
    const question = typeof item.question === 'string' ? item.question.trim() : '';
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
    if (!question || !correctAnswer) continue;

    let qType = normalizeQuestionType(item.type, fallbackParams.questionTypes[0] || 'MCQ');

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
    if (qType === 'Fill in the blank' || qType === 'Short answer') {
      options = [];
    }

    const matchPairs = Array.isArray(item.matchPairs)
      ? item.matchPairs.filter(
          (p): p is { left: string; right: string } =>
            Boolean(
              p &&
                typeof p === 'object' &&
                typeof (p as { left?: unknown }).left === 'string' &&
                typeof (p as { right?: unknown }).right === 'string'
            )
        )
      : undefined;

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

async function extractPdfTextFromBase64(base64: string): Promise<string> {
  try {
    const { extractText } = await import('unpdf');
    const bytes = Uint8Array.from(Buffer.from(base64, 'base64'));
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
  imageFile?: UploadedFileData;
  pdfFile?: UploadedFileData;
}

async function callOpenAiCompatibleEndpoint(params: {
  provider: AiProviderName;
  url: string;
  apiKey: string;
  model: string;
  options: CompletionOptions;
  useResponseFormat: boolean;
}): Promise<string> {
  const { provider, url, apiKey, model, options, useResponseFormat } = params;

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
          engine: process.env.OPENROUTER_PDF_ENGINE || 'pdf-text',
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
    headers['HTTP-Referer'] = process.env.APP_URL || process.env.URL || 'https://gyan-arena.netlify.app';
    headers['X-Title'] = 'Gyan Arena';
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(55000),
  });

  const rawBody = await resp.text();
  if (!resp.ok) {
    let errMsg = `HTTP ${resp.status}`;
    try {
      const parsedErr = JSON.parse(rawBody) as { error?: { message?: string } | string; message?: string };
      if (typeof parsedErr.error === 'string') errMsg = parsedErr.error;
      else if (parsedErr.error?.message) errMsg = parsedErr.error.message;
      else if (parsedErr.message) errMsg = parsedErr.message;
    } catch {
      if (rawBody) errMsg = rawBody.slice(0, 240);
    }
    throw new Error(`${provider === 'nvidia' ? 'NVIDIA NIM' : 'OpenRouter'} (${model}): ${errMsg}`);
  }

  const data = JSON.parse(rawBody) as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('\n');
  }
  throw new Error(`${provider === 'nvidia' ? 'NVIDIA NIM' : 'OpenRouter'} (${model}): Empty completion.`);
}

function getModelsForProvider(provider: AiProviderName, hasImageOrPdf: boolean): string[] {
  if (provider === 'nvidia') {
    const custom = hasImageOrPdf ? process.env.NVIDIA_NIM_VISION_MODEL : process.env.NVIDIA_NIM_MODEL;
    const defaults = hasImageOrPdf ? DEFAULT_NVIDIA_VISION_MODELS : DEFAULT_NVIDIA_TEXT_MODELS;
    return Array.from(new Set([custom, ...defaults].filter((m): m is string => Boolean(m && m.trim()))));
  }
  const custom = hasImageOrPdf ? process.env.OPENROUTER_VISION_MODEL : process.env.OPENROUTER_MODEL;
  const defaults = hasImageOrPdf ? DEFAULT_OPENROUTER_VISION_MODELS : DEFAULT_OPENROUTER_TEXT_MODELS;
  return Array.from(new Set([custom, ...defaults].filter((m): m is string => Boolean(m && m.trim()))));
}

async function runAiCompletion(
  options: CompletionOptions
): Promise<{ text: string; provider: AiProviderName; model: string }> {
  const nvidiaKey = getNvidiaNimKey();
  const openRouterKey = getOpenRouterKey();
  const hasNvidia = Boolean(nvidiaKey);
  const hasOpenRouter = Boolean(openRouterKey);

  if (!hasNvidia && !hasOpenRouter) {
    throw new Error(
      'No AI provider key configured. Set NVIDIA_NIM_API_KEY and/or OPENROUTER_API_KEY in your environment variables.'
    );
  }

  const needsVision = Boolean(options.imageFile?.base64);
  const hasBinaryPdf = Boolean(options.pdfFile?.base64);
  const providerOrder = buildProviderOrder(
    process.env.AI_PROVIDER_PRIORITY,
    hasNvidia,
    hasOpenRouter,
    hasBinaryPdf
  );

  const errors: string[] = [];

  for (const provider of providerOrder) {
    const apiKey = provider === 'nvidia' ? nvidiaKey : openRouterKey;
    const url = provider === 'nvidia' ? NVIDIA_CHAT_URL : OPENROUTER_CHAT_URL;
    const models = getModelsForProvider(provider, needsVision || (provider === 'openrouter' && hasBinaryPdf));

    for (const model of models) {
      // Skip NVIDIA if binary PDF had zero extracted text and no image
      if (provider === 'nvidia' && hasBinaryPdf && !needsVision) {
        continue;
      }
      try {
        const text = await callOpenAiCompatibleEndpoint({
          provider,
          url,
          apiKey,
          model,
          options,
          useResponseFormat: options.jsonMode,
        });
        return { text, provider, model };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        // Retry once without response_format if the chosen model rejects json_object mode
        if (options.jsonMode && /response_format|json_object|unsupported/i.test(msg)) {
          try {
            const text = await callOpenAiCompatibleEndpoint({
              provider,
              url,
              apiKey,
              model,
              options,
              useResponseFormat: false,
            });
            return { text, provider, model };
          } catch (retryErr) {
            errors.push(retryErr instanceof Error ? retryErr.message : String(retryErr));
            continue;
          }
        }
        errors.push(msg);
      }
    }
  }

  throw new Error(errors[errors.length - 1] || 'All configured AI providers failed.');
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
      } else if (getOpenRouterKey()) {
        pdfFile = fileData;
      } else {
        return {
          combinedText: '',
          error:
            'Could not extract selectable text from this PDF. Upload a page image (PNG/JPG), paste the text, or configure OPENROUTER_API_KEY for PDF parsing.',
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
  const { userId, dailyLimit, params, sourceText, fileData, isAssignedTopicQuiz } = (rawBody || {}) as {
    userId?: string;
    dailyLimit?: number;
    params?: QuizParams;
    sourceText?: string;
    fileData?: UploadedFileData;
    isAssignedTopicQuiz?: boolean;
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
  const allowedTypesStr = (params.questionTypes?.length ? params.questionTypes : ['MCQ']).join(', ');
  const stageCounts = computeProgressiveStageCounts(count);

  const systemPrompt = `You are an expert academic assessment creator for Gyan Arena.
Always respond with a single valid JSON object only (no markdown fences, no commentary outside JSON).`;

  const userPrompt = `Generate exactly ${count} high-quality questions grounded in the provided study material.

MANDATORY 3-STAGE PROGRESSIVE QUESTION ORDER (apply this progression regardless of target difficulty "${params.difficulty}"):
1. First ${stageCounts.understanding} question(s) — stage: "Understanding":
   Design conceptual comprehension questions that only students who truly understood the underlying mechanism/concept of the topic can answer (avoid trivial memorization or keyword guessing).
2. Next ${stageCounts.applicative} question(s) — stage: "Applicative":
   Design applied, scenario-based, or multi-step reasoning questions that only students who both understood the topic deeply AND can apply it to new situations or calculations can answer.
3. Final ${stageCounts.capability} question(s) — stage: "Capability" (must have difficulty: "Hard"):
   Design challenging, analytical capability-check questions that rigorously test mastery ceiling, edge cases, and multi-concept synthesis.

Requirements:
- Overall difficulty calibration: ${params.difficulty} (individual question difficulty must be "Easy", "Medium", or "Hard", with Capability-stage questions strictly set to "Hard")
- Allowed question types: ${allowedTypesStr} (distribute selected types cleanly across the quiz)
- Subject: ${params.subject || 'General'}
- Chapter: ${params.chapter || 'Core Concepts'}
- Topic focus: ${params.topic || 'Key Concepts'}
- Bloom's Taxonomy target: ${params.bloomLevel || 'Understand'}
- Output language: ${params.language || 'English'}
- For MCQ: provide 4 distinct options and set correctAnswer equal to the exact winning option string.
- For Integers: options must be [] and correctAnswer MUST be a single exact integer string only (e.g. "42", "0", "-15") with no units, words, or decimals; include any needed unit inside the question prompt itself.
- For True/False: options must be ["True", "False"] and correctAnswer must be "True" or "False".
- For Fill in the blank: options must be [] and correctAnswer is the missing concise term/phrase.
- For Short answer: options must be [] and correctAnswer is the concise model grading answer.
- For Match the following: provide 3-4 items in matchPairs ({left, right}), options as [], and correctAnswer as a JSON string mapping left to right.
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

  let lastError = 'Invalid quiz JSON returned.';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const completion = await runAiCompletion({
        systemPrompt,
        userPrompt,
        jsonMode: true,
        maxTokens: 6000,
        temperature: 0.25,
        imageFile: prepared.imageFile,
        pdfFile: prepared.pdfFile,
      });
      const parsed = extractJsonObject<{ title?: string; questions?: unknown }>(completion.text);
      const validated = validateGeneratedQuestions(parsed.questions, params);
      if (validated && validated.length > 0) {
        return {
          status: 200,
          body: {
            title: parsed.title?.trim() || `${params.subject || 'Study'} — ${params.chapter || 'Quiz'}`,
            questions: validated,
            quota,
            provider: completion.provider,
            model: completion.model,
          },
        };
      }
      lastError = 'Generated questions failed schema validation.';
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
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

  const systemPrompt = `You are an academic curriculum architect for Gyan Arena.
Always respond with a single valid JSON object only (no markdown fences, no extra prose).`;

  const userPrompt = `Read the uploaded study document carefully and arrange all of its concepts into clear, structured, self-contained study topics (between 2 and 12 topics depending on length).
Each topic will be used by teachers to assign tests and by students to study and generate unlimited practice quizzes.

Context hints (if provided):
- Suggested Title: ${title || fileData?.fileName || 'Infer from document'}
- Subject: ${subject || 'Infer from document'}
- Chapter: ${chapter || 'Infer from document'}

Return strictly this JSON structure:
{
  "title": "Document title",
  "subject": "Subject name",
  "chapter": "Chapter name",
  "topics": [
    {
      "title": "Clear topic title (3-10 words)",
      "summary": "Concise 2-3 sentence academic overview",
      "keyPoints": ["Fact 1", "Fact 2", "Fact 3"],
      "sourceExcerpt": "Rich grounded study passage (4-8 sentences) with definitions, mechanisms, and formulas",
      "difficulty": "Easy | Medium | Hard"
    }
  ]
}

Document Text:
${prepared.combinedText.slice(0, 40000)}`;

  const docPrefix = `doc_${Date.now()}`;
  let lastError = 'Invalid topic structure returned by AI.';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const completion = await runAiCompletion({
        systemPrompt,
        userPrompt,
        jsonMode: true,
        maxTokens: 5000,
        temperature: 0.25,
        imageFile: prepared.imageFile,
        pdfFile: prepared.pdfFile,
      });
      const parsed = extractJsonObject<{
        title?: string;
        subject?: string;
        chapter?: string;
        topics?: unknown;
      }>(completion.text);
      const topics: DocTopic[] = normalizeParsedTopics(parsed.topics, docPrefix);
      if (topics.length > 0) {
        return {
          status: 200,
          body: {
            title: parsed.title?.trim() || title?.trim() || fileData?.fileName || 'Uploaded Study Document',
            subject: parsed.subject?.trim() || subject?.trim() || 'General',
            chapter: parsed.chapter?.trim() || chapter?.trim() || 'Core Unit',
            topics,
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
      systemPrompt: 'You are a patient, crystal-clear academic tutor on Gyan Arena.',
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
    const { sourceText, fileData, subject, chapter, count } = (rawBody || {}) as {
      sourceText?: string;
      fileData?: UploadedFileData;
      subject?: string;
      chapter?: string;
      count?: number;
    };
    const prepared = await prepareStudyInputs(sourceText, fileData);
    if (prepared.error) {
      return { status: 400, body: { error: prepared.error } };
    }
    const cardCount = Math.max(4, Math.min(20, Number(count) || 8));
    const completion = await runAiCompletion({
      systemPrompt: 'You are an academic study assistant. Respond with a single valid JSON object only.',
      userPrompt: `Summarize the following study material for ${subject || 'General'} (${chapter || 'Topic'}), extract concise revision key points, and create ${cardCount} high-yield front/back flashcards for spaced repetition.

Return strictly this JSON schema:
{
  "summary": "Concise paragraph summary",
  "keyPoints": ["Key point 1", "Key point 2"],
  "flashcards": [
    { "front": "Prompt or concept", "back": "Clear answer" }
  ]
}

Study Material:
${prepared.combinedText.slice(0, 25000)}`,
      jsonMode: true,
      maxTokens: 3000,
      temperature: 0.3,
      imageFile: prepared.imageFile,
      pdfFile: prepared.pdfFile,
    });
    const parsed = extractJsonObject<{
      summary?: string;
      keyPoints?: string[];
      flashcards?: Array<{ front: string; back: string }>;
    }>(completion.text);
    return {
      status: 200,
      body: {
        summary: parsed.summary || '',
        keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints : [],
        flashcards: Array.isArray(parsed.flashcards) ? parsed.flashcards : [],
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
      systemPrompt: 'You are an academic performance analyst on Gyan Arena.',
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

export async function handleStudyPlan(rawBody: unknown): Promise<ApiResponsePayload> {
  try {
    const { examDate, weakTopics, subjects, dailyMinutes } = (rawBody || {}) as {
      examDate: string;
      weakTopics: string[];
      subjects: string[];
      dailyMinutes: number;
    };
    const completion = await runAiCompletion({
      systemPrompt: 'You are an academic study planner. Respond with a single valid JSON object only.',
      userPrompt: `Create a practical 7-day daily study and quiz revision schedule leading toward exam date ${examDate}.
Subjects: ${(subjects || []).join(', ')}
Weak topics to prioritize: ${(weakTopics || []).join(', ') || 'Balanced revision'}
Daily available time: ${dailyMinutes || 45} minutes.

Return strictly this JSON schema:
{
  "days": [
    {
      "day": 1,
      "date": "YYYY-MM-DD",
      "focusSubject": "Subject",
      "focusChapter": "Chapter",
      "tasks": ["Task 1", "Task 2"],
      "recommendedQuizCount": 1
    }
  ]
}`,
      jsonMode: true,
      maxTokens: 2000,
      temperature: 0.3,
    });
    return { status: 200, body: extractJsonObject(completion.text) };
  } catch (err) {
    return { status: 500, body: { error: err instanceof Error ? err.message : 'Study plan generation failed.' } };
  }
}
