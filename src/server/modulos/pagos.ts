import "server-only";
import { hoy } from "@/server/fechas";
import { and, desc, eq, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db, type DbOTx } from "@/server/db";
import { createHash } from "node:crypto";
import { movimientosBancarios, acuerdosReserva, alumnos, mensualidades, pagoAplicaciones, pagos, personas } from "@/server/db/schema";
import { auditar, bloquearCobranza, exigirMotivoSiCerrado, type Contexto } from "@/server/auditoria";
import { esFechaIso, fechaVencimiento, finDeMes, inicioDeMes } from "@/lib/fechas";
import { rangoPagina, REGISTROS_POR_PAGINA } from "@/lib/paginacion";
import { leerConfig } from "@/server/configuracion";
import { ErrorNegocio } from "@/server/errores";
import { esquemaPago } from "@/lib/validaciones";
import { formatearPeriodo, formatearPesos, nombreCompleto } from "@/lib/formato";
import type { EstadoConciliacion, EstadoVerificacion, OrigenPago } from "@/lib/constantes";
import { recalcularMensualidad } from "./mensualidades";
import { agregarAlias, crearPersona } from "./personas";
import { estadoAlumnoEn, mensualidadesConSaldo, vincularResponsable } from "./alumnos";

export type Aplicacion = { mensualidadId: number; monto: number };

export type EntradaPago = {
  datos: unknown;
  origen?: OrigenPago;
  documentoId?: number | null;
  importacionId?: number | null;
  /** Aplicaciones explícitas a mensualidades. */
  aplicaciones?: Aplicacion[];
  /** Si no hay aplicaciones explícitas: aplicar automáticamente a las deudas más antiguas del alumno. */
  aplicarAutomatico?: boolean;
  /** Permite registrar aunque exista otro pago con el mismo N° de operación. */
  permitirDuplicado?: boolean;
  motivo?: string | null;
};

/** Pagos que podrían ser el mismo (mismo N° de operación, o mismo monto+fecha+nombre). */
export async function pagosSimilares(
  d: { numeroOperacion?: string | null; monto: number; fechaPago: string; nombreOrigen?: string | null },
  excluirId?: number,
  tx: DbOTx = db,
) {
  const condiciones: SQL[] = [];
  if (d.numeroOperacion) condiciones.push(eq(pagos.numeroOperacion, d.numeroOperacion));
  condiciones.push(
    and(
      eq(pagos.monto, d.monto),
      eq(pagos.fechaPago, d.fechaPago),
      d.nombreOrigen ? sql`f_unaccent(lower(${pagos.nombreOrigen})) = f_unaccent(lower(${d.nombreOrigen}))` : sql`true`,
    )!,
  );
  return tx
    .select()
    .from(pagos)
    .where(and(isNull(pagos.anuladoEn), or(...condiciones), excluirId ? ne(pagos.id, excluirId) : undefined))
    .limit(5);
}

/** Registra un pago (dinero recibido o voucher por verificar) y opcionalmente lo concilia. */
export async function registrarPago(ctx: Contexto, entrada: EntradaPago, txExterna?: DbOTx) {
  const ejecutar = async (tx: DbOTx) => {
    await bloquearCobranza(tx);
    const d = esquemaPago.parse(entrada.datos);
    if (d.fechaPago > hoy()) throw new ErrorNegocio("El pago tiene fecha futura. Usa una reserva programada hasta recibir el dinero.");
    const periodoCerrado = await exigirMotivoSiCerrado(tx, [inicioDeMes(d.fechaPago)], entrada.motivo);
    if (!entrada.permitirDuplicado) {
      const similares = await pagosSimilares(d, undefined, tx);
      const mismoNumero = similares.find((s) => d.numeroOperacion && s.numeroOperacion === d.numeroOperacion);
      if (mismoNumero) {
        throw new ErrorNegocio(
          `Ya existe el pago #${mismoNumero.id} con el N° de operación ${d.numeroOperacion} (${formatearPesos(mismoNumero.monto)}). ` +
            "Si realmente es otro pago, marca «registrar de todas formas».",
        );
      }
    }
    const [pago] = await tx
      .insert(pagos)
      .values({
        fechaPago: d.fechaPago,
        monto: d.monto,
        medio: d.medio,
        banco: d.banco,
        numeroOperacion: d.numeroOperacion,
        nombreOrigen: d.nombreOrigen,
        rutOrigen: d.rutOrigen,
        pagadorId: d.pagadorId,
        alumnoId: d.alumnoId,
        estadoVerificacion: d.verificado ? "verificado" : "por_verificar",
        origen: entrada.origen ?? "manual",
        documentoId: entrada.documentoId ?? null,
        importacionId: entrada.importacionId ?? null,
        observaciones: d.observaciones,
        registradoPor: ctx.usuarioId,
      })
      .returning();
    await auditar(tx, ctx, {
      accion: "registrar_pago",
      entidad: "pago",
      entidadId: pago.id,
      resumen: `${formatearPesos(pago.monto)} — ${pago.nombreOrigen ?? "sin nombre"} (${pago.estadoVerificacion === "verificado" ? "dinero recibido" : "por verificar"})`,
      despues: pago,
      motivo: entrada.motivo,
      periodoCerrado,
    });

    let aplicaciones = entrada.aplicaciones ?? [];
    if (aplicaciones.length === 0 && entrada.aplicarAutomatico && d.alumnoId) {
      aplicaciones = await proponerAplicacionFifo(tx, d.alumnoId, d.monto);
    }
    if (aplicaciones.length) await aplicarPagoEnTx(tx, ctx, pago.id, aplicaciones, entrada.motivo);
    const [final] = await tx.select().from(pagos).where(eq(pagos.id, pago.id));
    return final;
  };
  return txExterna ? ejecutar(txExterna) : db.transaction(ejecutar);
}

/** Reparte un monto entre las mensualidades con saldo, de la más antigua a la más nueva. */
export async function proponerAplicacionFifo(tx: DbOTx, alumnoId: number, monto: number): Promise<Aplicacion[]> {
  const lista = await mensualidadesConSaldo(alumnoId, tx);
  const salida: Aplicacion[] = [];
  let restante = monto;
  for (const m of lista) {
    if (restante <= 0) break;
    const saldo = m.monto - m.montoPagado;
    if (saldo <= 0) continue;
    const aplicar = Math.min(saldo, restante);
    salida.push({ mensualidadId: m.id, monto: aplicar });
    restante -= aplicar;
  }
  return salida;
}

async function actualizarEstadoPago(tx: DbOTx, pagoId: number) {
  const [p] = await tx.select().from(pagos).where(eq(pagos.id, pagoId));
  const [{ suma }] = await tx
    .select({ suma: sql<number>`coalesce(sum(${pagoAplicaciones.monto}), 0)::int` })
    .from(pagoAplicaciones)
    .where(eq(pagoAplicaciones.pagoId, pagoId));
  const estado: EstadoConciliacion = suma >= p.monto ? "conciliado" : suma > 0 ? "parcial" : "por_conciliar";
  const [n] = await tx
    .update(pagos)
    .set({ montoAplicado: suma, estadoConciliacion: estado })
    .where(eq(pagos.id, pagoId))
    .returning();
  return n;
}

async function aplicarPagoEnTx(tx: DbOTx, ctx: Contexto, pagoId: number, aplicaciones: Aplicacion[], motivo?: string | null) {
  const [pago] = await tx.select().from(pagos).where(eq(pagos.id, pagoId));
  if (!pago) throw new ErrorNegocio("El pago no existe.");
  if (pago.anuladoEn) throw new ErrorNegocio("El pago está anulado.");
  if (pago.fechaPago > hoy()) throw new ErrorNegocio("No puedes conciliar un pago futuro.");
  if (pago.reservaPeriodo) throw new ErrorNegocio("La reserva está asignada a marzo.");
  if (pago.estadoVerificacion === "rechazado") throw new ErrorNegocio("El pago fue rechazado; no se puede conciliar.");
  const validas = aplicaciones.filter((a) => a.monto > 0);
  if (validas.length === 0) throw new ErrorNegocio("Indica al menos un mes y monto a aplicar.");
  const total = validas.reduce((s, a) => s + a.monto, 0);
  if (total > pago.monto - pago.montoAplicado) {
    throw new ErrorNegocio(
      `El total a aplicar (${formatearPesos(total)}) supera el saldo disponible del pago (${formatearPesos(pago.monto - pago.montoAplicado)}).`,
    );
  }
  const lista = await tx
    .select({ m: mensualidades, nombres: personas.nombres, apellidos: personas.apellidos })
    .from(mensualidades)
    .innerJoin(alumnos, eq(alumnos.id, mensualidades.alumnoId))
    .innerJoin(personas, eq(personas.id, alumnos.personaId))
    .where(inArray(mensualidades.id, validas.map((a) => a.mensualidadId)));
  const porId = new Map(lista.map((l) => [l.m.id, l]));
  const cerrado = await exigirMotivoSiCerrado(tx, [inicioDeMes(pago.fechaPago), ...lista.map((l) => l.m.periodo)], motivo);

  const detalle: string[] = [];
  for (const a of validas) {
    const fila = porId.get(a.mensualidadId);
    if (!fila) throw new ErrorNegocio("Una de las mensualidades no existe.");
    if (["anulada", "condonada", "no_recuperable"].includes(fila.m.estado)) {
      throw new ErrorNegocio(`${formatearPeriodo(fila.m.periodo)} está ${fila.m.estado}; no admite pagos.`);
    }
    const saldo = fila.m.monto - fila.m.montoPagado;
    if (a.monto > saldo) {
      throw new ErrorNegocio(
        `${nombreCompleto(fila)} — ${formatearPeriodo(fila.m.periodo)}: el saldo es ${formatearPesos(saldo)} y se intenta aplicar ${formatearPesos(a.monto)}.`,
      );
    }
    await tx
      .insert(pagoAplicaciones)
      .values({ pagoId, mensualidadId: a.mensualidadId, monto: a.monto, creadoPor: ctx.usuarioId })
      .onConflictDoUpdate({
        target: [pagoAplicaciones.pagoId, pagoAplicaciones.mensualidadId],
        set: { monto: sql`${pagoAplicaciones.monto} + ${a.monto}` },
      });
    const nueva = await recalcularMensualidad(tx, a.mensualidadId);
    await auditar(tx, ctx, {
      accion: "aplicar_pago",
      entidad: "mensualidad",
      entidadId: a.mensualidadId,
      resumen: `${nombreCompleto(fila)} — ${formatearPeriodo(fila.m.periodo)}: +${formatearPesos(a.monto)} (pago #${pagoId})`,
      antes: { estado: fila.m.estado, montoPagado: fila.m.montoPagado },
      despues: { estado: nueva?.estado, montoPagado: nueva?.montoPagado },
      motivo: motivo ?? "Pago conciliado",
      periodoCerrado: cerrado,
    });
    detalle.push(`${formatearPeriodo(fila.m.periodo)} ${formatearPesos(a.monto)}`);
  }

  const alumnoPrincipal = lista[0]?.m.alumnoId;
  if (!pago.alumnoId && alumnoPrincipal) {
    await tx.update(pagos).set({ alumnoId: alumnoPrincipal }).where(eq(pagos.id, pagoId));
  }
  const actualizado = await actualizarEstadoPago(tx, pagoId);
  await auditar(tx, ctx, {
    accion: "conciliar",
    entidad: "pago",
    entidadId: pagoId,
    resumen: `Pago #${pagoId} ${formatearPesos(pago.monto)} → ${detalle.join(", ")}`,
    antes: { estadoConciliacion: pago.estadoConciliacion, montoAplicado: pago.montoAplicado },
    despues: { estadoConciliacion: actualizado.estadoConciliacion, montoAplicado: actualizado.montoAplicado },
    motivo,
    periodoCerrado: cerrado,
  });
  return actualizado;
}

/** Conserva el pago y su comprobante, y aplica la reserva a la cuota de marzo. */
export async function convertirPagoEnReserva(ctx: Contexto, pagoId: number, periodo: string, tx: DbOTx) {
  if (!esFechaIso(periodo) || !periodo.endsWith("-03-01")) throw new ErrorNegocio("La reserva corresponde a marzo.");
  await bloquearCobranza(tx);
  const [pago] = await tx.select().from(pagos).where(eq(pagos.id, pagoId));
  if (pago && pago.fechaPago > hoy()) throw new ErrorNegocio("No puedes abonar una reserva con un pago futuro.");
  if (!pago || pago.anuladoEn || !pago.alumnoId || pago.monto <= 0 || pago.estadoVerificacion !== "verificado") {
    throw new ErrorNegocio("La reserva requiere un pago confirmado asociado a un alumno.");
  }
  if (pago.reservaPeriodo === periodo) return pago;
  if (pago.reservaPeriodo || pago.montoAplicado !== 0) throw new ErrorNegocio("El pago ya está asignado.");
  const [alumno] = await tx.select().from(alumnos).where(and(
    eq(alumnos.id, pago.alumnoId), isNull(alumnos.eliminadoEn), eq(estadoAlumnoEn(periodo), "activo"),
    sql`(${alumnos.fechaIngreso} is null or ${alumnos.fechaIngreso} <= ${finDeMes(periodo)}::date)`,
    sql`(${alumnos.fechaRetiro} is null or ${alumnos.fechaRetiro} >= ${periodo}::date)`,
  ));
  if (!alumno) throw new ErrorNegocio("El alumno debe estar activo para marzo.");
  const [existente] = await tx.select({ id: pagos.id }).from(pagos).where(and(
    eq(pagos.alumnoId, alumno.id), eq(pagos.reservaPeriodo, periodo), isNull(pagos.anuladoEn),
  ));
  if (existente) throw new ErrorNegocio("Este alumno ya tiene una reserva de marzo.");
  const motivo = "Abono de reserva para marzo";
  await exigirMotivoSiCerrado(tx, [periodo, inicioDeMes(pago.fechaPago)], null);
  let [mensualidad] = await tx.select().from(mensualidades).where(and(eq(mensualidades.alumnoId, alumno.id), eq(mensualidades.periodo, periodo)));
  if (!mensualidad) {
    if (alumno.tarifaMensual == null || alumno.tarifaMensual < pago.monto) {
      throw new ErrorNegocio("Completa la tarifa mensual del alumno antes de registrar su reserva.");
    }
    const dia = alumno.diaVencimiento ?? await leerConfig("cobranza.dia_vencimiento", tx);
    [mensualidad] = await tx.insert(mensualidades).values({
      alumnoId: alumno.id, periodo, monto: alumno.tarifaMensual, fechaVencimiento: fechaVencimiento(periodo, dia),
    }).returning();
  }
  await aplicarPagoEnTx(tx, ctx, pagoId, [{ mensualidadId: mensualidad.id, monto: pago.monto }], motivo);
  await tx.update(acuerdosReserva).set({ cumplidoEn: new Date() }).where(and(eq(acuerdosReserva.alumnoId, alumno.id), eq(acuerdosReserva.periodo, periodo), isNull(acuerdosReserva.cumplidoEn)));
  const [reserva] = await tx.update(pagos).set({ reservaPeriodo: periodo }).where(eq(pagos.id, pagoId)).returning();
  await auditar(tx, ctx, {
    accion: "registrar_reserva", entidad: "pago", entidadId: pagoId,
    resumen: `Reserva de ${formatearPeriodo(periodo)} · ${formatearPesos(pago.monto)}`,
    antes: { reservaPeriodo: pago.reservaPeriodo }, despues: { reservaPeriodo: periodo },
  });
  return reserva;
}

/**
 * Conciliar un pago existente (lo confirma el usuario).
 * Opcionalmente "aprende" quién paga: registra el nombre de la transferencia como pagador del alumno.
 */
export async function conciliarPago(
  ctx: Contexto,
  pagoId: number,
  aplicaciones: Aplicacion[],
  opciones: { motivo?: string | null; registrarPagador?: { personaId?: number; nombre?: string } | null } = {},
) {
  return db.transaction(async (tx) => {
    await bloquearCobranza(tx);
    const resultado = await aplicarPagoEnTx(tx, ctx, pagoId, aplicaciones, opciones.motivo);
    const rp = opciones.registrarPagador;
    if (rp && resultado.alumnoId) {
      let personaId = rp.personaId;
      if (!personaId && rp.nombre?.trim()) {
        const partes = rp.nombre.trim().split(/\s+/);
        const nombres = partes.length > 2 ? partes.slice(0, -2).join(" ") : partes[0];
        const apellidos = partes.length > 2 ? partes.slice(-2).join(" ") : partes.slice(1).join(" ");
        const p = await crearPersona(ctx, { nombres, apellidos, rut: resultado.rutOrigen ?? undefined }, tx);
        personaId = p.id;
      }
      if (personaId) {
        await vincularResponsable(ctx, resultado.alumnoId, personaId, { esApoderado: false, esPagador: true }, tx);
        if (resultado.nombreOrigen) await agregarAlias(tx, personaId, resultado.nombreOrigen, "banco");
        await tx.update(pagos).set({ pagadorId: personaId }).where(eq(pagos.id, pagoId));
      }
    } else if (resultado.pagadorId && resultado.nombreOrigen) {
      await agregarAlias(tx, resultado.pagadorId, resultado.nombreOrigen, "banco");
    }
    return resultado;
  });
}

/** Quita una aplicación (deshace la conciliación de un mes). */
export async function quitarAplicacion(ctx: Contexto, aplicacionId: number, motivo: string) {
  if (!motivo?.trim()) throw new ErrorNegocio("Indica el motivo.");
  return db.transaction(async (tx) => {
    await bloquearCobranza(tx);
    const [ap] = await tx.select().from(pagoAplicaciones).where(eq(pagoAplicaciones.id, aplicacionId));
    if (!ap) throw new ErrorNegocio("La aplicación no existe.");
    const [m] = await tx.select().from(mensualidades).where(eq(mensualidades.id, ap.mensualidadId));
    const [pago] = await tx.select({ fechaPago: pagos.fechaPago, reservaPeriodo: pagos.reservaPeriodo }).from(pagos).where(eq(pagos.id, ap.pagoId));
    if (pago.reservaPeriodo) throw new ErrorNegocio("Para revertir una reserva, anula el pago con su motivo.");
    const cerrado = await exigirMotivoSiCerrado(tx, [m.periodo, inicioDeMes(pago.fechaPago)], motivo);
    await tx.delete(pagoAplicaciones).where(eq(pagoAplicaciones.id, aplicacionId));
    const nueva = await recalcularMensualidad(tx, ap.mensualidadId);
    await actualizarEstadoPago(tx, ap.pagoId);
    await auditar(tx, ctx, {
      accion: "quitar_aplicacion",
      entidad: "mensualidad",
      entidadId: ap.mensualidadId,
      resumen: `${formatearPeriodo(m.periodo)}: −${formatearPesos(ap.monto)} (pago #${ap.pagoId})`,
      antes: { estado: m.estado, montoPagado: m.montoPagado },
      despues: { estado: nueva?.estado, montoPagado: nueva?.montoPagado },
      motivo,
      periodoCerrado: cerrado,
    });
  });
}

export async function cambiarVerificacion(ctx: Contexto, pagoId: number, estado: EstadoVerificacion, motivo?: string | null, conexion?: DbOTx) {
  if (!["verificado", "por_verificar", "rechazado"].includes(estado)) throw new ErrorNegocio("Estado de verificación inválido.");
  const ejecutar = async (tx: DbOTx) => {
    await bloquearCobranza(tx);
    const [p] = await tx.select().from(pagos).where(eq(pagos.id, pagoId));
    if (!p) throw new ErrorNegocio("El pago no existe.");
    if (p.anuladoEn) throw new ErrorNegocio("El pago está anulado.");
    if (estado === "verificado" && p.fechaPago > hoy()) throw new ErrorNegocio("No puedes verificar un pago futuro.");
    if (p.estadoVerificacion === estado) return p;
    if (p.reservaPeriodo && estado !== "verificado") throw new ErrorNegocio("Para revertir una reserva, anula el pago con su motivo.");
    if (estado === "rechazado") {
      if (!motivo?.trim()) throw new ErrorNegocio("Indica por qué se rechaza el pago.");
      if (p.montoAplicado > 0) throw new ErrorNegocio("Primero quita las aplicaciones del pago antes de rechazarlo.");
    }
    const aplicaciones = await tx.select({ periodo: mensualidades.periodo }).from(pagoAplicaciones)
      .innerJoin(mensualidades, eq(mensualidades.id, pagoAplicaciones.mensualidadId)).where(eq(pagoAplicaciones.pagoId, pagoId));
    const periodoCerrado = await exigirMotivoSiCerrado(tx, [inicioDeMes(p.fechaPago), ...aplicaciones.map((a) => a.periodo)], motivo);
    const [n] = await tx.update(pagos).set({ estadoVerificacion: estado }).where(eq(pagos.id, pagoId)).returning();
    await auditar(tx, ctx, {
      accion: estado === "verificado" ? "verificar_pago" : "cambiar_verificacion",
      entidad: "pago",
      entidadId: pagoId,
      resumen: `Pago #${pagoId} ${formatearPesos(p.monto)}: ${p.estadoVerificacion} → ${estado}`,
      antes: p,
      despues: n,
      motivo,
      periodoCerrado,
    });
    return n;
  };
  return conexion ? ejecutar(conexion) : db.transaction(ejecutar);
}

export function pagosCoincidentesConCartola(movimiento: {
  numeroOperacion: string; monto: number; fechaPago: string;
}, tx: DbOTx = db) {
  return tx.select().from(pagos).where(and(isNull(pagos.anuladoEn), eq(pagos.numeroOperacion, movimiento.numeroOperacion),
    eq(pagos.fechaPago, movimiento.fechaPago), eq(pagos.monto, movimiento.monto))).limit(2);
}

export async function confirmarCruceBancario(ctx: Contexto, tx: DbOTx, pagoId: number, movimiento: {
  numeroOperacion: string; monto: number; fechaPago: string;
}, motivo: string) {
  await bloquearCobranza(tx);
  const exactas = await pagosCoincidentesConCartola(movimiento, tx);
  if (exactas.length !== 1 || exactas[0].id !== pagoId || exactas[0].estadoVerificacion === "rechazado") {
    throw new ErrorNegocio("La coincidencia bancaria cambió. Revisa el pago existente y vuelve a analizar la fila.");
  }
  const huella = createHash("sha256").update(JSON.stringify([
    movimiento.numeroOperacion.trim().toUpperCase(), movimiento.fechaPago, movimiento.monto,
  ])).digest("hex");
  const [registro] = await tx.insert(movimientosBancarios).values({
    huella, pagoId, fecha: movimiento.fechaPago, monto: movimiento.monto, numeroOperacion: movimiento.numeroOperacion,
  }).onConflictDoNothing().returning();
  if (!registro) throw new ErrorNegocio("Este movimiento bancario ya se utilizó. Revisa el cruce anterior.");
  await auditar(tx, ctx, { accion: "cruce_bancario", entidad: "pago", entidadId: pagoId, resumen: "Cruce confirmado con movimiento #" + registro.id });
  return cambiarVerificacion(ctx, pagoId, "verificado", motivo, tx);
}

export async function aplicarPagoDeLote(ctx: Contexto, id: number, propuesta: {
  revision: number; modo: "verificar" | "conciliar" | "reserva";
  alumnoId?: number; aplicaciones?: Aplicacion[];
}, periodo: string, motivo?: string | null) {
  return db.transaction(async (tx) => {
    await bloquearCobranza(tx);
    const [pago] = await tx.select().from(pagos).where(eq(pagos.id, id));
    if (!pago || pago.anuladoEn || pago.reservaPeriodo || pago.actualizadoEn.getTime() !== propuesta.revision) {
      throw new ErrorNegocio("El pago cambió. Revisa su estado y vuelve a seleccionarlo.");
    }
    if (propuesta.modo === "verificar") {
      if (pago.estadoVerificacion !== "por_verificar") throw new ErrorNegocio("El pago ya fue revisado.");
      return cambiarVerificacion(ctx, id, "verificado", motivo, tx);
    }
    if (pago.estadoVerificacion !== "verificado" || pago.estadoConciliacion === "conciliado") {
      throw new ErrorNegocio("Primero verifica el dinero y revisa si ya fue conciliado.");
    }
    if (propuesta.modo === "reserva") {
      if (!propuesta.alumnoId || pago.alumnoId !== propuesta.alumnoId) throw new ErrorNegocio("Revisa el alumno de la reserva.");
      return convertirPagoEnReserva(ctx, id, periodo, tx);
    }
    const aplicaciones = propuesta.aplicaciones ?? [];
    if (!propuesta.alumnoId || !aplicaciones.length || aplicaciones.reduce((s, a) => s + a.monto, 0) !== pago.monto - pago.montoAplicado) {
      throw new ErrorNegocio("El saldo del pago cambió o requiere conciliación manual.");
    }
    const cuotas = await tx.select({ id: mensualidades.id }).from(mensualidades)
      .innerJoin(alumnos, eq(alumnos.id, mensualidades.alumnoId))
      .where(and(eq(mensualidades.alumnoId, propuesta.alumnoId), isNull(alumnos.eliminadoEn),
        inArray(mensualidades.id, aplicaciones.map((a) => a.mensualidadId))));
    if (cuotas.length !== aplicaciones.length) throw new ErrorNegocio("Las cuotas seleccionadas no corresponden al alumno.");
    return aplicarPagoEnTx(tx, ctx, id, aplicaciones, motivo);
  });
}

/** Anula un pago (no se borra): deshace sus aplicaciones. Solo administradores. */
export async function anularPago(ctx: Contexto, pagoId: number, motivo: string) {
  if (!motivo?.trim()) throw new ErrorNegocio("Indica el motivo de la anulación.");
  return db.transaction(async (tx) => {
    await bloquearCobranza(tx);
    const [p] = await tx.select().from(pagos).where(eq(pagos.id, pagoId));
    if (!p) throw new ErrorNegocio("El pago no existe.");
    if (p.anuladoEn) throw new ErrorNegocio("El pago ya está anulado.");
    const aps = await tx.select().from(pagoAplicaciones).where(eq(pagoAplicaciones.pagoId, pagoId));
    const ms = aps.length
      ? await tx.select().from(mensualidades).where(inArray(mensualidades.id, aps.map((a) => a.mensualidadId)))
      : [];
    const cerrado = await exigirMotivoSiCerrado(tx, [inicioDeMes(p.fechaPago), ...ms.map((m) => m.periodo)], motivo);
    await tx.delete(pagoAplicaciones).where(eq(pagoAplicaciones.pagoId, pagoId));
    for (const a of aps) await recalcularMensualidad(tx, a.mensualidadId);
    const [n] = await tx
      .update(pagos)
      .set({ anuladoEn: new Date(), motivoAnulacion: motivo, montoAplicado: 0, estadoConciliacion: "por_conciliar" })
      .where(eq(pagos.id, pagoId))
      .returning();
    await auditar(tx, ctx, {
      accion: "anular_pago",
      entidad: "pago",
      entidadId: pagoId,
      resumen: `Pago #${pagoId} ${formatearPesos(p.monto)} anulado`,
      antes: p,
      despues: n,
      motivo,
      periodoCerrado: cerrado,
    });
  });
}

export type FiltrosPagos = {
  verificacion?: EstadoVerificacion;
  conciliacion?: EstadoConciliacion | "no_conciliado";
  desde?: string;
  hasta?: string;
  q?: string;
  incluirAnulados?: boolean;
  reserva?: string;
};

function condicionPagos(f: FiltrosPagos) {
  const c: (SQL | undefined)[] = [];
  if (!f.incluirAnulados) c.push(isNull(pagos.anuladoEn));
  if (f.verificacion) c.push(eq(pagos.estadoVerificacion, f.verificacion));
  if (f.reserva) c.push(f.reserva === "todas" ? sql`${pagos.reservaPeriodo} is not null` : eq(pagos.reservaPeriodo, f.reserva));
  if (f.conciliacion === "no_conciliado") c.push(eq(pagos.estadoVerificacion, "verificado"), ne(pagos.estadoConciliacion, "conciliado"));
  else if (f.conciliacion) c.push(eq(pagos.estadoConciliacion, f.conciliacion));
  if (f.desde) c.push(sql`${pagos.fechaPago} >= ${f.desde}`);
  if (f.hasta) c.push(sql`${pagos.fechaPago} <= ${f.hasta}`);
  if (f.q) {
    const q = `%${f.q.trim()}%`;
    c.push(
      or(
        sql`f_unaccent(lower(coalesce(${pagos.nombreOrigen}, ''))) like f_unaccent(lower(${q}))`,
        sql`coalesce(${pagos.numeroOperacion}, '') ilike ${q}`,
        sql`${pagos.monto}::text = ${f.q.replace(/\D/g, "") || "-1"}`,
      ),
    );
  }
  return and(...c);
}

function consultarPagos(where: SQL | undefined, limite: number, offset = 0) {
  return db.query.pagos.findMany({
    where,
    with: { alumno: { with: { persona: true } }, pagador: true },
    orderBy: [desc(pagos.fechaPago), desc(pagos.id)],
    limit: limite,
    offset,
  });
}

export function listarPagos(f: FiltrosPagos = {}, limite = 300) {
  return consultarPagos(condicionPagos(f), limite);
}

export async function paginaDePagos(f: FiltrosPagos, pagina?: string) {
  const condicion = condicionPagos(f);
  const [totales] = await db.select({
    cantidad: sql<number>`count(*)::int`,
    monto: sql<number>`coalesce(sum(${pagos.monto}), 0)::bigint`.mapWith(Number),
  }).from(pagos).where(condicion);
  const rango = rangoPagina(totales.cantidad, pagina);
  const filas = await consultarPagos(condicion, REGISTROS_POR_PAGINA, rango.desde);
  return { filas, rango, monto: totales.monto };
}

export async function obtenerPago(id: number) {
  const pago = await db.query.pagos.findFirst({
    where: (p, { eq }) => eq(p.id, id),
    with: {
      alumno: { with: { persona: true } },
      pagador: true,
      documento: true,
      aplicaciones: { with: { mensualidad: { with: { alumno: { with: { persona: true } } } } } },
    },
  });
  return pago ?? null;
}
