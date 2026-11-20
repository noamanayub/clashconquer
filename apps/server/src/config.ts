import { z } from "zod";
const configSchema = z.object({
  DATABASE_URL: z.url(),
  JWT_SECRET: z.string().min(32),
  APP_ORIGIN: z.url(),
  HOST: z.string().default("127.0.0.1"),
  TRUST_LOOPBACK_PROXY: z.enum(["0", "1"]).default("0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3101),
  GAME_PORT: z.coerce.number().int().min(1).max(65535).default(3102),
  PUBLIC_SHARD_CAPACITY: z.coerce.number().int().min(2).max(100).default(10),
  REALM_MAX_SESSIONS: z.coerce.number().int().min(2).max(10000).default(250),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
});
export type Config = z.infer<typeof configSchema>;
export function readConfig(input: NodeJS.ProcessEnv): Config {
  const parsed = configSchema.safeParse(input);
  if (!parsed.success)
    throw new Error(
      `Invalid server configuration: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`,
    );
  if (new URL(parsed.data.APP_ORIGIN).origin !== parsed.data.APP_ORIGIN)
    throw new Error(
      "APP_ORIGIN must be an exact origin, without a trailing slash.",
    );
  if (!/^postgres(ql)?:/.test(parsed.data.DATABASE_URL))
    throw new Error("DATABASE_URL must be PostgreSQL.");
  if (
    parsed.data.NODE_ENV === "production" &&
    !parsed.data.APP_ORIGIN.startsWith("https://")
  )
    throw new Error("Production requires an HTTPS APP_ORIGIN.");
  return parsed.data;
}
