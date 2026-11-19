import type { ApiEnvelope, PlayerProfile } from "@clash/shared";
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
  ) {
    super(message);
  }
}
let csrf = "";
let refreshPromise: Promise<void> | undefined;
export const setCsrf = (value: string) => {
  csrf = value;
};
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const signal = init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000);
  const safe = ["GET", "HEAD"].includes((init.method ?? "GET").toUpperCase());
  let response: Response | undefined;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      response = await fetch(`/api/v1${path}`, {
        ...init,
        credentials: "same-origin",
        signal,
        headers: {
          ...(init.body ? { "Content-Type": "application/json" } : {}),
          ...(init.method && init.method !== "GET" ? { "X-CSRF-Token": csrf } : {}),
          ...init.headers,
        },
      });
      if (!safe || ![500, 502, 503, 504].includes(response.status) || attempt === 5) break;
      await response.body?.cancel();
    } catch (error) {
      if (!safe || signal.aborted || attempt === 5) throw error;
    }
    await new Promise<void>((resolve, reject) => {
      const abort = () => { clearTimeout(timer); reject(signal.reason); };
      const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, Math.min(2000, 250 * 2 ** attempt));
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
  }
  if (!response) throw new ApiError("The game server is restarting. Try again shortly.", 503, "SERVER_UNAVAILABLE");
  const body = await response.json().catch(() => null);
  if (!body) throw new ApiError("The game server is temporarily unavailable. Try again shortly.", response.status, "SERVER_UNAVAILABLE");
  if (!response.ok)
    throw new ApiError(
      body.error?.message ?? "Request failed.",
      response.status,
      body.error?.code ?? "REQUEST_FAILED",
    );
  return (body as ApiEnvelope<T>).data;
}
export async function loadCsrf() {
  const result = await request<{ csrf: string }>("/auth/csrf");
  setCsrf(result.csrf);
}
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await request<T>(path, init);
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 401 &&
      !path.startsWith("/auth/")
    ) {
      if (!refreshPromise)
        refreshPromise = request("/auth/refresh", { method: "POST" })
          .then(() => {})
          .finally(() => {
            refreshPromise = undefined;
          });
      await refreshPromise;
      return request<T>(path, init);
    }
    throw error;
  }
}
export type AuthResult = { profile: PlayerProfile; csrf: string };
export const errorMessage = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "Cannot reach the game server. Check your connection and try again.";
