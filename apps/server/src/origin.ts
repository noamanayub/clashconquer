export function isAllowedOrigin(
  origin: string | undefined,
  configuredOrigin: string,
  isProduction: boolean,
): boolean {
  if (!origin) return !isProduction;
  if (origin === configuredOrigin) return true;
  if (isProduction) return false;
  try {
    const url = new URL(origin);
    const host = url.hostname;
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "[::1]" ||
      host === "::1" ||
      host.endsWith(".localhost") ||
      /^192\.168\.\d+\.\d+$/.test(host) ||
      /^10\.\d+\.\d+\.\d+$/.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host)
    );
  } catch {
    return false;
  }
}
