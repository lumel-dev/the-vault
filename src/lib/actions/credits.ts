"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { requireUserId } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { tmdbCredits as creditsTable } from "@/lib/db/schema";
import { tmdbCredits, tmdbEnabled } from "@/lib/tmdb";

const BATCH = 12;

/**
 * Completa el elenco (y en las series, la creación) de lo que se cargó desde TMDB antes de que se
 * guardaran, para que "¿Lo tengo?" encuentre algo por actor. De a tandas, como
 * `refreshSeriesSeasons`: la app la llama al abrir y mientras `remaining` sea mayor que cero.
 *
 * Lo consultado queda en `tmdb_credits` (catálogo, sirve para todos los usuarios) y se copia a los
 * atributos de cada objeto sólo si el objeto no lo tiene: lo cargado a mano no se pisa.
 */
export async function completeCredits(): Promise<ActionResult<{ done: number; remaining: number }>> {
  const userId = await requireUserId();
  if (!tmdbEnabled()) return { ok: true, data: { done: 0, remaining: 0 } };

  const pending = async () => {
    const { rows } = await db.execute<{ external_id: string; known: boolean }>(sql`
      select distinct i.external_id, (c.external_id is not null) as known
      from items i
      left join tmdb_credits c on c.external_id = i.external_id
      where i.user_id = ${userId}
        and i.external_source = 'tmdb'
        and i.external_id ~ '^(movie|tv):[0-9]+$'
        and i.type in ('movie', 'series')
        and (
          c.external_id is null
          or (c.cast is not null and not (i.attributes ? 'cast'))
          or (i.type = 'series' and c.creator is not null and not (i.attributes ? 'creator'))
        )
    `);
    return rows;
  };

  const batch = (await pending()).slice(0, BATCH);
  let done = 0;
  for (const row of batch) {
    const externalId = row.external_id;
    if (!row.known) {
      try {
        const found = await tmdbCredits(externalId);
        const values = { cast: found.cast, creator: found.creator, checkedAt: new Date() };
        await db.insert(creditsTable).values({ externalId, ...values }).onConflictDoUpdate({ target: creditsTable.externalId, set: values });
      } catch (error) {
        // TMDB caído o el título ya no existe: se reintenta en la próxima apertura, no en esta.
        console.error("[tmdb] elenco de", externalId, error);
        continue;
      }
    }
    await db.execute(sql`
      update items i
      set attributes = i.attributes || jsonb_strip_nulls(jsonb_build_object(
        'cast', case when i.attributes ? 'cast' then null else c.cast end,
        'creator', case when i.type = 'series' and not (i.attributes ? 'creator') then c.creator end
      ))
      from tmdb_credits c
      where c.external_id = i.external_id
        and i.user_id = ${userId}
        and i.external_id = ${externalId}
    `);
    done++;
  }
  if (done) revalidatePath("/");
  return { ok: true, data: { done, remaining: (await pending()).length } };
}
