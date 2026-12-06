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

function resolveApiRoute(req: Request): string {
  const headerPath = req.headers.get('x-nf-original-uri') || req.url || '/';
  try {
    const pathname = new URL(headerPath, 'https://kvsr-happy-learn.netlify.app').pathname;
    return pathname
      .replace(/^\/\.netlify\/functions\/api/, '')
      .replace(/^\/api/, '')
      .replace(/\/+$/, '');
  } catch {
    return '/';
  }
}

export default async function handler(req: Request): Promise<Response> {
  try {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204 });
    }

    const route = resolveApiRoute(req);

    if (req.method === 'GET' && (route === '/health' || route === '')) {
      return Response.json(
        {
          ok: true,
          runtime: 'netlify-function',
          providers: getConfiguredProviderStatus(),
          time: new Date().toISOString(),
        },
        { status: 200 }
      );
    }

    if (req.method === 'GET' && route === '/ai/test-nvidia') {
      const result = await handleTestNvidiaModels();
      return Response.json(result.body, { status: result.status });
    }

    if (req.method === 'GET' && route === '/ai/test-providers') {
      const result = await handleTestAllProviders();
      return Response.json(result.body, { status: result.status });
    }

    // Handle Battle Room REST endpoints gracefully in serverless Netlify deployments (WebSockets require Node server)
    if (route === '/battle/rooms' && req.method === 'GET') {
      return Response.json(
        {
          rooms: [],
          serverlessNotice: 'Live WebSocket battle rooms require the Node.js server runtime.',
        },
        { status: 200 }
      );
    }

    if (route === '/battle/rooms' || route.startsWith('/battle/rooms/')) {
      return Response.json(
        {
          error:
            'Live multiplayer Battle Rooms require WebSockets on the Node.js server runtime and are unavailable in static serverless hosting.',
        },
        { status: 503 }
      );
    }

    if (req.method !== 'POST') {
      return Response.json({ error: 'Method not allowed.' }, { status: 405 });
    }

    let body: unknown = {};
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: 'Invalid JSON request body.' }, { status: 400 });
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
        return Response.json({ error: `Unknown API route: ${route}` }, { status: 404 });
    }

    return Response.json(result.body, { status: result.status });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Netlify API function error.' },
      { status: 500 }
    );
  }
}
