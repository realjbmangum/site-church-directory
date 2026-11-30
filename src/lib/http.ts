export function originDenied(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  return origin !== new URL(request.url).origin;
}

export function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location } });
}

export function formText(form: FormData, name: string, max = 500): string {
  const value = form.get(name);
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

export function honeypotTripped(form: FormData): boolean {
  return formText(form, 'company_fax', 200) !== '';
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function looksLikeEmail(value: string): boolean {
  return EMAIL_RE.test(value) && value.length <= 200;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

export async function readJson(request: Request, maxBytes = 20_000): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const type = request.headers.get('content-type') || '';
  if (!type.toLowerCase().includes('application/json')) return { ok: false };
  const text = await request.text();
  if (text.length > maxBytes) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** Only same-desk paths. Rejects protocol-relative and absolute URLs. */
export function safeAdminPath(value: string, fallback: string): string {
  if (!value.startsWith('/admin')) return fallback;
  if (value.startsWith('//') || value.includes('\\') || value.includes('://')) return fallback;
  if (value.length > 240) return fallback;
  return value;
}
