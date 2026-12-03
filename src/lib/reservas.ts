export const MONTO_RESERVA = 30_000;

/** Marzo de la temporada en curso o de la próxima si marzo ya pasó. */
export function periodoDeReserva(fecha: string) {
  const anio = Number(fecha.slice(0, 4));
  return `${anio + (Number(fecha.slice(5, 7)) > 3 ? 1 : 0)}-03-01`;
}
