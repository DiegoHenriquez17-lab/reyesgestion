import "server-only";
import { hoy } from "@/server/fechas";
import { and, eq, isNull, ne } from "drizzle-orm";
import { db, type DbOTx } from "@/server/db";
import { acuerdosReserva as acuerdos, alumnos, devoluciones, mensualidades, pagoAplicaciones, pagos } from "@/server/db/schema";
import { auditar, bloquearCobranza, exigirMotivoSiCerrado, type Contexto } from "@/server/auditoria";
import { ErrorNegocio } from "@/server/errores";
import { esFechaIso, inicioDeMes } from "@/lib/fechas";
import { esquemaPago } from "@/lib/validaciones";
import { recalcularMensualidad } from "./mensualidades";
import { estadoAlumnoEn } from "./alumnos";
import { pagosSimilares } from "./pagos";

export async function datosReserva(alumnoId: number, periodo: string, tx: DbOTx = db) {
  const [[pago], [acuerdo]] = await Promise.all([
    tx.select().from(pagos).where(and(eq(pagos.alumnoId, alumnoId), eq(pagos.reservaPeriodo, periodo), isNull(pagos.anuladoEn))),
    tx.select().from(acuerdos).where(and(eq(acuerdos.alumnoId, alumnoId), eq(acuerdos.periodo, periodo))),
  ]);
  return { pago, acuerdo, revision: [pago?.id, pago?.actualizadoEn.getTime(), acuerdo?.id, acuerdo?.actualizadoEn.getTime()].join("/") };
}

export async function revisarReserva(tx: DbOTx, alumnoId: number, periodo: string, revision: string) {
  await bloquearCobranza(tx);
  const actual = await datosReserva(alumnoId, periodo, tx);
  if (actual.revision !== revision) throw new ErrorNegocio("La reserva cambió. Actualiza la ficha antes de guardar.");
  const [alumno] = await tx.select({ id: alumnos.id }).from(alumnos).where(and(eq(alumnos.id, alumnoId), isNull(alumnos.eliminadoEn), eq(estadoAlumnoEn(periodo), "activo")));
  if (!alumno) throw new ErrorNegocio("El alumno debe estar vigente para marzo.");
  return actual;
}

type Pago = typeof pagos.$inferSelect;

async function cuotaDeReserva(tx: DbOTx, pago: Pago) {
  const filas = await tx.select({ cuota: mensualidades, aplicacion: pagoAplicaciones }).from(pagoAplicaciones)
    .innerJoin(mensualidades, eq(mensualidades.id, pagoAplicaciones.mensualidadId)).where(eq(pagoAplicaciones.pagoId, pago.id));
  const [fila] = filas;
  if (filas.length !== 1 || fila.cuota.periodo !== pago.reservaPeriodo || fila.cuota.alumnoId !== pago.alumnoId ||
      fila.aplicacion.monto !== pago.monto || !["pendiente", "parcial", "pagada"].includes(fila.cuota.estado)) {
    throw new ErrorNegocio("Revisa la aplicación original de este pago antes de modificarlo.");
  }
  const [devolucion] = await tx.select({ id: devoluciones.id }).from(devoluciones)
    .where(and(eq(devoluciones.pagoId, pago.id), ne(devoluciones.estado, "anulada"))).limit(1);
  if (devolucion) throw new ErrorNegocio("Hay una devolución asociada. Revisa el pago antes de modificar la reserva.");
  return fila;
}

export async function editarAbono(tx: DbOTx, ctx: Contexto, pago: Pago, datos: unknown, motivo: string) {
  const d = esquemaPago.parse(datos);
  if (d.fechaPago > hoy()) throw new ErrorNegocio("El pago tiene fecha futura. Usa una reserva programada hasta recibir el dinero.");
  if (!motivo.trim()) throw new ErrorNegocio("Indica el motivo de la corrección.");
  const { cuota, aplicacion } = await cuotaDeReserva(tx, pago);
  if (d.monto > cuota.monto - cuota.montoPagado + aplicacion.monto) throw new ErrorNegocio("El abono supera el saldo disponible de marzo.");
  const cerrado = await exigirMotivoSiCerrado(tx, [cuota.periodo, inicioDeMes(pago.fechaPago), inicioDeMes(d.fechaPago)], motivo);
  if (d.numeroOperacion && (await pagosSimilares(d, pago.id, tx)).some(p => p.numeroOperacion === d.numeroOperacion)) throw new ErrorNegocio("El número de operación ya está registrado.");
  await tx.update(pagoAplicaciones).set({ monto: d.monto }).where(eq(pagoAplicaciones.id, aplicacion.id));
  const [nuevo] = await tx.update(pagos).set({ monto: d.monto, montoAplicado: d.monto, fechaPago: d.fechaPago, medio: d.medio,
    nombreOrigen: d.nombreOrigen, numeroOperacion: d.numeroOperacion, observaciones: d.observaciones }).where(eq(pagos.id, pago.id)).returning();
  await recalcularMensualidad(tx, cuota.id);
  await auditar(tx, ctx, { accion: "editar_reserva", entidad: "pago", entidadId: pago.id, antes: pago, despues: nuevo, periodoCerrado: cerrado, motivo });
  return nuevo;
}

export async function programarReserva(tx: DbOTx, ctx: Contexto, alumnoId: number, periodo: string,
  actual: Awaited<ReturnType<typeof datosReserva>>, datos: { fecha: string; monto: number; observaciones: string; motivo: string }) {
  if (!esFechaIso(datos.fecha) || !Number.isSafeInteger(datos.monto) || datos.monto <= 0 || datos.monto > 2147483647) throw new ErrorNegocio("Indica la fecha acordada y un monto en pesos.");
  const p = actual.pago;
  if (p) {
    if (!datos.motivo.trim()) throw new ErrorNegocio("Indica por qué este abono todavía no se recibió.");
    const { cuota } = await cuotaDeReserva(tx, p);
    const cerrado = await exigirMotivoSiCerrado(tx, [periodo, inicioDeMes(p.fechaPago)], datos.motivo);
    const [anulado] = await tx.update(pagos).set({ anuladoEn: new Date(), motivoAnulacion: datos.motivo, montoAplicado: 0,
      estadoConciliacion: "por_conciliar" }).where(eq(pagos.id, p.id)).returning();
    await recalcularMensualidad(tx, cuota.id);
    await auditar(tx, ctx, { accion: "corregir_reserva_a_pendiente", entidad: "pago", entidadId: p.id, antes: p, despues: anulado, motivo: datos.motivo, periodoCerrado: cerrado });
  }
  const campos = { fecha: datos.fecha, monto: datos.monto, observaciones: datos.observaciones.trim() || null, cumplidoEn: null };
  const [nuevo] = await tx.insert(acuerdos).values({ alumnoId, periodo, ...campos }).onConflictDoUpdate({
    target: [acuerdos.alumnoId, acuerdos.periodo], set: campos,
  }).returning();
  await auditar(tx, ctx, { accion: "programar_reserva", entidad: "alumno", entidadId: alumnoId, antes: actual.acuerdo, despues: nuevo, resumen: "Reserva pendiente · " + datos.fecha });
}
