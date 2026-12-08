import "server-only";

import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { covers } from "@/lib/db/schema";

/**
 * Borra una tapa subida a mano que ya no usa nadie (el objeto se borró o cambió de tapa). No es
 * una server action a propósito: recibe el usuario, y eso nunca puede venir del browser.
 */
export async function dropUploadedCover(userId: string, source: string | null | undefined, ref: string | null | undefined): Promise<void> {
  if (source !== "upload" || !ref) return;
  await db.delete(covers).where(and(eq(covers.id, ref), eq(covers.userId, userId)));
}
