import "server-only";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db, type DbOTx } from "@/server/db";
import { alumnoResponsables, alumnos, buses, comprobantesPago, mensualidades, pagoAplicaciones, pagos, personas, servicios, type DatosComprobante } from "@/server/db/schema";
import { auditar, type Contexto } from "@/server/auditoria";
import { leerConfig } from "@/server/configuracion";
import { ErrorNegocio } from "@/server/errores";
import { hoy } from "@/server/fechas";
import { MEDIO_PAGO_ETIQUETA } from "@/lib/constantes";
import { formatearPeriodo, nombreCompleto } from "@/lib/formato";
import { formatearRut } from "@/lib/rut";

/**
 * COMPROBANTES DE PAGO
 * Solo para pagos con el dinero confirmado, no anulados y asociados a un alumno.
 * Los datos se toman tal cual están registrados (nada se completa ni se inventa) y quedan
 * congelados en `comprobantes_pago.datos`; un mismo pago nunca recibe dos comprobantes.
 */

const CANDADO_NUMERACION = 727010;

export function motivoNoEmitible(pago: { anuladoEn: Date | null; estadoVerificacion: string; alumnoId: number | null }) {
  if (pago.anuladoEn) return "El pago está anulado: no se emiten comprobantes de pagos anulados.";
  if (pago.estadoVerificacion !== "verificado") return "El dinero de este pago aún no está confirmado: solo se emiten comprobantes de pagos confirmados.";
  if (!pago.alumnoId) return "Asigna el pago a un alumno antes de emitir el comprobante.";
  return null;
}

const rutLegible = (rut: string | null | undefined) => (rut ? formatearRut(rut) : null);

async function armarDatos(tx: DbOTx, pago: typeof pagos.$inferSelect): Promise<DatosComprobante> {
  const [[fila], responsables, aplicaciones, [pagador], empresa, rutEmpresa, emisorNombre, emisorCargo] = await Promise.all([
    tx.select({ persona: personas, curso: alumnos.curso, establecimiento: alumnos.establecimiento, busAlumno: alumnos.busId, servicio: servicios.nombre })
      .from(alumnos).innerJoin(personas, eq(alumnos.personaId, personas.id)).leftJoin(servicios, eq(alumnos.servicioId, servicios.id))
      .where(eq(alumnos.id, pago.alumnoId!)),
    tx.select({ persona: personas, esTitular: alumnoResponsables.esTitular, esPagador: alumnoResponsables.esPagador, esApoderado: alumnoResponsables.esApoderado })
      .from(alumnoResponsables).innerJoin(personas, eq(alumnoResponsables.personaId, personas.id))
      .where(and(eq(alumnoResponsables.alumnoId, pago.alumnoId!), isNull(personas.eliminadoEn))).orderBy(asc(alumnoResponsables.id)),
    tx.select({ monto: pagoAplicaciones.monto, periodo: mensualidades.periodo, cuota: mensualidades.monto })
      .from(pagoAplicaciones).innerJoin(mensualidades, eq(pagoAplicaciones.mensualidadId, mensualidades.id))
      .where(eq(pagoAplicaciones.pagoId, pago.id)).orderBy(asc(mensualidades.periodo)),
    pago.pagadorId ? tx.select().from(personas).where(eq(personas.id, pago.pagadorId)) : Promise.resolve([]),
    leerConfig("empresa.nombre", tx), leerConfig("empresa.rut", tx),
    leerConfig("comprobante.emisor_nombre", tx), leerConfig("comprobante.emisor_cargo", tx),
  ]);
  if (!fila) throw new ErrorNegocio("No se encontró el alumno del pago.");
  const busId = pago.busRegistroId ?? fila.busAlumno;
  const [bus] = busId ? await tx.select({ numero: buses.numero, patente: buses.patente }).from(buses).where(eq(buses.id, busId)) : [];

  // Responsable del pago: el pagador registrado, si no el titular de la transferencia, si no el apoderado de la ficha.
  const apoderado = responsables.find((r) => r.esTitular) ?? responsables.find((r) => r.esPagador) ?? responsables.find((r) => r.esApoderado);
  const responsable = pagador
    ? { nombre: nombreCompleto(pagador), rut: rutLegible(pagador.rut), origen: "Pagador registrado" }
    : pago.nombreOrigen?.trim()
      ? { nombre: pago.nombreOrigen.trim(), rut: rutLegible(pago.rutOrigen), origen: "Titular de la transferencia" }
      : apoderado
        ? { nombre: nombreCompleto(apoderado.persona), rut: rutLegible(apoderado.persona.rut), origen: apoderado.esTitular ? "Apoderado titular" : "Apoderado" }
        : null;

  let concepto: string;
  let periodo: string | null;
  let detalle: DatosComprobante["detalle"];
  if (pago.reservaPeriodo) {
    const temporada = pago.reservaPeriodo.slice(0, 4);
    concepto = "Reserva de matrícula";
    periodo = `Temporada ${temporada}`;
    detalle = [{ descripcion: `Reserva de matrícula · temporada ${temporada}`, monto: pago.monto }];
  } else if (aplicaciones.length) {
    detalle = aplicaciones.map((a) => ({
      descripcion: `${a.monto < a.cuota ? "Abono a mensualidad" : "Mensualidad"} · ${formatearPeriodo(a.periodo)}`, monto: a.monto,
    }));
    const abonos = aplicaciones.filter((a) => a.monto < a.cuota).length;
    concepto = abonos === 0 ? "Mensualidad" : abonos === aplicaciones.length ? "Abono a mensualidad" : "Mensualidad y abono";
    periodo = [...new Set(aplicaciones.map((a) => formatearPeriodo(a.periodo)))].join(", ");
    const sinAsignar = pago.monto - aplicaciones.reduce((s, a) => s + a.monto, 0);
    if (sinAsignar > 0) detalle.push({ descripcion: "Saldo recibido aún no asignado a un mes", monto: sinAsignar });
  } else {
    concepto = "Otro pago";
    periodo = null;
    detalle = [{ descripcion: "Pago recibido (sin mes asignado)", monto: pago.monto }];
  }

  return {
    empresa: String(empresa), rutEmpresa: String(rutEmpresa || "") || null,
    fechaPago: pago.fechaPago,
    responsable,
    alumno: { nombre: nombreCompleto(fila.persona), rut: rutLegible(fila.persona.rut), curso: fila.curso, establecimiento: fila.establecimiento },
    bus: bus ? `Bus ${bus.numero}${bus.patente ? ` · ${bus.patente}` : ""}` : null,
    servicio: fila.servicio,
    concepto, periodo, detalle,
    monto: pago.monto,
    medio: MEDIO_PAGO_ETIQUETA[pago.medio],
    banco: pago.banco, numeroOperacion: pago.numeroOperacion,
    observaciones: pago.observaciones?.trim() || null,
    emisor: { nombre: String(emisorNombre), cargo: String(emisorCargo).split("\n").map((l) => l.trim()).filter(Boolean) },
  };
}

/** Emite el comprobante de un pago (o devuelve el ya emitido: nunca se duplica). */
export async function emitirComprobante(ctx: Contexto, pagoId: number) {
  return db.transaction(async (tx) => {
    const [pago] = await tx.select().from(pagos).where(eq(pagos.id, pagoId)).for("update");
    if (!pago) throw new ErrorNegocio("El pago no existe.");
    const [existente] = await tx.select().from(comprobantesPago).where(eq(comprobantesPago.pagoId, pagoId));
    if (existente) return { ...existente, nuevo: false };
    const motivo = motivoNoEmitible(pago);
    if (motivo) throw new ErrorNegocio(motivo);
    await tx.execute(sql`select pg_advisory_xact_lock(${CANDADO_NUMERACION})`);
    const [{ siguiente }] = await tx.select({ siguiente: sql<number>`coalesce(max(${comprobantesPago.numero}), 0) + 1` }).from(comprobantesPago);
    const datos = await armarDatos(tx, pago);
    const [comprobante] = await tx.insert(comprobantesPago).values({
      numero: Number(siguiente), pagoId, fechaEmision: hoy(), monto: pago.monto, datos, emitidoPor: ctx.usuarioId,
    }).returning();
    await auditar(tx, ctx, {
      accion: "emitir_comprobante", entidad: "pago", entidadId: pagoId,
      resumen: `Comprobante de pago N° ${comprobante.numero} · ${datos.alumno.nombre}`,
      despues: { numero: comprobante.numero, monto: comprobante.monto, concepto: datos.concepto },
    });
    return { ...comprobante, nuevo: true };
  });
}

/** Pagos confirmados que todavía no tienen comprobante, en orden de fecha de pago. */
export async function pagosSinComprobante(tx: DbOTx = db) {
  return tx.select({ id: pagos.id }).from(pagos)
    .leftJoin(comprobantesPago, eq(comprobantesPago.pagoId, pagos.id))
    .where(and(isNull(comprobantesPago.id), isNull(pagos.anuladoEn), eq(pagos.estadoVerificacion, "verificado"), sql`${pagos.alumnoId} is not null`))
    .orderBy(asc(pagos.fechaPago), asc(pagos.id));
}

/** Emite, uno por uno y en orden de fecha, los comprobantes que faltan. */
export async function emitirComprobantesPendientes(ctx: Contexto) {
  let emitidos = 0;
  for (const { id } of await pagosSinComprobante()) {
    const r = await emitirComprobante(ctx, id);
    if (r.nuevo) emitidos++;
  }
  return { emitidos };
}

export async function comprobanteDePago(pagoId: number) {
  const [c] = await db.select().from(comprobantesPago).where(eq(comprobantesPago.pagoId, pagoId));
  return c ?? null;
}

export async function obtenerComprobante(numero: number) {
  const [fila] = await db.select({ comprobante: comprobantesPago, anuladoEn: pagos.anuladoEn, motivoAnulacion: pagos.motivoAnulacion })
    .from(comprobantesPago).innerJoin(pagos, eq(comprobantesPago.pagoId, pagos.id)).where(eq(comprobantesPago.numero, numero));
  return fila ?? null;
}

export async function listarComprobantes(busqueda?: string) {
  const q = busqueda?.trim();
  const filtro = q
    ? /^\d+$/.test(q)
      ? sql`(${comprobantesPago.numero} = ${Number(q)} or ${comprobantesPago.pagoId} = ${Number(q)})`
      : sql`f_unaccent(lower(${comprobantesPago.datos}->'alumno'->>'nombre' || ' ' || coalesce(${comprobantesPago.datos}->'responsable'->>'nombre', ''))) like '%' || f_unaccent(lower(${q})) || '%'`
    : undefined;
  return db.select({ comprobante: comprobantesPago, anuladoEn: pagos.anuladoEn })
    .from(comprobantesPago).innerJoin(pagos, eq(comprobantesPago.pagoId, pagos.id))
    .where(filtro).orderBy(desc(comprobantesPago.numero));
}

export const numeroComprobante = (n: number) => String(n).padStart(6, "0");
