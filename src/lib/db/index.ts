import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { urlBaseDeDatos } from "../entorno";
import * as schema from "./schema";

// Reutiliza el pool entre hot-reloads de dev (evita fugas de conexiones).
const globalForDb = globalThis as unknown as { pgClient?: Pool };

function crearPool(): Pool {
  const pool = new Pool({
    connectionString: urlBaseDeDatos()!,
    max: 10,
    idleTimeoutMillis: 20_000,
    maxLifetimeSeconds: 60 * 30,
    connectionTimeoutMillis: 30_000,
    // Deja terminar a los tests y scripts que no cierran el pool. Al server no lo afecta.
    allowExitOnIdle: true,
  });
  // Si Postgres corta una conexión inactiva, el pool emite `error`: sin este listener se cae el
  // proceso. El pool ya la descarta solo y abre otra en la próxima consulta.
  pool.on("error", (error) => console.error("[db] se cortó una conexión inactiva:", error.message));
  return pool;
}

const pool = globalForDb.pgClient ?? crearPool();
if (process.env.NODE_ENV !== "production") globalForDb.pgClient = pool;

export const db = drizzle(pool, { schema });
