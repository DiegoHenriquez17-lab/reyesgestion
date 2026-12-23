import "server-only";
import { and, asc, eq, exists, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type DbOTx } from "@/server/db";
import { alumnos, buses, personas, recordatorios, servicios } from "@/server/db/schema";
import { bloquearCobranza, type Contexto } from "@/server/auditoria";
import { ErrorNegocio } from "@/server/errores";
import { hoy } from "@/server/fechas";
import { nombreCompleto } from "@/lib/formato";
import { periodoDeReserva } from "@/lib/reservas";
import { actualizarAlumno, ocupaAsientoEn } from "./alumnos";
import { cerrarReasignaciones, crearRecordatorio, reasignacionPendiente } from "./recordatorios";

function asignados(busId: number, periodo: string) {
  return and(eq(alumnos.busId, busId), isNull(alumnos.eliminadoEn), isNull(personas.eliminadoEn),
    isNull(buses.eliminadoEn), ocupaAsientoEn(periodo));
}

export async function listaTurnos(busId: number, periodo: string) {
  const pendiente = exists(db.select({ id: recordatorios.id }).from(recordatorios)
    .where(and(reasignacionPendiente, eq(recordatorios.entidadId, alumnos.id))));
  const filas = await db.select({
    id: alumnos.id, nombres: personas.nombres, apellidos: personas.apellidos,
    servicioId: alumnos.servicioId, servicio: servicios.nombre,
    pendiente: sql<boolean>`${pendiente}`,
  }).from(alumnos)
    .innerJoin(personas, eq(alumnos.personaId, personas.id))
    .innerJoin(buses, eq(alumnos.busId, buses.id))
    .leftJoin(servicios, eq(alumnos.servicioId, servicios.id))
    .where(asignados(busId, periodo))
    .orderBy(asc(personas.apellidos), asc(personas.nombres), asc(alumnos.id));
  return filas.map(a => ({ id: a.id, nombre: nombreCompleto(a), servicioId: a.servicioId,
    servicio: a.servicio ?? "Sin recorrido", pendiente: a.pendiente }));
}

const id = z.number().int().positive().max(2147483647);
const origen = z.object({ busId: id, alumnoId: id, servicioId: id.nullable(), periodo: z.string() });
const cambio = z.object({ busId: id, servicioId: id.nullable() });

export async function gestionarTurno(ctx: Contexto, entrada: unknown, tx: DbOTx = db): Promise<string> {
  const op = origen.extend({ accion: z.enum(["marcar", "resolver", "mover"]), destino: cambio.optional() }).parse(entrada);
  if (tx === db) return db.transaction(t => gestionarTurno(ctx, op, t));
  await bloquearCobranza(tx);
  const fecha = hoy();
  const [a] = await tx.select({ nombres: personas.nombres, apellidos: personas.apellidos,
    numero: buses.numero, servicioId: alumnos.servicioId }).from(alumnos)
    .innerJoin(personas, eq(alumnos.personaId, personas.id))
    .innerJoin(buses, eq(alumnos.busId, buses.id))
    .where(and(eq(alumnos.id, op.alumnoId), asignados(op.busId, periodoDeReserva(fecha))))
    .for("update", { of: alumnos });
  if (!a || op.periodo !== periodoDeReserva(fecha) || a.servicioId !== op.servicioId) {
    throw new ErrorNegocio("La asignación cambió. Recarga la nómina antes de continuar.");
  }
  const nombre = nombreCompleto(a);
  if (op.accion === "marcar") {
    const [previo] = await tx.select({ id: recordatorios.id }).from(recordatorios)
      .where(and(reasignacionPendiente, eq(recordatorios.entidadId, op.alumnoId)));
    if (!previo) await crearRecordatorio(ctx, {
      titulo: `Revisar turno · Bus ${a.numero} · ${nombre}`.slice(0, 200),
      detalle: "En Buses, abre Revisar turnos y reasignar. El alumno mantiene su cupo hasta que confirmes un cambio.",
      fecha, entidadTipo: "reasignacion", entidadId: op.alumnoId,
    }, tx);
    return `${nombre} quedó pendiente de reasignación y conserva su cupo.`;
  }
  if (op.accion === "resolver") {
    await cerrarReasignaciones(tx, ctx, op.alumnoId, "hecho");
    return `Revisión de ${nombre} completada sin cambiar el bus ni el recorrido.`;
  }
  const d = op.destino;
  if (!d || (op.busId === d.busId && op.servicioId === d.servicioId))
    throw new ErrorNegocio("Elige otro bus o recorrido.");
  const [bus] = await tx.select({ numero: buses.numero }).from(buses)
    .where(and(eq(buses.id, d.busId), isNull(buses.eliminadoEn), eq(buses.activo, true))).for("share");
  if (!bus) throw new ErrorNegocio("El bus de destino ya no está activo.");
  if (d.servicioId && d.servicioId !== op.servicioId) {
    const [servicio] = await tx.select({ id: servicios.id }).from(servicios)
      .where(and(eq(servicios.id, d.servicioId), isNull(servicios.eliminadoEn), eq(servicios.activo, true))).for("share");
    if (!servicio) throw new ErrorNegocio("El recorrido ya no está activo.");
  }
  await actualizarAlumno(ctx, op.alumnoId, d, `Reasignación desde bus ${a.numero} al bus ${bus.numero}`, tx);
  return `Asignación actualizada. ${nombre} queda en el bus ${bus.numero}.`;
}
