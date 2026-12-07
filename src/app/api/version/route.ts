import { readFileSync } from 'node:fs';
import path from 'node:path';

export const dynamic = 'force-dynamic';

let version: string | null | undefined;

/**
 * La versión que está corriendo: el id del build de Next (`.next/BUILD_ID`), leído del disco y no de
 * una variable inlineada, así no depende de que el build reciba una. La mira `AvisoVersionNueva`:
 * si cambió, hubo un deploy y la pestaña abierta tiene el código viejo. En `next dev` no hay build y
 * vale `null`.
 */
export function GET() {
  if (version === undefined) {
    try {
      version =
        process.env.NODE_ENV === 'production'
          ? readFileSync(path.join(process.cwd(), '.next', 'BUILD_ID'), 'utf8').trim() || null
          : null;
    } catch {
      version = null;
    }
  }
  return Response.json({ version }, { headers: { 'Cache-Control': 'no-store' } });
}
