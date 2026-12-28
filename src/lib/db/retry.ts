/**
 * Códigos de un Postgres que todavía no atiende: no levantó (`ECONNREFUSED`), su nombre todavía
 * no está en la red de Docker (`ENOTFOUND`, `EAI_AGAIN`), no contesta (`ETIMEDOUT`) o está
 * arrancando (`57P03`, "the database system is starting up").
 */
const CONNECTION_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "57P03",
]);

/** Lo que tira `pg`, sin código, si vence la espera o la base corta la conexión antes de atender. */
const CONNECTION_MESSAGES = /^(timeout exceeded when trying to connect|Connection terminated)/;

/**
 * Si el error es porque la base no está disponible (y no, por ejemplo, una migración con SQL
 * inválido). Drizzle envuelve el error del driver en `cause`, y con IPv4 + IPv6 el driver tira un
 * `AggregateError` con uno por dirección: se revisa toda la cadena.
 */
export function isConnectionError(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const { code, cause, errors } = error as { code?: unknown; cause?: unknown; errors?: unknown };
  if (typeof code === "string" && CONNECTION_CODES.has(code)) return true;
  if (error instanceof Error && CONNECTION_MESSAGES.test(error.message)) return true;
  if (Array.isArray(errors) && errors.some((e) => isConnectionError(e, depth + 1))) return true;
  return isConnectionError(cause, depth + 1);
}

type RetryOptions = {
  /** Cuánto se sigue probando en total antes de rendirse. */
  timeoutMs?: number;
  /** La primera espera; cada una dobla la anterior hasta `maxDelayMs`. */
  initialDelayMs?: number;
  maxDelayMs?: number;
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

/**
 * Corre `fn` y, mientras falle porque la base no está disponible, la reintenta con esperas
 * crecientes hasta `timeoutMs`. Cualquier otro error sale enseguida: reintentar una migración rota
 * no la arregla.
 */
export async function retryWhileUnavailable<T>(
  fn: () => Promise<T>,
  {
    timeoutMs = 60_000,
    initialDelayMs = 1_000,
    maxDelayMs = 10_000,
    onRetry,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = Date.now,
  }: RetryOptions = {},
): Promise<T> {
  const deadline = now() + timeoutMs;
  let delay = initialDelayMs;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const wait = Math.min(delay, deadline - now());
      if (!isConnectionError(error) || wait <= 0) throw error;
      onRetry?.(error, attempt, wait);
      await sleep(wait);
      delay = Math.min(delay * 2, maxDelayMs);
    }
  }
}
