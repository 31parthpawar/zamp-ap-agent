// Small helpers for API routes: JSON errors as { error } with a status code.
import 'server-only';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response | unknown>) {
  return async (...args: A): Promise<Response> => {
    try {
      const out = await fn(...args);
      return out instanceof Response ? out : Response.json(out);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      console.error(e);
      return Response.json({ error: (e as Error).message || 'Server error' }, { status });
    }
  };
}

export type IdCtx = { params: Promise<{ id: string }> };
export type IdActionCtx = { params: Promise<{ id: string; action: string }> };
