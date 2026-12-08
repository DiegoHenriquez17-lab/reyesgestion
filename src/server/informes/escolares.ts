import "server-only";
import { and, asc, eq, gte, isNotNull, isNull, lte, or } from "drizzle-orm";
import { db, type DbOTx } from "@/server/db";
import { alumnos, buses, pagos, personas } from "@/server/db/schema";
import { leerConfig } from "@/server/configuracion";
import { hoy } from "@/server/fechas";
import { entorno } from "@/server/entorno";
import { estadoAlumnoEn, INICIO_CONTINUIDAD_2027 } from "@/server/modulos/alumnos";
import { formatearFechaHora, formatearPeriodo, formatearPesos, nombreCompleto } from "@/lib/formato";
import { finDeMes } from "@/lib/fechas";
import { formatearRut } from "@/lib/rut";
import { ESTADO_ALUMNO_ETIQUETA } from "@/lib/constantes";
import { MONTO_RESERVA, observacionReservaPendiente, periodoDeReserva } from "@/lib/reservas";
import type { FilaInforme, Informe } from "@/lib/informe";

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

export async function informeAsistencia(busId: number, periodo: string): Promise<Informe | null> {
  const fin = finDeMes(periodo);
  const [[bus], nomina, enc] = await Promise.all([
    db.select().from(buses).where(and(eq(buses.id, busId), isNull(buses.eliminadoEn))),
    db.select({ nombres: personas.nombres, apellidos: personas.apellidos, curso: alumnos.curso }).from(alumnos)
      .innerJoin(personas, eq(alumnos.personaId, personas.id))
      .where(and(eq(alumnos.busId, busId), isNull(alumnos.eliminadoEn), isNull(personas.eliminadoEn),
        or(isNull(alumnos.fechaIngreso), lte(alumnos.fechaIngreso, fin)),
        or(isNull(alumnos.fechaRetiro), gte(alumnos.fechaRetiro, periodo)),
        or(eq(estadoAlumnoEn(periodo), "activo"),
          and(eq(estadoAlumnoEn(periodo), "retirado"), isNotNull(alumnos.fechaRetiro), gte(alumnos.fechaRetiro, periodo)))))
      .orderBy(asc(personas.apellidos), asc(personas.nombres), asc(alumnos.id)),
    datosEncabezadoInforme(),
  ]);
  if (!bus) return null;
  const dias = Array.from({ length: Number(fin.slice(8)) }, (_, i) => i + 1).filter((dia) => {
    const fecha = new Date(`${periodo.slice(0, 7)}-${String(dia).padStart(2, "0")}T00:00:00Z`);
    return fecha.getUTCDay() >= 1 && fecha.getUTCDay() <= 5;
  });
  return { ...enc, codigo: "asistencia", titulo: `Asistencia · Bus ${bus.numero}`,
    subtitulo: `${formatearPeriodo(periodo)} · ${nomina.length} alumno(s) · nómina según asignaciones actuales`,
    columnas: [{ clave: "n", titulo: "N°", ancho: 5 }, { clave: "alumno", titulo: "Alumno", ancho: 33 },
      { clave: "curso", titulo: "Curso", ancho: 11 }, ...dias.map((dia) => ({ clave: `dia${dia}`, titulo: String(dia), ancho: 4 }))],
    secciones: [{ filas: nomina.map((a, i) => ({ n: i + 1, alumno: nombreCompleto(a), curso: a.curso })) }],
  };
}

export async function listarReservasYObservaciones(temporada: number, tx: DbOTx = db) {
  const periodo = `${temporada}-03-01`;
  const lista = await tx.select({ id: alumnos.id, nombres: personas.nombres, apellidos: personas.apellidos, bus: buses.numero,
      nota: alumnos.observaciones, notaPersona: personas.observaciones, reservaId: pagos.id, pago: pagos.monto, fecha: pagos.fechaPago })
      .from(alumnos).innerJoin(personas, eq(alumnos.personaId, personas.id)).leftJoin(buses, eq(alumnos.busId, buses.id))
      .leftJoin(pagos, and(eq(pagos.alumnoId, alumnos.id), eq(pagos.reservaPeriodo, periodo), isNull(pagos.anuladoEn), eq(pagos.estadoVerificacion, "verificado")))
      .where(and(isNull(alumnos.eliminadoEn), isNull(personas.eliminadoEn), or(isNotNull(pagos.id), eq(estadoAlumnoEn(periodo), "activo"))))
      .orderBy(asc(buses.numero), asc(personas.apellidos), asc(personas.nombres), asc(alumnos.id));
  return lista.map((a) => ({ ...a, observacionPendiente: a.reservaId ? null : observacionReservaPendiente(temporada, a.nota, a.notaPersona) }));
}

export async function informeReservas(anio?: number): Promise<Informe> {
  const temporada = anio && Number.isInteger(anio) && anio >= 2000 && anio <= 2100 ? anio : Number(periodoDeReserva(hoy()).slice(0, 4));
  const [lista, enc] = await Promise.all([
    listarReservasYObservaciones(temporada),
    datosEncabezadoInforme(),
  ]);
  const cobradas: FilaInforme[] = [];
  const pendientes: FilaInforme[] = [];
  for (const a of lista) {
    const base = { alumno: nombreCompleto(a), bus: a.bus, fecha: a.fecha, monto: a.pago };
    if (a.reservaId) cobradas.push({ ...base, estado: "Pagada", nota: null });
    else if (a.observacionPendiente) pendientes.push({ ...base, estado: "Revisar", nota: a.observacionPendiente });
  }
  return { ...enc, codigo: "reservas", titulo: `Reservas de marzo ${temporada}`,
    indicadores: [{ etiqueta: "Pagadas", valor: cobradas.length }, { etiqueta: "Pendientes en notas", valor: pendientes.length },
      { etiqueta: "Recaudado", valor: cobradas.reduce((s, f) => s + Number(f.monto), 0), tipo: "pesos", destacado: true },
      { etiqueta: "Abono por reserva", valor: MONTO_RESERVA, tipo: "pesos" }],
    columnas: [{ clave: "alumno", titulo: "Alumno", ancho: 35 }, { clave: "bus", titulo: "Bus" }, { clave: "estado", titulo: "Estado" },
      { clave: "fecha", titulo: "Fecha abono", tipo: "fecha" }, { clave: "monto", titulo: "Pagado", tipo: "pesos" },
      { clave: "nota", titulo: "Observación para revisar", ancho: 50 }],
    secciones: [{ titulo: "Reservas pagadas", filas: cobradas }, { titulo: "Posibles pendientes según observaciones", filas: pendientes }],
  };
}
