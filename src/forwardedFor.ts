import type { Request } from "express";

// The backend rate-limits some endpoints per client IP. Its requests all come
// from this server, so pass on the browser's IP (resolved from the ingress's
// X-Forwarded-For in production) rather than any client-supplied header.
export function forwardedForHeader(req: Request): Record<string, string> {
	return req.ip ? { "X-Forwarded-For": req.ip } : {};
}
