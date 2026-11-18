import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
const config = readConfig(process.env);
const { app, multiplayer } = buildApp(config);
try {
  await multiplayer.start();
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (error) {
  app.log.error(
    {
      code:
        error && typeof error === "object" && "code" in error
          ? error.code
          : "STARTUP_ERROR",
      port: config.PORT,
    },
    "Server startup failed. Check configuration, database and port.",
  );
  process.exitCode = 1;
  await app.close();
}
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, async () => {
    await app.close();
    process.exit(0);
  });
