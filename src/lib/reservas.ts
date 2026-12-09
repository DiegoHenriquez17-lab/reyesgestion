export const MONTO_RESERVA = 30_000;

export function indicaReservaPendiente(texto: string, anio: number) {
  const nota = texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const temporadas = nota.match(/\b20\d{2}\b/g);
  if (temporadas && temporadas.some((temporada) => Number(temporada) !== anio)) return false;
  if (/\b(?:no requiere reserva|reserva (?:pagada|abonada|recibida|cancelada|saldada)|sin reserva pendiente|no (?:tiene|hay) reserva pendiente)\b/.test(nota)) return false;
  if (/\breserva\b/.test(nota) && /\b(?:pagara[n]?|pagaria[n]?|paga(?:n)? en|pag[oa] (?:en|para)|otra fecha|compromiso de pago)\b/.test(nota)) return true;
  return /\breserva\b.{0,45}\b(?:pendiente|sin pagar|no pagad[ao]|por pagar|por abonar|adeuda)\b|\b(?:pendiente|falta|adeuda|debe)\b.{0,35}\breserva\b/.test(nota);
}

export function observacionReservaPendiente(anio: number, ...observaciones: (string | null)[]) {
  return observaciones.flatMap((nota) => nota?.split(/[\n;]+/) ?? []).find((nota) => indicaReservaPendiente(nota, anio))?.trim() ?? null;
}

/** Marzo de la temporada en curso o de la próxima si marzo ya pasó. */
export function periodoDeReserva(fecha: string) {
  const anio = Number(fecha.slice(0, 4));
  return `${anio + (Number(fecha.slice(5, 7)) > 3 ? 1 : 0)}-03-01`;
}

/** Las notas del propio abono ya tienen contexto de reserva. */
export function notaDelAbonoPendiente(nota: string | null, anio: number) {
  if (!nota) return null;
  return nota.split(/[\n;]+/).find(linea => {
    if (/\b(?:comprobante|voucher|documento|saldo|mensualidad)\b/i.test(linea) && !/reserva/i.test(linea)) return false;
    return indicaReservaPendiente(linea, anio) || indicaReservaPendiente("Reserva " + linea, anio);
  })?.trim() ?? null;
}
