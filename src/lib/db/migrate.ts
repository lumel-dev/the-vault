import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db } from "./index";
import { retryWhileUnavailable } from "./retry";

/**
 * Aplica las migraciones de `drizzle/` que falten. Corre al arrancar el server en producción
 * (`src/instrumentation.ts`) y en los tests; en desarrollo, `pnpm db:migrate`.
 *
 * Si la base todavía no atiende (el VPS se reinició y Postgres levanta después que la app), se
 * reintenta durante un minuto en vez de fallar al primer intento.
 */
export async function runMigrations() {
  await retryWhileUnavailable(
    () => migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") }),
    {
      onRetry: (error, attempt, delayMs) =>
        console.warn(
          `[migraciones] la base no responde (intento ${attempt}), reintento en ${(delayMs / 1000).toFixed(1)} s:`,
          error instanceof Error ? (error.cause ?? error.message) : error,
        ),
    },
  );
}
