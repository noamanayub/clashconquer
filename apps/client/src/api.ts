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
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    credentials: "same-origin",
    signal: init.signal ?? AbortSignal.timeout(12000),
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.method && init.method !== "GET" ? { "X-CSRF-Token": csrf } : {}),
      ...init.headers,
    },
  });
  const body = await response.json();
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
