import {
  getConfiguredProviderStatus,
  handleAnalyticsInsight,
  handleExplain,
  handleGenerateQuiz,
  handleGradeShortAnswer,
  handleParseDocTopics,
  handleSummarize,
  handleTestAllProviders,
  handleTestNvidiaModels,
} from '../../src/server/aiService';

export interface CloudflarePagesEnv {
  GEMINI_API_KEY?: string;
  GOOGLE_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  NVIDIA_NIM_API_KEY?: string;
  NVIDIA_API_KEY?: string;
  AI_PROVIDER_PRIORITY?: string;
  GEMINI_MODEL?: string;
  GOOGLE_GEMINI_MODEL?: string;
  OPENROUTER_MODEL?: string;
  OPENROUTER_VISION_MODEL?: string;
  OPENROUTER_PDF_ENGINE?: string;
  NVIDIA_NIM_MODEL?: string;
  NVIDIA_NIM_VISION_MODEL?: string;
  APP_URL?: string;
  CF_PAGES_URL?: string;
  [key: string]: unknown;
}

export interface CloudflarePagesContext {
  request: Request;
  env: CloudflarePagesEnv;
  params?: Record<string, string | string[]>;
  waitUntil?: (promise: Promise<unknown>) => void;
  next?: () => Promise<Response>;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

function resolveApiRoute(req: Request): string {
  try {
    const pathname = new URL(req.url, 'https://kvsr-happy-learn.pages.dev').pathname;
    const stripped = pathname.replace(/^\/api/, '').replace(/\/+$/, '');
    return stripped || '';
  } catch {
    return '';
  }
}

function bridgeCloudflareEnv(env?: CloudflarePagesEnv): void {
  if (!env) return;
  const g = globalThis as Record<string, unknown>;
  g.__CF_ENV__ = env;

  if (typeof process !== 'undefined' && process.env) {
    for (const [key, val] of Object.entries(env)) {
      if (typeof val === 'string' && val.length > 0 && !process.env[key]) {
        process.env[key] = val;
      }
    }
    if (typeof env.CF_PAGES_URL === 'string' && env.CF_PAGES_URL && !process.env.APP_URL) {
      process.env.APP_URL = env.CF_PAGES_URL;
    }
  }
}

export async function handleCloudflareApiRequest(
  req: Request,
  env?: CloudflarePagesEnv
): Promise<Response> {
  try {
    bridgeCloudflareEnv(env);

    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const route = resolveApiRoute(req);

    if (req.method === 'GET' && (route === '/health' || route === '')) {
      return jsonResponse(
        {
          ok: true,
          runtime: 'cloudflare-pages-function',
          providers: getConfiguredProviderStatus(),
          time: new Date().toISOString(),
        },
        200
      );
    }

    if (req.method === 'GET' && route === '/ai/test-nvidia') {
      const result = await handleTestNvidiaModels();
      return jsonResponse(result.body, result.status);
    }

    if (req.method === 'GET' && route === '/ai/test-providers') {
      const result = await handleTestAllProviders();
      return jsonResponse(result.body, result.status);
    }

    // Handle Battle Room REST endpoints gracefully on edge deployment (WebSockets require Node.js runtime or Durable Objects)
    if (route === '/battle/rooms' && req.method === 'GET') {
      return jsonResponse(
        {
          rooms: [],
          serverlessNotice:
            'Live WebSocket battle rooms require the Node.js server runtime.',
        },
        200
      );
    }

    if (route === '/battle/rooms' || route.startsWith('/battle/rooms/')) {
      return jsonResponse(
        {
          error:
            'Live multiplayer Battle Rooms require WebSockets on the Node.js server runtime and are unavailable in static serverless hosting.',
        },
        503
      );
    }

    if (req.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed.' }, 405);
    }

    let body: unknown = {};
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    }

    let result: { status: number; body: unknown };
    switch (route) {
      case '/ai/generate-quiz':
        result = await handleGenerateQuiz(body);
        break;
      case '/ai/parse-doc-topics':
        result = await handleParseDocTopics(body);
        break;
      case '/ai/explain':
        result = await handleExplain(body);
        break;
      case '/ai/summarize':
        result = await handleSummarize(body);
        break;
      case '/ai/grade-short-answer':
        result = await handleGradeShortAnswer(body);
        break;
      case '/ai/analytics-insight':
        result = await handleAnalyticsInsight(body);
        break;
      default:
        return jsonResponse({ error: `Unknown API route: ${route}` }, 404);
    }

    return jsonResponse(result.body, result.status);
  } catch (err) {
    return jsonResponse(
      {
        error: err instanceof Error ? err.message : 'Cloudflare Pages API error.',
      },
      500
    );
  }
}

export async function onRequest(context: CloudflarePagesContext): Promise<Response> {
  return handleCloudflareApiRequest(context.request, context.env);
}
