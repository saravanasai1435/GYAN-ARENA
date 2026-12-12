import {
  handleCloudflareApiRequest,
  type CloudflareWorkerEnv,
} from './server/cloudflareApi';

export type { CloudflareWorkerEnv };

export default {
  async fetch(
    request: Request,
    env: CloudflareWorkerEnv = {}
  ): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleCloudflareApiRequest(request, env);
    }

    if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return new Response('Static assets binding (ASSETS) is not configured.', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  },
};
