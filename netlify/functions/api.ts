import {
  getConfiguredProviderStatus,
  handleAnalyticsInsight,
  handleExplain,
  handleGenerateQuiz,
  handleGradeShortAnswer,
  handleParseDocTopics,
  handleStudyPlan,
  handleSummarize,
} from '../../src/server/aiService';

export const config = {
  path: '/api/*',
};

function resolveApiRoute(req: Request): string {
  const headerPath = req.headers.get('x-nf-original-uri') || req.url;
  const pathname = new URL(headerPath, 'https://gyan-arena.netlify.app').pathname;
  return pathname
    .replace(/^\/\.netlify\/functions\/api/, '')
    .replace(/^\/api/, '')
    .replace(/\/+$/, '');
}

export default async function handler(req: Request): Promise<Response> {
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
    case '/ai/study-plan':
      result = await handleStudyPlan(body);
      break;
    default:
      return Response.json({ error: `Unknown API route: ${route}` }, { status: 404 });
  }

  return Response.json(result.body, { status: result.status });
}
