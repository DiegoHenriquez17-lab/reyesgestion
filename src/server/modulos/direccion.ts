import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/server/db";
import { estadoAlumnoEn } from "./alumnos";
import { datosGerencia, type Gerencia } from "./gerencia";
import { hoy } from "@/server/fechas";
import { finDeMes, sumarDias } from "@/lib/fechas";
import { formatearPeriodo, formatearFecha } from "@/lib/formato";
import { datosEncabezadoInforme } from "@/server/informes/escolares";
import type { Informe } from "@/lib/informe";

export async function flotaDireccion() {
  return db.execute<{
    id: number;
    numero: string;
    patente: string | null;
    conductor: string | null;
    activo: boolean;
    capacidad: number | null;
  }>(sql`
 select id,numero,patente,conductor_nomina conductor,activo,capacidad from buses where eliminado_en is null order by length(numero),numero`);
}

export async function controlDireccion() {
  const fecha = hoy();
  const [r] = await db.execute<{
    conductores: number;
    vencidos: number;
    proximos: number;
    viajes: number;
    cotizaciones: number;
    contratos: number;
  }>(sql`
 with ultimos as (
 select dc.fecha_vencimiento vence from documentos_control dc
 left join buses b on b.id=dc.bus_id left join conductores c on c.id=dc.conductor_id
 left join personas p on p.id=c.persona_id
 where dc.eliminado_en is null and b.eliminado_en is null and p.eliminado_en is null)
 select count(*) filter(where vence<${fecha})::int vencidos,
 count(*) filter(where vence between ${fecha} and ${sumarDias(fecha, 60)})::int proximos,
 (select count(*)::int from conductores where activo) conductores,
 (select count(*)::int from viajes where estado='programado' and fecha>=${fecha}) viajes,
 (select count(*)::int from cotizaciones where estado='pendiente') cotizaciones,
 (select count(*)::int from contratos where activo and fecha_vencimiento between ${fecha} and ${sumarDias(fecha, 30)}) contratos
 from ultimos`);
  return r;
}

export async function choferes() {
  return db.execute<{ id: number; nombre: string; clase: string | null; activo: boolean; licencia: string | null }>(sql`
 select c.id,concat_ws(' ',p.nombres,p.apellidos) nombre,c.clase_licencia clase,c.activo,
 (select max(fecha_vencimiento) from documentos_control d where d.conductor_id=c.id and d.tipo='Licencia' and d.eliminado_en is null) licencia
 from conductores c join personas p on p.id=c.persona_id where p.eliminado_en is null order by c.activo desc,nombre`);
}

export async function documentosDireccion(tipo: "bus" | "conductor", bus = 0) {
  return db.execute<{
    id: number;
    titular: number;
    numero: string;
    tipo: string;
    vence: string;
    archivo: number | null;
    nombre: string | null;
    ruta: string | null;
    tamano: number | null;
    hash: string | null;
  }>(sql`
 select dc.id,coalesce(dc.bus_id,dc.conductor_id) titular,coalesce(b.numero,'') numero,dc.tipo,dc.fecha_vencimiento vence,
 d.id archivo,d.nombre_original nombre,d.ruta,d.tamano,d.sha256 hash
 from documentos_control dc left join buses b on b.id=dc.bus_id
 left join conductores c on c.id=dc.conductor_id left join personas p on p.id=c.persona_id
 left join documentos d on d.id=dc.documento_id and d.eliminado_en is null
 where dc.eliminado_en is null and ${tipo === "bus" ? sql`b.id is not null and b.eliminado_en is null` : sql`c.id is not null and p.eliminado_en is null`}
 ${bus ? sql`and dc.bus_id=${bus}` : sql``}
 order by length(b.numero),b.numero,dc.tipo,dc.fecha_vencimiento desc,dc.id desc`);
}

export async function vouchersDireccion(bus: number, mes: string) {
  const desde = mes + "-01";
  return db.execute<{
    id: number;
    numero: string;
    tipo: string;
    vence: string;
    nombre: string;
    ruta: string;
    hash: string;
    bus: number | null;
  }>(sql`
 select p.id,coalesce(b.numero,'Sin asignar') numero,p.medio tipo,p.fecha_pago vence,
 d.nombre_original nombre,d.ruta,d.sha256 hash,coalesce(p.bus_registro_id,a.bus_id) bus
 from pagos p join documentos d on d.id=p.documento_id and d.eliminado_en is null
 left join alumnos a on a.id=p.alumno_id left join buses b on b.id=coalesce(p.bus_registro_id,a.bus_id)
 where p.anulado_en is null and p.fecha_pago between ${desde} and ${finDeMes(desde)}
 ${bus ? sql`and coalesce(p.bus_registro_id,a.bus_id)=${bus}` : sql``}
 order by b.numero,p.id`);
}

export async function alumnosDireccion(bus: number, texto = "") {
  const palabras = texto.trim().split(/\s+/).filter(Boolean).slice(0, 6);
  return db.execute<{
    id: number;
    alumno: string;
    bus: string | null;
    curso: string | null;
    colegio: string | null;
    tarifa: number | null;
  }>(sql`
 select alumnos.id,concat_ws(' ',p.nombres,p.apellidos) alumno,b.numero bus,alumnos.curso,alumnos.establecimiento colegio,alumnos.tarifa_mensual tarifa
 from alumnos join personas p on p.id=alumnos.persona_id left join buses b on b.id=alumnos.bus_id
 where alumnos.eliminado_en is null and p.eliminado_en is null and ${estadoAlumnoEn(hoy())}='activo'
 ${bus ? sql`and alumnos.bus_id=${bus}` : sql``}
 ${sql.join(
   palabras.map(
     (w) => sql` and strpos(f_unaccent(lower(concat_ws(' ',p.nombres,p.apellidos))),f_unaccent(lower(${w})))>0`,
   ),
   sql` `,
 )}
 order by p.apellidos,p.nombres,alumnos.id`);
}

export function resumenEjecutivo(d: Gerencia, enc: Pick<Informe, "empresa" | "generadoEn">): Informe {
  return {
    ...enc,
    codigo: "direccion",
    titulo: "Resumen ejecutivo · " + formatearPeriodo(d.inicio) + (d.numero ? " · Bus " + d.numero : ""),
    subtitulo:
      "Caja al " +
      formatearFecha(d.hasta) +
      " · Alumnos activos al " +
      formatearFecha(d.corte) +
      " · Reservas de marzo " +
      d.temporada +
      " acumuladas, sin sumarlas otra vez a caja.",
    indicadores: [
      { etiqueta: "Cobros", valor: d.cobrado, tipo: "pesos" },
      { etiqueta: "Salidas", valor: d.gasto, tipo: "pesos" },
      { etiqueta: "Saldo registrado", valor: d.saldo, tipo: "pesos", destacado: true },
      { etiqueta: "Reservas pagadas", valor: d.confirmadas },
      { etiqueta: "Monto reservado", valor: d.reservado, tipo: "pesos" },
      ...d.medios.map((m) => ({ etiqueta: m.nombre, valor: m.monto, tipo: "pesos" as const })),
    ],
    columnas: [
      { clave: "bus", titulo: "Bus" },
      { clave: "n", titulo: "Alumnos", tipo: "numero" },
      { clave: "ocupados", titulo: "Asignados", tipo: "numero" },
      { clave: "capacidad", titulo: "Asientos", tipo: "numero" },
      { clave: "reservas", titulo: "Pagadas", tipo: "numero" },
      { clave: "reservado", titulo: "Reservado", tipo: "pesos" },
      { clave: "ingreso", titulo: "Cobros", tipo: "pesos" },
      { clave: "costo", titulo: "Salidas", tipo: "pesos" },
      { clave: "saldo", titulo: "Saldo", tipo: "pesos" },
    ],
    secciones: [
      {
        filas: d.filas.map(({ numero: bus, n, ocupados, capacidad, reservas, reservado, ingreso, costo, saldo }) => ({
          bus,
          n,
          ocupados,
          capacidad,
          reservas,
          reservado,
          ingreso,
          costo,
          saldo,
        })),
      },
    ],
    totalGeneral: {
      bus: "TOTAL",
      n: d.alumnos,
      ocupados: d.filas.reduce((s, b) => s + b.ocupados, 0),
      reservas: d.confirmadas,
      reservado: d.reservado,
      ingreso: d.cobrado,
      costo: d.gasto,
      saldo: d.saldo,
    },
    notas: [`Asignados para marzo ${d.temporada} incluye a los alumnos con reserva pendiente. Pagadas cuenta solo las reservas cobradas.`,
      "El saldo considera cobros confirmados, gastos registrados, mantenciones y devoluciones realizadas."],
  };
}
export async function informeDireccion(tipo: string, mes: string, bus: number, q: string): Promise<Informe | null> {
  const enc = await datosEncabezadoInforme();
  if (tipo === "resumen") {
    const d = await datosGerencia(mes, bus);
    return bus !== d.bus ? null : resumenEjecutivo(d, enc);
  }
  const flota = await flotaDireccion();
  const b = flota.find((x) => x.id === bus);
  if (bus && !b) return null;
  const filas = await alumnosDireccion(bus, q);
  return {
    ...enc,
    codigo: "nomina",
    titulo: "Alumnos activos" + (b ? " · Bus " + b.numero : " · Toda la flota"),
    subtitulo: filas.length + " alumnos al " + formatearFecha(hoy()) + (q ? " · Búsqueda por nombre" : ""),
    columnas: [
      { clave: "alumno", titulo: "Alumno", ancho: 44 },
      { clave: "bus", titulo: "Bus" },
      { clave: "curso", titulo: "Curso" },
      { clave: "colegio", titulo: "Establecimiento", ancho: 42 },
      { clave: "tarifa", titulo: "Tarifa", tipo: "pesos" },
    ],
    secciones: [{ filas }],
  };
}
