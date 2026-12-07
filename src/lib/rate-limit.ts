/**
 * Rate limit en memoria, por proceso.
 *
 * Alcanza para lo que se usa —frenar fuerza bruta contra el login— y no vale la pena meter
 * Redis por esto. La limitación a tener presente: con varias instancias de la app, cada una
 * lleva su propio contador, así que el límite efectivo se multiplica por la cantidad de
 * instancias. Si algún día hay que apretarlo de verdad, esto se reemplaza por un contador en
 * la base o en un Redis, y la interfaz no cambia.
 */
type Entrada = { intentos: number; expiraEn: number };

const contadores = new Map<string, Entrada>();

/** Limpieza perezosa: se barre en cada consulta, no hay timer corriendo de fondo. */
function purgarVencidos(ahora: number) {
  for (const [clave, entrada] of contadores) {
    if (entrada.expiraEn <= ahora) contadores.delete(clave);
  }
}

export function rateLimit(
  clave: string,
  { limit, windowMs }: { limit: number; windowMs: number },
): { allowed: boolean; restantes: number } {
  const ahora = Date.now();
  purgarVencidos(ahora);

  const entrada = contadores.get(clave);

  if (!entrada || entrada.expiraEn <= ahora) {
    contadores.set(clave, { intentos: 1, expiraEn: ahora + windowMs });
    return { allowed: true, restantes: limit - 1 };
  }

  entrada.intentos += 1;
  return { allowed: entrada.intentos <= limit, restantes: Math.max(0, limit - entrada.intentos) };
}

/** Se llama después de un login exitoso: quien se equivocó y después acertó no queda castigado. */
export function resetRateLimit(clave: string) {
  contadores.delete(clave);
}
