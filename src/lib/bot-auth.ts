/** Bearer token for ChurchBot. The secret name is CHURCHBOT_TOKEN. */

export function bearerToken(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match ? match[1] : null;
}

export function tokensMatch(given: string, expected: string): boolean {
  const left = new TextEncoder().encode(given);
  const right = new TextEncoder().encode(expected);
  const length = Math.max(left.length, right.length);
  let mismatch = left.length === right.length ? 0 : 1;
  for (let i = 0; i < length; i += 1) {
    mismatch |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return mismatch === 0;
}

const BOT_PATH = /^\/api\/bot(\/|$)/;

/** True when this request is under /api/bot and must be rejected before any route runs. */
export function botPathDenied(pathname: string, request: Request, env: { CHURCHBOT_TOKEN?: string }): boolean {
  if (!BOT_PATH.test(pathname)) return false;
  return authorizeBot(request, env) !== 'ok';
}

export function authorizeBot(request: Request, env: { CHURCHBOT_TOKEN?: string }): 'ok' | 'unauthorized' {
  const expected = env.CHURCHBOT_TOKEN?.trim() ?? '';
  if (!expected) return 'unauthorized';
  const given = bearerToken(request.headers.get('Authorization'));
  if (!given || !tokensMatch(given, expected)) return 'unauthorized';
  return 'ok';
}

export function botPresentsToken(request: Request, env: { CHURCHBOT_TOKEN?: string }): boolean {
  const expected = env.CHURCHBOT_TOKEN?.trim() ?? '';
  if (!expected) return false;
  const given = bearerToken(request.headers.get('Authorization'));
  return !!given && tokensMatch(given, expected);
}

export function botOnHumanRoute(pathname: string): Response {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  if (pathname.startsWith('/api/')) {
    headers.set('Content-Type', 'application/json; charset=utf-8');
    return new Response(JSON.stringify({ error: 'bot_cannot_decide' }), { status: 403, headers });
  }
  return new Response('ChurchBot cannot open the desk or approve a listing. Use the bot API.', {
    status: 403,
    headers,
  });
}
