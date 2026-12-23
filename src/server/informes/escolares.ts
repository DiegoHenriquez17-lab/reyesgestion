import "server-only";
import { and, asc, eq, gte, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db, type DbOTx } from "@/server/db";
import { acuerdosReserva, alumnos, buses, importaciones, importacionFilas, pagos, personas } from "@/server/db/schema";
import { leerConfig } from "@/server/configuracion";
import { hoy } from "@/server/fechas";
import { entorno } from "@/server/entorno";
import { estadoAlumnoEn, INICIO_CONTINUIDAD_2027 } from "@/server/modulos/alumnos";
import { formatearFecha, formatearFechaHora, formatearPesos, nombreCompleto } from "@/lib/formato";
import { finDeMes, semanaDeAsistencia } from "@/lib/fechas";
import { describirDiaSinClases, diaCorto, diasHabiles, leerDiasSinClases, TIPO_DIA_SIN_CLASES } from "@/lib/calendario";
import { formatearRut } from "@/lib/rut";
import { coincide, porMedio, resumenMedios, tituloFiltro, total, type FiltrosRendicion } from "@/lib/rendicion";
import { ESTADO_ALUMNO_ETIQUETA, MEDIO_PAGO_ETIQUETA } from "@/lib/constantes";
import { notaDelAbonoPendiente, observacionReservaPendiente, periodoDeReserva } from "@/lib/reservas";
import type { FilaInforme, Informe } from "@/lib/informe";
import { disponibilidad, resumenCupos } from "@/lib/cupos";

export async function datosEncabezadoInforme() {
  return { empresa: String(await leerConfig("empresa.nombre")), generadoEn: formatearFechaHora(new Date(), entorno.APP_TIMEZONE) };
}

export async function fichaImprimible(id: number): Promise<Informe | null> {
  const ficha = await db.query.alumnos.findFirst({
    where: (a, { and, eq, isNull }) => and(eq(a.id, id), isNull(a.eliminadoEn)),
    with: { persona: true, bus: true, servicio: true, responsables: { with: { persona: true } } },
  });
  if (!ficha || ficha.persona.eliminadoEn) return null;
  const { persona: p } = ficha;
  const datos = (entradas: [string, string | null][]) => entradas.map(([campo, valor]) => ({ campo, valor: valor || "—" }));
  const estado = hoy() >= INICIO_CONTINUIDAD_2027 && ficha.continua2027 === false ? "retirado" : ficha.estado;
  return {
    ...await datosEncabezadoInforme(), codigo: "ficha_alumno", titulo: "Ficha del alumno", subtitulo: nombreCompleto(p),
    columnas: [{ clave: "campo", titulo: "Campo", ancho: 24 }, { clave: "valor", titulo: "Información", ancho: 55 }],
    secciones: [
      { titulo: "Datos del alumno y transporte", filas: datos([
        ["RUT", p.rut && formatearRut(p.rut)], ["Domicilio", [p.direccion, p.comuna].filter(Boolean).join(", ")],
        ["Establecimiento", ficha.establecimiento], ["Curso", ficha.curso],
        ["Bus", ficha.bus ? `Bus ${ficha.bus.numero} · ${ficha.bus.patente ?? ""}`.replace(/ · $/, "") : null],
        ["Servicio", ficha.servicio?.nombre ?? null], ["Estado", ESTADO_ALUMNO_ETIQUETA[estado]],
        ["Tarifa mensual", ficha.tarifaMensual == null ? null : formatearPesos(ficha.tarifaMensual)],
        ["Observaciones", ficha.observaciones],
      ]) },
      ...ficha.responsables.filter((r) => !r.persona.eliminadoEn).sort((a, b) => Number(b.esTitular) - Number(a.esTitular))
        .map(({ persona, parentesco, esTitular, esApoderado }) => ({
          titulo: esTitular ? "Apoderado titular" : esApoderado ? "Apoderado" : "Responsable de pago",
          filas: datos([["Nombre", nombreCompleto(persona)], ["Parentesco", parentesco], ["Teléfono", persona.telefono], ["Correo", persona.email]]),
        })),
    ],
  };
}

export async function informeAsistencia(busId: number, periodo: string, fin = finDeMes(periodo)) {
  // Las nóminas importadas en un solo campo conservan el orden del documento.
  // Si la ficha se corrigió después, prevalecen sus campos actuales.
  const nombreNomina = sql<string>`case when exists (
    select 1 from ${importacionFilas} f join ${importaciones} i on i.id = f.importacion_id
    where f.resultado_id = ${alumnos.id} and i.destino = 'alumnos' and f.estado = 'aplicada'
      and f_unaccent(lower(trim(coalesce(f.datos_originales->>'alumno_nombre_completo',
        (select f.datos_originales->>campo.key from jsonb_each_text(i.mapeo) campo where campo.value = 'alumno_nombre_completo'
          and nullif(trim(f.datos_originales->>campo.key), '') is not null order by length(f.datos_originales->>campo.key) desc limit 1))))) =
        f_unaccent(lower(trim(concat_ws(' ', ${personas.nombres}, ${personas.apellidos}))))
  ) then trim(concat_ws(' ', ${personas.nombres}, ${personas.apellidos}))
    else trim(concat_ws(' ', ${personas.apellidos}, ${personas.nombres})) end`;
  const [[bus], nomina, enc, calendario] = await Promise.all([
    db.select().from(buses).where(and(eq(buses.id, busId), isNull(buses.eliminadoEn))),
    db.select({ nombre: nombreNomina, curso: alumnos.curso }).from(alumnos)
      .innerJoin(personas, eq(alumnos.personaId, personas.id))
      .where(and(eq(alumnos.busId, busId), isNull(alumnos.eliminadoEn), isNull(personas.eliminadoEn),
        or(isNull(alumnos.fechaIngreso), lte(alumnos.fechaIngreso, fin)),
        or(isNull(alumnos.fechaRetiro), gte(alumnos.fechaRetiro, periodo)),
        or(eq(estadoAlumnoEn(periodo), "activo"),
          and(eq(estadoAlumnoEn(periodo), "retirado"), isNotNull(alumnos.fechaRetiro), gte(alumnos.fechaRetiro, periodo)))))
      .orderBy(sql`f_unaccent(lower(${nombreNomina}))`, asc(alumnos.id)),
    datosEncabezadoInforme(),
    leerConfig("calendario.dias_sin_clases"),
  ]);
  if (!bus) return null;
  // Lunes a viernes del rango; las semanas completas sin clases (p. ej. vacaciones de invierno) no se imprimen.
  const todos = diasHabiles(periodo, fin, leerDiasSinClases(calendario));
  const semanasConClases = new Set(todos.filter((d) => !d.sinClases).map((d) => semanaDeAsistencia(d.fecha).inicio));
  const dias = todos.filter((d) => semanasConClases.has(semanaDeAsistencia(d.fecha).inicio));
  const diasConClases = dias.filter((d) => !d.sinClases).length;
  const rango = formatearFecha(periodo) + " al " + formatearFecha(fin);
  const sinClases = (fila: FilaInforme) => Object.assign(fila, Object.fromEntries(dias.filter((d) => d.sinClases).map((d) => [d.fecha, "—"])));
  return { ...enc, numeroBus: bus.numero, conductor: bus.conductorNomina, dias, diasConClases, codigo: "asistencia", titulo: `Asistencia · Bus ${bus.numero}`,
    subtitulo: `${rango} · ${nomina.length} alumno(s) · ${diasConClases} día(s) con clases · nómina según asignaciones actuales`,
    columnas: [{ clave: "n", titulo: "N°", ancho: 5 }, { clave: "alumno", titulo: "Alumno", ancho: 40 },
      { clave: "curso", titulo: "Curso", ancho: 13 }, ...dias.map((d) => ({ clave: d.fecha,
        titulo: `${diaCorto(d.fecha)} ${formatearFecha(d.fecha).slice(0, 5)}${d.sinClases ? `
${TIPO_DIA_SIN_CLASES[d.sinClases.tipo]}` : ""}`, ancho: d.sinClases ? 11 : 9 }))],
    secciones: [{ filas: nomina.map((a, i) => sinClases({ n: i + 1, alumno: a.nombre, curso: a.curso })) }],
    notas: dias.filter((d) => d.sinClases).map((d) => "Sin clases · " + describirDiaSinClases(d)),
  };
}

export async function listarReservasYObservaciones(temporada: number, tx: DbOTx = db, busId?: number) {
  const periodo = `${temporada}-03-01`;
  const lista = await tx
    .select({
      id: alumnos.id,
      nombres: personas.nombres,
      apellidos: personas.apellidos,
      bus: buses.numero,
      // Una reserva histórica puede seguir en caja aunque el alumno ya no viaje.
      ocupaCupo: sql<boolean>`${estadoAlumnoEn(periodo)} = 'activo'
        and ${buses.id} is not null and ${buses.eliminadoEn} is null
        and (${alumnos.fechaRetiro} is null or ${alumnos.fechaRetiro} >= ${periodo}::date)`,
      fechaAcuerdo: acuerdosReserva.fecha,
      montoAcuerdo: acuerdosReserva.monto,
      notaAcuerdo: acuerdosReserva.observaciones,
      cumplido: acuerdosReserva.cumplidoEn,
      medio: pagos.medio,
      capacidad: buses.capacidad,
      busId: alumnos.busId,
      notaPago: pagos.observaciones,
      nota: alumnos.observaciones,
      notaPersona: personas.observaciones,
      reservaId: pagos.id,
      pago: pagos.monto,
      fecha: pagos.fechaPago,
    })
    .from(alumnos)
    .innerJoin(personas, eq(alumnos.personaId, personas.id))
    .leftJoin(buses, eq(alumnos.busId, buses.id))
    .leftJoin(acuerdosReserva, and(eq(acuerdosReserva.alumnoId, alumnos.id), eq(acuerdosReserva.periodo, periodo)))
    .leftJoin(
      pagos,
      and(
        eq(pagos.alumnoId, alumnos.id),
        eq(pagos.reservaPeriodo, periodo),
        isNull(pagos.anuladoEn),
        eq(pagos.estadoVerificacion, "verificado"),
      ),
    )
    .where(
      and(
        isNull(alumnos.eliminadoEn),
        isNull(personas.eliminadoEn),
        busId == null ? undefined : eq(alumnos.busId, busId),
        or(isNotNull(pagos.id), eq(estadoAlumnoEn(periodo), "activo")),
      ),
    )
    .orderBy(asc(buses.numero), asc(personas.apellidos), asc(personas.nombres), asc(alumnos.id));
  const corte = hoy();
  return lista.map((a) => ({
    ...a,
    programada: Boolean(a.fechaAcuerdo && !a.cumplido && !a.reservaId),
    observacionPendiente:
      a.fecha && a.fecha > corte
        ? "Fecha de pago futura. Confirma si es un acuerdo pendiente."
        : (notaDelAbonoPendiente(a.notaPago, temporada) ??
          (a.cumplido ? null : observacionReservaPendiente(temporada, a.nota, a.notaPersona))),
  }));
}

type ListaReservas = Awaited<ReturnType<typeof listarReservasYObservaciones>>;
export type CuposBus = ReturnType<typeof resumenCupos> & {
  numero: string; capacidad: number | null; confirmadas: number; monto: number;
};
export function cuposReservados(lista: ListaReservas): Map<number, CuposBus> {
  const grupos = new Map<number, ListaReservas>();
  for (const a of lista) {
    if (!a.busId || !a.bus) continue;
    const grupo = grupos.get(a.busId) ?? [];
    grupo.push(a);
    grupos.set(a.busId, grupo);
  }
  return new Map(Array.from(grupos, ([id, filas]) => {
    const pagadas = filas.filter(a => a.reservaId && !a.observacionPendiente);
    return [id, {
      numero: filas[0].bus!, capacidad: filas[0].capacidad, ...resumenCupos(filas),
      confirmadas: pagadas.length, monto: pagadas.reduce((s, a) => s + (a.pago ?? 0), 0),
    }] as const;
  }));
}
export async function informeReservas(anio?: number, f: FiltrosRendicion = {}): Promise<Informe> {
  const temporada =
    anio && Number.isInteger(anio) && anio >= 2000 && anio <= 2100 ? anio : Number(periodoDeReserva(hoy()).slice(0, 4));
  const [lista, enc] = await Promise.all([listarReservasYObservaciones(temporada), datosEncabezadoInforme()]);
  const grupo = f.bus ? lista.filter(a => a.bus === f.bus) : lista;
  const { ocupados } = resumenCupos(grupo);
  const cupos = f.bus ? disponibilidad(ocupados, grupo[0]?.capacidad ?? null) : `${ocupados} alumnos con bus asignado`;
  const corte = hoy();
  const sinRegistro: FilaInforme[] = [],
    cobradas: FilaInforme[] = [],
    revisar: FilaInforme[] = [],
    pendientes: FilaInforme[] = [];
  for (const a of lista) {
    const medio = a.medio ? MEDIO_PAGO_ETIQUETA[a.medio] : null;
    const estado = a.programada || a.observacionPendiente ? "pendiente" : a.reservaId ? "confirmado" : "sin_registro";
    if (!coincide(f, a.bus, medio, estado)) continue;
    const base = { alumno: nombreCompleto(a), bus: a.bus, fecha: a.fecha, monto: a.pago, medio };
    if (estado === "sin_registro") sinRegistro.push({ ...base, estado: "Sin registro", nota: null });
    else if (a.programada)
      pendientes.push({
        ...base,
        fecha: a.fechaAcuerdo,
        monto: a.montoAcuerdo,
        estado: a.fechaAcuerdo && a.fechaAcuerdo < corte ? "Fecha pasada" : "Acordada",
        nota: a.notaAcuerdo,
      });
    else if (a.observacionPendiente)
      revisar.push({
        ...base,
        estado: a.reservaId ? "Por revisar" : "Pendiente en nota",
        nota: a.observacionPendiente,
      });
    else if (a.reservaId) cobradas.push({ ...base, estado: "Pagada", nota: null });
  }
  const secciones = porMedio(cobradas, "alumno");
  if (sinRegistro.length)
    secciones.push({ titulo: "Sin reserva registrada · No implica deuda", filas: sinRegistro });
  if (pendientes.length)
    secciones.push({
      titulo: "Acuerdos por cobrar · Sin ingreso registrado",
      filas: pendientes,
      subtotal: { alumno: "Total acordado", monto: total(pendientes) },
    });
  if (revisar.length) secciones.push({ titulo: "Por revisar · Importes excluidos de lo recaudado", filas: revisar });
  return {
    ...enc,
    codigo: "reservas",
    titulo: `Reservas de marzo ${temporada}${f.bus ? " · Bus " + f.bus : ""}`,
    subtitulo:
      tituloFiltro(f) +
      " · " + cupos + " (sin filtros de pago). Los acuerdos no suman a la recaudación.",
    indicadores: [
      { etiqueta: "Reservas pagadas", valor: cobradas.length },
      { etiqueta: "Recaudado", valor: total(cobradas), tipo: "pesos", destacado: true },
      ...resumenMedios(cobradas),
      { etiqueta: "Acuerdos pendientes", valor: pendientes.length },
      { etiqueta: "Por cobrar acordado", valor: total(pendientes), tipo: "pesos" },
      { etiqueta: "Por revisar", valor: revisar.length },
      ...(!f.medio && (!f.estado || f.estado === "sin_registro")
        ? [{ etiqueta: "Sin registro", valor: sinRegistro.length }]
        : []),
    ],
    columnas: [
      { clave: "alumno", titulo: "Alumno", ancho: 35 },
      { clave: "bus", titulo: "Bus" },
      { clave: "estado", titulo: "Estado", ancho: 19 },
      { clave: "medio", titulo: "Medio", ancho: 18 },
      { clave: "fecha", titulo: "Pago / acuerdo", tipo: "fecha", ancho: 17 },
      { clave: "monto", titulo: "Monto", tipo: "pesos", ancho: 15 },
      { clave: "nota", titulo: "Observación", ancho: 45 },
    ],
    secciones,
    totalGeneral: { alumno: "TOTAL COBRADO", monto: total(cobradas) },
  };
}
