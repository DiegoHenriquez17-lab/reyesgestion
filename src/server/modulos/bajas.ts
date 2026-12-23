import "server-only";
import { cerrarReasignaciones } from "./recordatorios";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, type DbOTx } from "@/server/db";
import { alumnos, personas } from "@/server/db/schema";
import { auditar, bloquearCobranza, type Contexto } from "@/server/auditoria";
import { ErrorNegocio } from "@/server/errores";

// Los documentos y recordatorios usan referencias polimórficas sin clave foránea.
export async function tieneHistorialAlumno(id: number, tx: DbOTx = db) {
  const [r] = await tx.execute<{ protegida: boolean }>(sql`select
 exists(select from mensualidades where alumno_id=${id}) or
 exists(select from pagos where alumno_id=${id}) or
 exists(select from devoluciones where alumno_id=${id}) or
 exists(select from acuerdos_reserva where alumno_id=${id}) or
 exists(select from documentos where entidad_tipo='alumno' and entidad_id=${id}) or
 exists(select from recordatorios where entidad_tipo='alumno' and entidad_id=${id}) protegida`);
  return r.protegida;
}

async function borrarSiLibre(tx: DbOTx, id: number) {
  const [r] = await tx.execute<{ usada: boolean }>(sql`select
 exists(select from alumnos where persona_id=${id}) or
 exists(select from alumno_responsables where persona_id=${id}) or
 exists(select from pagos where pagador_id=${id}) or
 exists(select from devoluciones where persona_id=${id}) or
 exists(select from conductores where persona_id=${id}) or
 exists(select from cotizaciones where cliente_id=${id}) or
 exists(select from contratos where cliente_id=${id}) or
 exists(select from viajes where cliente_id=${id}) or
 exists(select from documentos where entidad_tipo='persona' and entidad_id=${id}) or
 exists(select from recordatorios where entidad_tipo='persona' and entidad_id=${id}) usada`);
  if (r.usada) return false;
  const [borrada] = await tx
    .delete(personas)
    .where(and(eq(personas.id, id), isNull(personas.eliminadoEn)))
    .returning({ id: personas.id });
  return Boolean(borrada);
}

export async function eliminarPersonaLibre(ctx: Contexto, id: number, motivo: string) {
  if (motivo.trim().length < 3) throw new ErrorNegocio("Escribe el motivo.");
  return db.transaction(async (tx) => {
    await bloquearCobranza(tx);
    const [p] = await tx
      .select({ id: personas.id })
      .from(personas)
      .where(and(eq(personas.id, id), isNull(personas.eliminadoEn)))
      .for("update");
    if (!p || !(await borrarSiLibre(tx, id)))
      throw new ErrorNegocio("Esta persona tiene vínculos o historial protegido. Se conservó el registro.");
    await auditar(tx, ctx, {
      accion: "eliminar",
      entidad: "persona",
      entidadId: id,
      resumen: "Persona sin vínculos eliminada",
      motivo,
    });
  });
}

export async function eliminarFichaAlumno(ctx: Contexto, id: number, motivo: string, modo: string, revision: string) {
  if (motivo.trim().length < 3) throw new ErrorNegocio("Indica el motivo.");
  if (modo !== "eliminar" && modo !== "archivar") throw new ErrorNegocio("Confirma la operación.");
  return db.transaction(async (tx) => {
    await bloquearCobranza(tx);
    const [a] = await tx
      .select()
      .from(alumnos)
      .where(and(eq(alumnos.id, id), isNull(alumnos.eliminadoEn)))
      .for("update");
    if (!a || revision !== a.actualizadoEn.toISOString())
      throw new ErrorNegocio("La ficha cambió. Vuelve a abrirla antes de continuar.");
    await tx.select({ id: personas.id }).from(personas).where(eq(personas.id, a.personaId)).for("update");
    const protegida = await tieneHistorialAlumno(id, tx);
    if (protegida !== (modo === "archivar"))
      throw new ErrorNegocio("El historial cambió. Vuelve a abrir la ficha y revisa la operación.");
    await cerrarReasignaciones(tx, ctx, id, "cancelado");
    if (protegida) {
      await tx.update(alumnos).set({ eliminadoEn: new Date() }).where(eq(alumnos.id, id));
    } else {
      // Solo caen los vínculos de esta matrícula. Los apoderados se conservan.
      await tx.delete(alumnos).where(eq(alumnos.id, id));
      await borrarSiLibre(tx, a.personaId);
    }
    await auditar(tx, ctx, {
      accion: modo,
      entidad: "alumno",
      entidadId: id,
      resumen: protegida ? "Ficha archivada con historial" : "Ficha sin historial eliminada",
      motivo,
    });
    return modo;
  });
}
