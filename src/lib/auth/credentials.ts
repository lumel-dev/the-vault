import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { rateLimit, resetRateLimit } from "@/lib/rate-limit";
import { verifyPassword } from "./password";

/**
 * El `authorize` del login. Vive fuera de `auth.ts` para que los tests de integración lo llamen
 * contra Postgres: ese archivo lo simulan (`tests/integration/base.ts`).
 */

/**
 * 5 intentos por cuenta cada 15 minutos. Por email y no por IP: la IP real depende de confiar en
 * cabeceras del proxy, y lo que se protege es la cuenta. Un login correcto limpia sólo el
 * contador de esa cuenta.
 */
export const LOGIN_LIMIT = { limit: 5, windowMs: 15 * 60_000 };

const credentialsSchema = z.object({
  email: z.email().transform((v) => v.toLowerCase()),
  password: z.string().min(1),
});

/**
 * Devuelve null en todos los rechazos —no existe, contraseña incorrecta, demasiados intentos— sin
 * distinguirlos: decir cuál fue le confirma a quien prueba emails cuáles son cuentas reales.
 */
export async function autorizarCredenciales(credentials: unknown) {
  const parsed = credentialsSchema.safeParse(credentials);
  if (!parsed.success) return null;

  // Antes de buscar la cuenta: frena igual exista o no, y no gasta un scrypt por intento de más.
  const clave = `login:${parsed.data.email}`;
  if (!rateLimit(clave, LOGIN_LIMIT).allowed) {
    console.warn(`[auth] rate limit alcanzado para "${parsed.data.email}"`);
    return null;
  }

  const [user] = await db.select().from(users).where(eq(users.email, parsed.data.email)).limit(1);
  if (!user) return null;
  const valid = await verifyPassword(parsed.data.password, user.passwordHash, user.passwordSalt);
  if (!valid) return null;

  resetRateLimit(clave);
  return { id: user.id, name: user.name, email: user.email };
}
