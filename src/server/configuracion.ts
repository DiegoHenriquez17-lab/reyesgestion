import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db, type DbOTx } from "@/server/db";
import { configuracion } from "@/server/db/schema";

/**
 * Valores iniciales de la configuración general.
 * Se copian a la tabla `configuracion` con `pnpm db:seed` y luego se editan desde la UI.
 * Este es el ÚNICO lugar donde viven estos valores por defecto.
 */
export const CONFIG_POR_DEFECTO = {
  "empresa.nombre": { valor: process.env.APP_EMPRESA || "Transportes y Turismo Reyes", descripcion: "Nombre que aparece en informes y documentos." },
  "empresa.rut": { valor: "", descripcion: "RUT de la empresa para encabezados de informes." },
  "cobranza.dia_vencimiento": { valor: 5, descripcion: "Día del mes en que vence la mensualidad (si el alumno no tiene uno propio)." },
  "cobranza.meses_cobro": {
    valor: [3, 4, 5, 6, 7, 8, 9, 10, 11],
    descripcion: "Meses del año en que se cobra mensualidad (1 = enero … 12 = diciembre).",
  },
  "conciliacion.coincidencia_minima": {
    valor: 0.5,
    descripcion: "Coincidencia mínima de nombre (0 a 1) para SUGERIR un alumno al conciliar un pago.",
  },
  "alertas.intervalo_minutos": { valor: 5, descripcion: "Cada cuántos minutos se recalculan las alertas automáticamente." },
  "comprobante.emisor_nombre": { valor: "Jorge Henríquez Millañir", descripcion: "Nombre de quien firma los comprobantes de pago." },
  "comprobante.emisor_cargo": {
    valor: "Técnico Superior Jurídico\nEncargado de Recursos Humanos",
    descripcion: "Cargo de quien firma los comprobantes (una línea por renglón).",
  },
  "notificaciones.correo_empresa": {
    valor: "",
    descripcion: "Correo de la empresa que recibe el aviso de cada alumno nuevo. Vacío = el correo de respuesta de Brevo.",
  },
  // Feriados 2027 según leyes vigentes (feriados.cl, revisado 08-12-2026) y calendario escolar Mineduc 2027 de Ñuble.
  "calendario.dias_sin_clases": {
    valor: [
      { desde: "2026-12-08", hasta: "2026-12-08", tipo: "feriado", motivo: "Inmaculada Concepción" },
      { desde: "2026-12-25", hasta: "2026-12-25", tipo: "feriado", motivo: "Navidad" },
      { desde: "2027-01-01", hasta: "2027-01-01", tipo: "feriado", motivo: "Año Nuevo" },
      { desde: "2027-03-01", hasta: "2027-03-02", tipo: "sin_clases", motivo: "Inicio del año escolar: los alumnos entran el miércoles 3" },
      { desde: "2027-03-26", hasta: "2027-03-26", tipo: "feriado", motivo: "Viernes Santo" },
      { desde: "2027-03-27", hasta: "2027-03-27", tipo: "feriado", motivo: "Sábado Santo" },
      { desde: "2027-05-01", hasta: "2027-05-01", tipo: "feriado", motivo: "Día Nacional del Trabajo" },
      { desde: "2027-05-21", hasta: "2027-05-21", tipo: "feriado", motivo: "Día de las Glorias Navales" },
      { desde: "2027-06-21", hasta: "2027-06-21", tipo: "feriado", motivo: "Día Nacional de los Pueblos Indígenas" },
      { desde: "2027-06-28", hasta: "2027-06-28", tipo: "feriado", motivo: "San Pedro y San Pablo" },
      { desde: "2027-07-05", hasta: "2027-07-16", tipo: "vacaciones", motivo: "Vacaciones de invierno (Ñuble)" },
      { desde: "2027-07-16", hasta: "2027-07-16", tipo: "feriado", motivo: "Virgen del Carmen" },
      { desde: "2027-07-19", hasta: "2027-07-20", tipo: "sin_clases", motivo: "Jornadas de evaluación y planificación (sin alumnos)" },
      { desde: "2027-08-15", hasta: "2027-08-15", tipo: "feriado", motivo: "Asunción de la Virgen" },
      { desde: "2027-08-20", hasta: "2027-08-20", tipo: "feriado", motivo: "Natalicio de O'Higgins (Chillán y Chillán Viejo)" },
      { desde: "2027-09-17", hasta: "2027-09-17", tipo: "feriado", motivo: "Feriado adicional de Fiestas Patrias" },
      { desde: "2027-09-18", hasta: "2027-09-18", tipo: "feriado", motivo: "Independencia Nacional" },
      { desde: "2027-09-19", hasta: "2027-09-19", tipo: "feriado", motivo: "Día de las Glorias del Ejército" },
      { desde: "2027-10-11", hasta: "2027-10-11", tipo: "feriado", motivo: "Encuentro de Dos Mundos" },
      { desde: "2027-10-31", hasta: "2027-10-31", tipo: "feriado", motivo: "Día de las Iglesias Evangélicas y Protestantes" },
      { desde: "2027-11-01", hasta: "2027-11-01", tipo: "feriado", motivo: "Día de Todos los Santos" },
      { desde: "2027-12-08", hasta: "2027-12-08", tipo: "feriado", motivo: "Inmaculada Concepción" },
      { desde: "2027-12-25", hasta: "2027-12-25", tipo: "feriado", motivo: "Navidad" },
    ],
    descripcion: "Días sin clases (feriados, vacaciones y jornadas sin alumnos). Las listas de asistencia los marcan y no ponen casillas.",
  },
} as const satisfies Record<string, { valor: unknown; descripcion: string }>;

export type ClaveConfig = keyof typeof CONFIG_POR_DEFECTO;
type ValorConfig<K extends ClaveConfig> = (typeof CONFIG_POR_DEFECTO)[K]["valor"] extends readonly number[]
  ? number[]
  : (typeof CONFIG_POR_DEFECTO)[K]["valor"] extends number
    ? number
    : (typeof CONFIG_POR_DEFECTO)[K]["valor"] extends string
      ? string
      : unknown;

export async function leerConfig<K extends ClaveConfig>(clave: K, tx: DbOTx = db): Promise<ValorConfig<K>> {
  const [fila] = await tx.select().from(configuracion).where(eq(configuracion.clave, clave));
  return (fila?.valor ?? CONFIG_POR_DEFECTO[clave].valor) as ValorConfig<K>;
}

export async function leerVariasConfig(claves: ClaveConfig[]) {
  const filas = await db.select().from(configuracion).where(inArray(configuracion.clave, claves));
  const mapa = new Map(filas.map((f) => [f.clave, f.valor]));
  return Object.fromEntries(claves.map((c) => [c, mapa.get(c) ?? CONFIG_POR_DEFECTO[c].valor])) as Record<
    ClaveConfig,
    unknown
  >;
}

export async function guardarConfig(clave: string, valor: unknown, usuarioId: number | null, tx: DbOTx = db) {
  await tx
    .insert(configuracion)
    .values({ clave, valor, actualizadoPor: usuarioId })
    .onConflictDoUpdate({
      target: configuracion.clave,
      set: { valor, actualizadoPor: usuarioId, actualizadoEn: new Date() },
    });
}
