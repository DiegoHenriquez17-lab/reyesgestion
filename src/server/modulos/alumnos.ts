import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, type DbOTx } from "@/server/db";
import {
  alumnoResponsables,
  alumnos,
  auditoria,
  buses,
  documentos,
  mensualidades,
  pagoAplicaciones,
  pagos,
  personas,
  servicios,
  usuarios,
} from "@/server/db/schema";
import { auditar, bloquearCobranza, periodosCerrados, calcularCambios, type Contexto } from "@/server/auditoria";
import { ErrorNegocio } from "@/server/errores";
import { leerConfig } from "@/server/configuracion";
import { fechaVencimiento } from "@/lib/fechas";
import { recalcularMensualidad } from "./mensualidades";
import { hoy, periodoActual } from "@/server/fechas";
import {
  esquemaAlumno,
  parsearParcial,
  esquemaPersona,
  esquemaResponsable,
  type DatosPersona,
  type DatosResponsable,
} from "@/lib/validaciones";
import { normalizarTexto } from "@/lib/texto";
import { cerrarReasignaciones } from "./recordatorios";
import { nombreCompleto } from "@/lib/formato";
import type { EstadoAlumno } from "@/lib/constantes";
import { actualizarPersona, crearPersona, obtenerOCrearPersona, obtenerPersona } from "./personas";

export const INICIO_CONTINUIDAD_2027 = "2027-01-01";

export function estadoAlumnoEn(fecha: string) {
  if (fecha < INICIO_CONTINUIDAD_2027) return sql<EstadoAlumno>`${alumnos.estado}`;
  return sql<EstadoAlumno>`case when ${alumnos.continua2027} is false then 'retirado' else ${alumnos.estado} end`;
}

export function ocupaAsientoEn(periodo: string) {
  return and(eq(estadoAlumnoEn(periodo), "activo"), or(isNull(alumnos.fechaRetiro), gte(alumnos.fechaRetiro, periodo)))!;
}

export async function registrarContinuidad2027(ctx: Contexto, id: number, continua: boolean) {
  return db.transaction(async (tx) => {
    const [antes] = await tx.select().from(alumnos).where(and(eq(alumnos.id, id), isNull(alumnos.eliminadoEn))).for("update");
    if (!antes) throw new ErrorNegocio("El alumno no existe.");
    if (antes.continua2027 === continua) return;
    await tx.update(alumnos).set({ continua2027: continua }).where(eq(alumnos.id, id));
    if (!continua) await cerrarReasignaciones(tx, ctx, id, "cancelado");
    await auditar(tx, ctx, {
      accion: "continuidad_2027", entidad: "alumno", entidadId: id, resumen: continua ? "Continúa en 2027" : "No continúa en 2027",
      antes: { continua2027: antes.continua2027 }, despues: { continua2027: continua },
    });
  });
}

export type EntradaNuevoAlumno = {
  personaId?: number | null;
  persona?: DatosPersona;
  completarPersona?: boolean;
  alumno: unknown;
  apoderado?: ({ personaId?: number | null; persona?: DatosPersona } & Partial<DatosResponsable>) | null;
};

export async function alumnoVigenteDePersona(personaId: number, tx: DbOTx = db) {
  const [alumno] = await tx.select({ id: alumnos.id }).from(alumnos)
    .where(and(eq(alumnos.personaId, personaId), isNull(alumnos.eliminadoEn)));
  return alumno ?? null;
}

/** Crea alumno (y si corresponde su persona y apoderado) en una sola transacción auditada. */
export async function crearAlumno(ctx: Contexto, entrada: EntradaNuevoAlumno, txExterna?: DbOTx) {
  const ejecutar = async (tx: DbOTx) => {
    const persona = entrada.personaId
      ? (await tx.select().from(personas)
          .where(and(eq(personas.id, entrada.personaId), isNull(personas.eliminadoEn))).for("no key update"))[0]
      : await crearPersona(ctx, esquemaPersona.parse(entrada.persona), tx);
    if (!persona) throw new ErrorNegocio("La persona indicada no existe.");

    const yaAlumno = await alumnoVigenteDePersona(persona.id, tx);
    if (yaAlumno) {
      throw new ErrorNegocio(`${nombreCompleto(persona)} ya tiene ficha de alumno.`, undefined, [
        { href: `/alumnos/${yaAlumno.id}`, texto: "Abrir ficha de alumno" },
      ]);
    }

    const datos = esquemaAlumno.parse(entrada.alumno);
    if (entrada.personaId && entrada.completarPersona && entrada.persona) {
      const propuesta = entrada.persona;
      if (persona.rut && propuesta.rut && persona.rut !== propuesta.rut) {
        throw new ErrorNegocio("El RUT indicado difiere del de la persona seleccionada.", undefined, [
          { href: `/personas/${persona.id}`, texto: "Revisar los datos de la persona" },
        ]);
      }
      const faltantes = Object.fromEntries(
        (["rut", "telefono", "email", "direccion", "comuna"] as const)
          .filter((campo) => !persona[campo] && propuesta[campo])
          .map((campo) => [campo, propuesta[campo]]),
      );
      if (Object.keys(faltantes).length) await actualizarPersona(ctx, persona.id, faltantes, "Alta de alumno", tx);
    }
    const [alumno] = await tx
      .insert(alumnos)
      .values({ ...datos, personaId: persona.id })
      .returning();
    await auditar(tx, ctx, {
      accion: "crear",
      entidad: "alumno",
      entidadId: alumno.id,
      resumen: nombreCompleto(persona),
      despues: alumno,
    });

    if (entrada.apoderado && (entrada.apoderado.personaId || entrada.apoderado.persona?.nombres)) {
      const ap = entrada.apoderado;
      const personaAp = ap.personaId
        ? await obtenerPersona(ap.personaId, tx)
        : await obtenerOCrearPersona(ctx, esquemaPersona.parse(ap.persona), tx);
      if (!personaAp) throw new ErrorNegocio("El apoderado indicado no existe.");
      await vincularResponsable(ctx, alumno.id, personaAp.id, {
        esApoderado: ap.esApoderado ?? true,
        esTitular: ap.esTitular ?? true,
        esPagador: ap.esPagador ?? true,
        parentesco: ap.parentesco ?? null,
      }, tx);
    }
    return alumno;
  };
  return txExterna ? ejecutar(txExterna) : db.transaction(ejecutar);
}

async function ajustarCuotas(tx: DbOTx, ctx: Contexto, alumno: typeof alumnos.$inferSelect, tarifa: boolean, dia: boolean, motivo?: string | null) {
  const abiertas = await tx.select().from(mensualidades).where(and(
    eq(mensualidades.alumnoId, alumno.id), gte(mensualidades.periodo, periodoActual()),
    eq(mensualidades.abonoHistorico, 0), inArray(mensualidades.estado, ["pendiente", "parcial"]),
  )).for("update");
  const cerrados = new Set(await periodosCerrados(tx, abiertas.map(m => m.periodo)));
  const diaCobro = dia ? alumno.diaVencimiento ?? Number(await leerConfig("cobranza.dia_vencimiento", tx)) : null;
  for (const m of abiertas) {
    if (cerrados.has(m.periodo)) continue;
    const monto = tarifa && alumno.tarifaMensual != null ? alumno.tarifaMensual : m.monto;
    const fecha = diaCobro ? fechaVencimiento(m.periodo, diaCobro) : m.fechaVencimiento;
    if (monto === m.monto && fecha === m.fechaVencimiento) continue;
    await tx.update(mensualidades).set({ monto, fechaVencimiento: fecha }).where(eq(mensualidades.id, m.id));
    const despues = await recalcularMensualidad(tx, m.id);
    if (!despues || despues.montoPagado > monto) {
      throw new ErrorNegocio("La tarifa es menor que lo abonado en " + m.periodo.slice(0, 7) + ". Revisa los pagos antes de cambiarla.");
    }
    await auditar(tx, ctx, {
      accion: "actualizar", entidad: "mensualidad", entidadId: m.id,
      resumen: "Ajuste desde la ficha del alumno · " + m.periodo, antes: m, despues, motivo,
    });
  }
}

export async function actualizarAlumno(ctx: Contexto, id: number, entrada: unknown, motivo?: string | null, tx: DbOTx = db, sincronizar = false): Promise<typeof alumnos.$inferSelect> {
  if (tx === db) return db.transaction(t => actualizarAlumno(ctx, id, entrada, motivo, t, sincronizar));
  await bloquearCobranza(tx);
  const [actual] = await tx.select().from(alumnos).where(and(eq(alumnos.id, id), isNull(alumnos.eliminadoEn))).for("update");
  if (!actual) throw new ErrorNegocio("El alumno no existe.");
  const datos = parsearParcial(esquemaAlumno, entrada);
  if (calcularCambios(actual, { ...actual, ...datos }).length === 0) {
    if (sincronizar) await ajustarCuotas(tx, ctx, actual, true, false, motivo);
    return actual;
  }
  const [nuevo] = await tx.update(alumnos).set(datos).where(eq(alumnos.id, id)).returning();
  if (nuevo.estado !== "activo" || !nuevo.busId) {
    await cerrarReasignaciones(tx, ctx, id, "cancelado");
  } else if (nuevo.busId !== actual.busId || nuevo.servicioId !== actual.servicioId) {
    await cerrarReasignaciones(tx, ctx, id, "hecho");
  }
  const tarifa = sincronizar || nuevo.tarifaMensual !== actual.tarifaMensual;
  const dia = nuevo.diaVencimiento !== actual.diaVencimiento;
  if (tarifa || dia) await ajustarCuotas(tx, ctx, nuevo, tarifa, dia, motivo);
  const persona = await obtenerPersona(actual.personaId, tx);
  await auditar(tx, ctx, {
    accion: "actualizar",
    entidad: "alumno",
    entidadId: id,
    resumen: nombreCompleto(persona),
    antes: actual,
    despues: nuevo,
    motivo,
  });
  return nuevo;
}

/** Actualiza datos personales y de alumno en una sola operación. */
export async function actualizarFichaAlumno(
  ctx: Contexto,
  id: number,
  entrada: { persona: unknown; alumno: unknown; sincronizar?: boolean },
  motivo?: string | null,
) {
  return db.transaction(async (tx) => {
    await bloquearCobranza(tx);
    const [a] = await tx.select().from(alumnos).where(eq(alumnos.id, id));
    if (!a) throw new ErrorNegocio("El alumno no existe.");
    await actualizarPersona(ctx, a.personaId, entrada.persona, motivo, tx);
    return actualizarAlumno(ctx, id, entrada.alumno, motivo, tx, entrada.sincronizar);
  });
}

export async function vincularResponsable(
  ctx: Contexto,
  alumnoId: number,
  personaId: number,
  entrada: Partial<DatosResponsable>,
  tx: DbOTx = db,
) {
  const datos = esquemaResponsable.parse(entrada);
  if (datos.esTitular) {
    // Solo un apoderado titular por alumno
    await tx.update(alumnoResponsables).set({ esTitular: false }).where(eq(alumnoResponsables.alumnoId, alumnoId));
  }
  const [fila] = await tx
    .insert(alumnoResponsables)
    .values({ alumnoId, personaId, ...datos })
    .onConflictDoUpdate({ target: [alumnoResponsables.alumnoId, alumnoResponsables.personaId], set: datos })
    .returning();
  const persona = await obtenerPersona(personaId, tx);
  await auditar(tx, ctx, {
    accion: "vincular_responsable",
    entidad: "alumno",
    entidadId: alumnoId,
    resumen: `${nombreCompleto(persona)} → ${[datos.esTitular && "titular", datos.esApoderado && "apoderado", datos.esPagador && "pagador"].filter(Boolean).join(", ")}`,
    despues: fila,
  });
  return fila;
}

export async function desvincularResponsable(ctx: Contexto, alumnoId: number, responsableId: number, motivo?: string | null) {
  return db.transaction(async (tx) => {
    const [r] = await tx.delete(alumnoResponsables)
      .where(and(eq(alumnoResponsables.id, responsableId), eq(alumnoResponsables.alumnoId, alumnoId)))
      .returning();
    if (!r) throw new ErrorNegocio("La relación no existe.");
    const persona = await obtenerPersona(r.personaId, tx);
    await auditar(tx, ctx, {
      accion: "desvincular_responsable",
      entidad: "alumno",
      entidadId: r.alumnoId,
      resumen: nombreCompleto(persona),
      antes: r,
      motivo,
    });
  });
}

export type FiltrosAlumnos = {
  q?: string;
  busId?: number;
  servicioId?: number;
  estado?: EstadoAlumno | "todos";
  continuidad?: "pendiente" | "si" | "no";
  soloConDeuda?: boolean;
  incluirBusqueda?: boolean;
};

/** Listado con bus, servicio, apoderado titular y deuda vencida. */
export async function listarAlumnos(f: FiltrosAlumnos = {}) {
  const hoyStr = hoy();
  const estado = estadoAlumnoEn(hoyStr);
  const condiciones: (SQL | undefined)[] = [isNull(alumnos.eliminadoEn), isNull(personas.eliminadoEn)];
  if (f.estado && f.estado !== "todos") condiciones.push(eq(estado, f.estado));
  if (f.continuidad) condiciones.push(f.continuidad === "pendiente" ? isNull(alumnos.continua2027) : eq(alumnos.continua2027, f.continuidad === "si"));
  if (f.busId) condiciones.push(eq(alumnos.busId, f.busId));
  if (f.servicioId) condiciones.push(eq(alumnos.servicioId, f.servicioId));
  if (f.q) {
    const q = normalizarTexto(f.q);
    condiciones.push(
      or(
        sql`${personas.textoBusqueda} like ${"%" + q + "%"}`,
        sql`exists (select 1 from ${alumnoResponsables} r join ${personas} pr on pr.id = r.persona_id
                    where r.alumno_id = ${alumnos.id} and pr.texto_busqueda like ${"%" + q + "%"})`,
      ),
    );
  }
  const deuda = sql<number>`coalesce((select sum(m.monto - m.monto_pagado) from ${mensualidades} m
      where m.alumno_id = ${alumnos.id} and m.estado in ('pendiente','parcial') and m.fecha_vencimiento < ${hoyStr}), 0)::int`;
  const mesesDeuda = sql<number>`(select count(*) from ${mensualidades} m
      where m.alumno_id = ${alumnos.id} and m.estado in ('pendiente','parcial') and m.fecha_vencimiento < ${hoyStr})::int`;
  const titular = sql<string | null>`(select pr.nombres || ' ' || pr.apellidos from ${alumnoResponsables} r
      join ${personas} pr on pr.id = r.persona_id where r.alumno_id = ${alumnos.id}
      order by r.es_titular desc, r.id limit 1)`;
  const responsableBusqueda = sql<string>`coalesce((select string_agg(pr.texto_busqueda, ' ')
      from ${alumnoResponsables} r join ${personas} pr on pr.id = r.persona_id
      where r.alumno_id = ${alumnos.id} and pr.eliminado_en is null), '')`;

  const filas = await db
    .select({
      id: alumnos.id,
      personaId: personas.id,
      nombres: personas.nombres,
      apellidos: personas.apellidos,
      rut: personas.rut,
      telefono: personas.telefono,
      establecimiento: alumnos.establecimiento,
      curso: alumnos.curso,
      estado,
      continua2027: alumnos.continua2027,
      tarifaMensual: alumnos.tarifaMensual,
      busId: alumnos.busId,
      servicioId: alumnos.servicioId,
      busNumero: buses.numero,
      servicioNombre: servicios.nombre,
      titular,
      deuda,
      mesesDeuda,
      busqueda: f.incluirBusqueda ? sql<string>`concat_ws(' ', ${personas.textoBusqueda}, ${responsableBusqueda})` : sql<string>`''`,
    })
    .from(alumnos)
    .innerJoin(personas, eq(personas.id, alumnos.personaId))
    .leftJoin(buses, eq(buses.id, alumnos.busId))
    .leftJoin(servicios, eq(servicios.id, alumnos.servicioId))
    .where(and(...condiciones))
    .orderBy(asc(personas.apellidos), asc(personas.nombres), asc(alumnos.id));
  return f.soloConDeuda ? filas.filter((a) => a.deuda > 0) : filas;
}

/** Ficha completa: todo lo relacionado con el alumno en un solo lugar. */
export async function obtenerFichaAlumno(id: number) {
  const [alumno, listaMensualidades] = await Promise.all([ db.query.alumnos.findFirst({
    where: (a, { and, eq, isNull }) => and(eq(a.id, id), isNull(a.eliminadoEn)),
    with: {
      persona: true,
      bus: true,
      servicio: true,
      responsables: { with: { persona: true } },
    },
  }), db
    .select()
    .from(mensualidades)
    .where(eq(mensualidades.alumnoId, id))
    .orderBy(asc(mensualidades.periodo))]);
  if (!alumno || alumno.persona.eliminadoEn) return null;

  const idsMens = listaMensualidades.map((m) => m.id);
  const [aplicaciones, pagosAlumno, historial] = await Promise.all([
    idsMens.length ? db
        .select({
          id: pagoAplicaciones.id,
          mensualidadId: pagoAplicaciones.mensualidadId,
          monto: pagoAplicaciones.monto,
          pagoId: pagos.id,
          fechaPago: pagos.fechaPago,
          estadoVerificacion: pagos.estadoVerificacion,
        })
        .from(pagoAplicaciones)
        .innerJoin(pagos, and(eq(pagos.id, pagoAplicaciones.pagoId), isNull(pagos.anuladoEn)))
        .where(inArray(pagoAplicaciones.mensualidadId, idsMens))
    : [],
    db.query.pagos.findMany({
    where: (p, { or, eq, inArray }) =>
      or(
        eq(p.alumnoId, id),
        idsMens.length
          ? inArray(
              p.id,
              db.select({ id: pagoAplicaciones.pagoId }).from(pagoAplicaciones).where(inArray(pagoAplicaciones.mensualidadId, idsMens)),
            )
          : undefined,
      ),
    with: { pagador: true },
    orderBy: (p, { desc }) => [desc(p.fechaPago), desc(p.id)],
  }),
    db
    .select({
      id: auditoria.id,
      fecha: auditoria.fecha,
      accion: auditoria.accion,
      entidad: auditoria.entidad,
      resumen: auditoria.resumen,
      motivo: auditoria.motivo,
      cambios: auditoria.cambios,
      usuario: usuarios.nombre,
    })
    .from(auditoria)
    .leftJoin(usuarios, eq(usuarios.id, auditoria.usuarioId))
    .where(
      or(
        and(eq(auditoria.entidad, "alumno"), eq(auditoria.entidadId, String(id))),
        and(eq(auditoria.entidad, "persona"), eq(auditoria.entidadId, String(alumno.personaId))),
        idsMens.length
          ? and(eq(auditoria.entidad, "mensualidad"), inArray(auditoria.entidadId, idsMens.map(String)))
          : undefined,
      ),
    )
    .orderBy(desc(auditoria.fecha), desc(auditoria.id)),
  ]);

  const comprobantes = pagosAlumno.flatMap(p => p.documentoId == null ? [] : [p.documentoId]);
  const docs = await db
    .select()
    .from(documentos)
    .where(
      and(
        isNull(documentos.eliminadoEn),
        or(
          and(eq(documentos.entidadTipo, "alumno"), eq(documentos.entidadId, id)),
          comprobantes.length ? inArray(documentos.id, comprobantes) : undefined,
          pagosAlumno.length
            ? and(eq(documentos.entidadTipo, "pago"), inArray(documentos.entidadId, pagosAlumno.map((p) => p.id)))
            : undefined,
        ),
      ),
    );

  const hoyStr = hoy();
  const vencidas = listaMensualidades.filter(
    (m) => (m.estado === "pendiente" || m.estado === "parcial") && m.fechaVencimiento < hoyStr,
  );
  const resumen = {
    deudaVencida: vencidas.reduce((s, m) => s + m.monto - m.montoPagado, 0),
    mesesVencidos: vencidas.length,
    totalPagado: listaMensualidades.reduce((s, m) => s + m.montoPagado, 0),
    porVencer: listaMensualidades
      .filter((m) => (m.estado === "pendiente" || m.estado === "parcial") && m.fechaVencimiento >= hoyStr)
      .reduce((s, m) => s + m.monto - m.montoPagado, 0),
  };

  const estadoVigente = hoyStr >= INICIO_CONTINUIDAD_2027 && alumno.continua2027 === false ? "retirado" : alumno.estado;
  return { alumno, estadoVigente, mensualidades: listaMensualidades, aplicaciones, pagos: pagosAlumno, documentos: docs, historial, resumen };
}

/** Mensualidades con saldo de un alumno, de la más antigua a la más nueva. */
export async function mensualidadesConSaldo(alumnoId: number, tx: DbOTx = db) {
  return tx
    .select()
    .from(mensualidades)
    .where(and(eq(mensualidades.alumnoId, alumnoId), inArray(mensualidades.estado, ["pendiente", "parcial"])))
    .orderBy(asc(mensualidades.periodo));
}

export async function contarAlumnosActivos() {
  const [r] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(alumnos)
    .where(and(eq(estadoAlumnoEn(hoy()), "activo"), isNull(alumnos.eliminadoEn)));
  return r?.total ?? 0;
}

