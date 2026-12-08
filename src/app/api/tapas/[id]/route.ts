// Las tapas subidas a mano (`covers`). Sólo las ve su dueño; como no cambian nunca (una tapa nueva
// es otra fila), el browser las guarda para siempre y el 3D no las vuelve a pedir.
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { db } from "@/lib/db";
import { covers } from "@/lib/db/schema";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = (await auth())?.user?.id;
  if (!userId) return new NextResponse(null, { status: 401 });
  if (!UUID.test(id)) return new NextResponse(null, { status: 404 });
  const [cover] = await db
    .select({ contentType: covers.contentType, data: covers.data })
    .from(covers)
    .where(and(eq(covers.id, id), eq(covers.userId, userId)))
    .limit(1);
  if (!cover) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(cover.data), {
    headers: {
      "Content-Type": cover.contentType,
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
