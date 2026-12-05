// Small HTTP helpers for the Worker.

/** Same security headers as the Node server (static files get them from public/_headers). */
export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  // Browsers stay on HTTPS for a year (ignored over plain HTTP, so local runs are not affected).
  'Strict-Transport-Security': 'max-age=31536000',
};

export function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    // JSON is data, never a page: nothing in it may load or run.
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", ...SECURITY_HEADERS, ...extra },
  });
}

/** The caller's IP (Cloudflare sets CF-Connecting-IP; local dev may not). */
export const clientIp = (req: Request) => req.headers.get('CF-Connecting-IP') ?? req.headers.get('X-Forwarded-For')?.split(',')[0].trim() ?? 'local';
