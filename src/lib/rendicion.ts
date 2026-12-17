import { MEDIOS_PAGO, MEDIO_PAGO_ETIQUETA, type MedioPago } from "./constantes";
import type { FilaInforme, Indicador, SeccionInforme } from "./informe";

export const CON_RENDICION = [
  "reservas",
  "pagos_recibidos",
  "pagos_alumno",
  "pagos_apoderado",
  "por_verificar",
  "por_conciliar",
  "comprobantes",
  "vouchers",
];
export type FiltrosRendicion = { bus?: string; medio?: string; estado?: string };
export const estadosRendicion = {
  confirmado: "Confirmados",
  pendiente: "Pendientes y por revisar",
  sin_registro: "Sin reserva registrada",
  excluido: "Anulados o rechazados",
};
export type EstadoRendicion = keyof typeof estadosRendicion;

export function coincide(f: FiltrosRendicion, bus: string | null, medio: string | null, estado: EstadoRendicion) {
  return (
    (!f.bus || f.bus === bus) &&
    (!f.medio || (MEDIOS_PAGO.includes(f.medio as MedioPago) && MEDIO_PAGO_ETIQUETA[f.medio as MedioPago] === medio)) &&
    (!f.estado || f.estado === estado)
  );
}
export function tituloFiltro(f: FiltrosRendicion) {
  return [
    f.bus ? "Bus " + f.bus : "Todos los buses",
    f.medio ? MEDIO_PAGO_ETIQUETA[f.medio as MedioPago] : null,
    f.estado ? estadosRendicion[f.estado as EstadoRendicion] : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function total(filas: FilaInforme[]) {
  return filas.reduce((s, f) => s + Number(f.monto ?? 0), 0);
}
export function resumenMedios(filas: FilaInforme[]): Indicador[] {
  return MEDIOS_PAGO.flatMap((m) => {
    const etiqueta = MEDIO_PAGO_ETIQUETA[m];
    const grupo = filas.filter((f) => f.medio === etiqueta);
    return grupo.length
      ? [{ etiqueta: etiqueta + " (" + grupo.length + ")", valor: total(grupo), tipo: "pesos" as const }]
      : [];
  });
}
export function porMedio(filas: FilaInforme[], campo: string): SeccionInforme[] {
  return MEDIOS_PAGO.flatMap((m) => {
    const medio = MEDIO_PAGO_ETIQUETA[m];
    const grupo = filas.filter((f) => f.medio === medio);
    return grupo.length
      ? [
          {
            titulo: medio + " · " + grupo.length,
            filas: grupo,
            subtotal: { [campo]: "Subtotal " + medio, monto: total(grupo) },
          },
        ]
      : [];
  });
}
