"use server";

import type { ActionResult } from "@/lib/action-result";
import { requireUserId } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { covers } from "@/lib/db/schema";
import { messages } from "@/lib/i18n";
import { getUserLocale } from "@/lib/i18n/server";

/**
 * El browser la achica antes de subirla (unas decenas de KB); 10 MB es el techo, el mismo que
 * `serverActions.bodySizeLimit` en `next.config.ts`.
 */
const MAX_BYTES = 10 * 1024 * 1024;

/** Qué es la imagen según sus primeros bytes: el `type` que manda el browser no se cree. */
function sniff(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/**
 * Sube la tapa de algo que no está en ningún catálogo (o una foto propia). Devuelve el id que va
 * en `cover_ref` con `cover_source = "upload"`. Necesita señal: sin ella el formulario lo avisa y
 * el objeto se puede cargar igual, sin tapa.
 */
export async function uploadCoverAction(form: FormData): Promise<ActionResult<{ id: string }>> {
  const userId = await requireUserId();
  const t = messages[await getUserLocale(userId)];
  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0 || file.size > MAX_BYTES) return { ok: false, error: t.errors.coverTooBig };
  const data = Buffer.from(await file.arrayBuffer());
  const contentType = sniff(data);
  if (!contentType) return { ok: false, error: t.errors.coverFormat };
  const [row] = await db.insert(covers).values({ userId, contentType, data }).returning({ id: covers.id });
  return { ok: true, data: { id: row.id } };
}
