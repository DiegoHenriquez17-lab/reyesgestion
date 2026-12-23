import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { rangoPagina, REGISTROS_POR_PAGINA } from "@/lib/paginacion";
import { z } from "zod";
import { db, type DbOTx } from "@/server/db";
import { recordatorios } from "@/server/db/schema";
import { auditar, type Contexto } from "@/server/auditoria";
import { ErrorNegocio } from "@/server/errores";
import { esFechaIso } from "@/lib/fechas";

const esquema = z.object({
  titulo: z.string().trim().min(2, "Escribe el recordatorio").max(200),
  detalle: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => v || null),
  fecha: z.string().refine(esFechaIso, "Fecha inválida"),
  entidadTipo: z.string().optional().nullable(),
  entidadId: z.coerce.number().int().positive().optional().nullable(),
});

export async function crearRecordatorio(ctx: Contexto, entrada: unknown, tx: DbOTx = db): Promise<typeof recordatorios.$inferSelect> {
  if (tx === db) return db.transaction(t => crearRecordatorio(ctx, entrada, t));
  const d = esquema.parse(entrada);
  const [r] = await tx.insert(recordatorios)
    .values({ ...d, entidadTipo: d.entidadTipo ?? null, entidadId: d.entidadId ?? null, creadoPor: ctx.usuarioId })
    .returning();
  await auditar(tx, ctx, { accion: "crear", entidad: "recordatorio", entidadId: r.id, resumen: r.titulo, despues: r });
  return r;
}

export const reasignacionPendiente = and(eq(recordatorios.entidadTipo, "reasignacion"), eq(recordatorios.estado, "pendiente"));

export async function cerrarReasignaciones(tx: DbOTx, ctx: Contexto, id: number, estado: "hecho" | "cancelado") {
  const resueltos = await tx.update(recordatorios).set({ estado, completadoEn: new Date() })
    .where(and(reasignacionPendiente, eq(recordatorios.entidadId, id))).returning();
  for (const r of resueltos) {
    await auditar(tx, ctx, { accion: `recordatorio_${estado}`, entidad: "recordatorio", entidadId: r.id,
      resumen: r.titulo, antes: { estado: "pendiente" }, despues: { estado } });
  }
}

export async function cambiarEstadoRecordatorio(ctx: Contexto, id: number, estado: "hecho" | "cancelado" | "pendiente") {
  return db.transaction(async (tx) => {
    const [antes] = await tx.select().from(recordatorios).where(eq(recordatorios.id, id));
    if (!antes) throw new ErrorNegocio("El recordatorio no existe.");
    const [r] = await tx
      .update(recordatorios)
      .set({ estado, completadoEn: estado === "pendiente" ? null : new Date() })
      .where(eq(recordatorios.id, id))
      .returning();
    await auditar(tx, ctx, { accion: `recordatorio_${estado}`, entidad: "recordatorio", entidadId: id, resumen: r.titulo, antes, despues: r });
  });
}

export async function listarRecordatorios(soloPendientes = true, pagina?: string) {
  const condicion = soloPendientes ? eq(recordatorios.estado, "pendiente") : undefined;
  const rango = rangoPagina(await db.$count(recordatorios, condicion), pagina);
  const filas = await db.select().from(recordatorios).where(condicion)
    .orderBy(asc(recordatorios.fecha), asc(recordatorios.id)).limit(REGISTROS_POR_PAGINA).offset(rango.desde);
  return { filas, rango };
}
