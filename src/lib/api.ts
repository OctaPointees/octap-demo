/**
 * Browser fetch wrapper for the store's own `/api/*` routes.
 *
 * The token getter is pluggable: the auth provider (OCT-385) calls
 * `setTokenGetter(() => auth.getIdToken())` once, and every request then carries
 * `Authorization: Bearer <id token>`. With no getter, or a getter returning null,
 * requests go out without the header.
 */

export type TokenGetter = () => Promise<string | null | undefined> | string | null | undefined;

let tokenGetter: TokenGetter | null = null;

export function setTokenGetter(getter: TokenGetter | null): void {
  tokenGetter = getter;
}

/** Error thrown for any non-2xx response. `body` is the parsed JSON (or text) body. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
    message?: string,
  ) {
    super(message ?? `Request failed with ${status}`);
    this.name = "ApiError";
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

export interface ApiRequestInit extends Omit<RequestInit, "body"> {
  /** Serialized as JSON when it is not a string, FormData or Blob. */
  body?: unknown;
  /** Skip the Authorization header for this call. */
  anonymous?: boolean;
}

function errorMessage(body: unknown): string | undefined {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    if (typeof b.message === "string") return b.message;
    if (typeof b.error === "string") return b.error;
  }
  return typeof body === "string" && body ? body : undefined;
}

export async function api<T = unknown>(path: string, init: ApiRequestInit = {}): Promise<T> {
  const { body, anonymous, headers: initHeaders, ...rest } = init;
  const headers = new Headers(initHeaders);

  let payload: BodyInit | undefined;
  if (body === undefined || body === null) {
    payload = undefined;
  } else if (typeof body === "string" || body instanceof FormData || body instanceof Blob) {
    payload = body;
  } else {
    payload = JSON.stringify(body);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
  }

  if (!anonymous && tokenGetter && !headers.has("authorization")) {
    const token = await tokenGetter();
    if (token) headers.set("authorization", `Bearer ${token}`);
  }

  const res = await fetch(path, { ...rest, headers, body: payload });
  const text = await res.text();
  let parsed: unknown = text;
  if (text && res.headers.get("content-type")?.includes("application/json")) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!res.ok) throw new ApiError(res.status, parsed, errorMessage(parsed));
  return (text ? parsed : undefined) as T;
}

api.get = <T = unknown>(path: string, init?: ApiRequestInit) => api<T>(path, { ...init, method: "GET" });
api.post = <T = unknown>(path: string, body?: unknown, init?: ApiRequestInit) =>
  api<T>(path, { ...init, method: "POST", body });
