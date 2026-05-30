import type { Context } from 'hono';

export async function streamPassthrough(
  _c: Context,
  upstreamResponse: Response,
): Promise<Response> {
  const contentType = upstreamResponse.headers.get('content-type') ?? '';

  if (
    !upstreamResponse.body ||
    (!contentType.includes('text/event-stream') && !contentType.includes('stream'))
  ) {
    return upstreamResponse;
  }

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
