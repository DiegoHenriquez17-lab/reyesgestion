/**
 * Calendario escolar: días hábiles (lunes a viernes) en que NO hay clases.
 * La lista vive en la configuración `calendario.dias_sin_clases` y se edita en
 * Configuración → Calendario escolar. Aquí solo se interpreta.
 */
import { esFechaIso, sumarDias, type FechaIso } from "./fechas";

export const TIPO_DIA_SIN_CLASES = { feriado: "Feriado", vacaciones: "Vacaciones", sin_clases: "Sin clases" } as const;
export type TipoDiaSinClases = keyof typeof TIPO_DIA_SIN_CLASES;

export type DiaSinClases = { desde: FechaIso; hasta: FechaIso; tipo: TipoDiaSinClases; motivo: string };

/** Día hábil de una lista de asistencia; `sinClases` indica por qué no hay clases ese día. */
export type DiaAsistencia = { fecha: FechaIso; sinClases: DiaSinClases | null };

const DIAS_CORTOS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

export function diaSemana(fecha: FechaIso) {
  return new Date(fecha + "T12:00:00Z").getUTCDay();
}

export function diaCorto(fecha: FechaIso) {
  return DIAS_CORTOS[diaSemana(fecha)];
}

function esTipo(valor: unknown): valor is TipoDiaSinClases {
  return typeof valor === "string" && valor in TIPO_DIA_SIN_CLASES;
}

/** Valida lo guardado en la configuración y descarta entradas dañadas (nunca rompe una descarga). */
export function leerDiasSinClases(valor: unknown): DiaSinClases[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap((e) => {
    if (!e || typeof e !== "object") return [];
    const { desde, hasta = desde, tipo, motivo } = e as Record<string, unknown>;
    if (!esFechaIso(desde) || !esFechaIso(hasta) || hasta < desde || !esTipo(tipo) || typeof motivo !== "string" || !motivo.trim()) return [];
    return [{ desde, hasta, tipo, motivo: motivo.trim() }];
  });
}

/** Un feriado prevalece sobre unas vacaciones que lo contengan (es el dato más preciso). */
export function motivoSinClases(fecha: FechaIso, lista: DiaSinClases[]): DiaSinClases | null {
  const coincidencias = lista.filter((d) => d.desde <= fecha && fecha <= d.hasta);
  return coincidencias.find((d) => d.tipo === "feriado") ?? coincidencias[0] ?? null;
}

/** Lunes a viernes entre dos fechas (inclusive), marcando los días sin clases. */
export function diasHabiles(inicio: FechaIso, fin: FechaIso, lista: DiaSinClases[]): DiaAsistencia[] {
  const dias: DiaAsistencia[] = [];
  for (let fecha = inicio; fecha <= fin; fecha = sumarDias(fecha, 1)) {
    const dia = diaSemana(fecha);
    if (dia >= 1 && dia <= 5) dias.push({ fecha, sinClases: motivoSinClases(fecha, lista) });
  }
  return dias;
}

export function describirDiaSinClases(d: DiaAsistencia) {
  if (!d.sinClases) return "";
  const [, m, dia] = d.fecha.split("-");
  return `${diaCorto(d.fecha)} ${dia}/${m}: ${d.sinClases.motivo}`;
}

/* ───────── Edición como texto: una línea por día o rango ─────────
 *   2027-05-21 | feriado | Día de las Glorias Navales
 *   2027-07-05 al 2027-07-16 | vacaciones | Vacaciones de invierno
 */

export function calendarioATexto(lista: DiaSinClases[]) {
  return [...lista]
    .sort((a, b) => a.desde.localeCompare(b.desde) || a.hasta.localeCompare(b.hasta))
    .map((d) => `${d.desde === d.hasta ? d.desde : `${d.desde} al ${d.hasta}`} | ${d.tipo} | ${d.motivo}`)
    .join("\n");
}

const TIPO_POR_TEXTO: Record<string, TipoDiaSinClases> = {
  feriado: "feriado",
  vacaciones: "vacaciones",
  vacacion: "vacaciones",
  "sin clases": "sin_clases",
  sin_clases: "sin_clases",
};

export function textoACalendario(texto: string): { lista: DiaSinClases[]; errores: string[] } {
  const lista: DiaSinClases[] = [];
  const errores: string[] = [];
  texto.split(/\r?\n/).forEach((linea, i) => {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith("#")) return;
    const partes = limpia.split("|").map((p) => p.trim());
    const fechas = /^(\d{4}-\d{2}-\d{2})(?:\s+al\s+(\d{4}-\d{2}-\d{2}))?$/i.exec(partes[0] ?? "");
    const tipo = TIPO_POR_TEXTO[(partes[1] ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()];
    const motivo = partes.slice(2).join(" | ").trim();
    const desde = fechas?.[1];
    const hasta = fechas?.[2] ?? desde;
    if (partes.length < 3 || !desde || !hasta || !esFechaIso(desde) || !esFechaIso(hasta) || hasta < desde) {
      errores.push(`Línea ${i + 1}: usa «AAAA-MM-DD | tipo | motivo» o «AAAA-MM-DD al AAAA-MM-DD | tipo | motivo».`);
    } else if (!tipo) {
      errores.push(`Línea ${i + 1}: el tipo debe ser feriado, vacaciones o sin clases.`);
    } else if (!motivo || motivo.length > 100) {
      errores.push(`Línea ${i + 1}: escribe el motivo (máximo 100 caracteres).`);
    } else {
      lista.push({ desde, hasta, tipo, motivo });
    }
  });
  return { lista, errores };
}
