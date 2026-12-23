import type { Modulo } from "@/lib/constantes";
import type { UmbralAlerta } from "@/server/db/schema";
import { TIPOS_CONTROL_BUS, TIPOS_CONTROL_CONDUCTOR } from "@/lib/flota";
import { normalizarTexto } from "@/lib/texto";

/**
 * Reglas de alerta iniciales. `pnpm db:seed` las inserta UNA vez; después se configuran
 * desde Configuración → Alertas (activar/desactivar, días de aviso y colores).
 *
 * Umbrales: "si faltan ≤ N días para la fecha de referencia → nivel".
 *   N > 0: días antes · N = 0: el mismo día (o ya vencido) · N < 0: días de atraso.
 */
export type ReglaPorDefecto = {
  codigo: string;
  modulo: Modulo;
  nombre: string;
  descripcion: string;
  umbrales: UmbralAlerta[];
  parametros: Record<string, number | string | boolean>;
};

const avisosVencimiento: UmbralAlerta[] = [
  { dias: 60, nivel: "info" }, { dias: 30, nivel: "amarillo" }, { dias: 7, nivel: "naranja" }, { dias: -1, nivel: "rojo" },
];

function reglasDocumentos(modulo: "buses" | "conductores", tipos: string[]): ReglaPorDefecto[] {
  return tipos.map((tipo) => ({
    codigo: `${modulo}.documento.${normalizarTexto(tipo).replaceAll(" ", "_")}`, modulo, nombre: `${tipo} por vencer / vencido`,
    descripcion: `Control de vigencia de ${tipo.toLowerCase()}.`, umbrales: avisosVencimiento, parametros: { tipo },
  }));
}

export const REGLAS_POR_DEFECTO: ReglaPorDefecto[] = [
  { codigo: "buses.sin_cupos", modulo:"buses", nombre:"Bus sin cupos por alumnos asignados",
    descripcion:"Alumnos asignados para marzo iguales o superiores a los asientos del bus, aunque la reserva siga pendiente.", umbrales:[], parametros:{} },
  { codigo: "pagos.reserva_pendiente", modulo: "pagos", nombre: "Reserva pendiente en observaciones",
    descripcion: "Señala notas que mencionan una reserva pendiente para marzo cuando falta registrar el abono.",
    umbrales: [], parametros: { nivel: "amarillo" } },
  ...reglasDocumentos("buses", TIPOS_CONTROL_BUS),
  ...reglasDocumentos("conductores", TIPOS_CONTROL_CONDUCTOR),
  { codigo: "mantenciones.fecha", modulo: "mantenciones", nombre: "Mantención por fecha", descripcion: "Planes activos cerca de su fecha objetivo.", umbrales: avisosVencimiento, parametros: {} },
  { codigo: "mantenciones.kilometraje", modulo: "mantenciones", nombre: "Mantención por kilometraje", descripcion: "Planes activos según la última lectura. Los umbrales de esta regla se expresan en km.",
    umbrales: [{ dias: 1000, nivel: "amarillo" }, { dias: 500, nivel: "naranja" }, { dias: 0, nivel: "rojo" }], parametros: {} },
  { codigo: "contratos.vencimiento", modulo: "contratos", nombre: "Vencimiento de contrato", descripcion: "Contratos activos próximos a vencer o vencidos.",
    umbrales: [{ dias: 30, nivel: "amarillo" }, { dias: 7, nivel: "naranja" }, { dias: -1, nivel: "rojo" }], parametros: {} },
  { codigo: "servicios.viaje", modulo: "servicios", nombre: "Viaje próximo y preparación", descripcion: "Estado del viaje, asignación de bus y conductor, y documentación.",
    umbrales: [{ dias: 7, nivel: "amarillo" }, { dias: 2, nivel: "naranja" }, { dias: -1, nivel: "rojo" }], parametros: {} },
  { codigo: "servicios.cotizacion", modulo: "servicios", nombre: "Cotización pendiente", descripcion: "Cotizaciones por resolver según la fecha del servicio.",
    umbrales: [{ dias: 15, nivel: "amarillo" }, { dias: 3, nivel: "naranja" }, { dias: -1, nivel: "rojo" }], parametros: {} },
  {
    codigo: "pagos.mensualidad",
    modulo: "pagos",
    nombre: "Mensualidad por vencer / vencida",
    descripcion: "Mensualidades pendientes o parciales según su fecha de vencimiento.",
    umbrales: [
      { dias: 5, nivel: "amarillo" },
      { dias: -1, nivel: "naranja" },
      { dias: -30, nivel: "rojo" },
    ],
    parametros: {},
  },
  {
    codigo: "pagos.meses_consecutivos",
    modulo: "pagos",
    nombre: "Meses consecutivos pendientes",
    descripcion: "Alumnos con varios meses seguidos vencidos sin pagar.",
    umbrales: [],
    parametros: { meses: 2, nivel: "rojo" },
  },
  {
    codigo: "pagos.pago_parcial",
    modulo: "pagos",
    nombre: "Pago parcial",
    descripcion: "Mensualidades con abono incompleto.",
    umbrales: [],
    parametros: { nivel: "amarillo" },
  },
  {
    codigo: "pagos.por_verificar",
    modulo: "pagos",
    nombre: "Pago por verificar",
    descripcion: "Comprobantes informados cuyo dinero aún no se confirma en el banco.",
    umbrales: [
      { dias: 0, nivel: "amarillo" },
      { dias: -3, nivel: "naranja" },
      { dias: -10, nivel: "rojo" },
    ],
    parametros: {},
  },
  {
    codigo: "pagos.por_conciliar",
    modulo: "pagos",
    nombre: "Pago por conciliar",
    descripcion: "Dinero recibido que aún no está asignado a un alumno y mes.",
    umbrales: [
      { dias: 0, nivel: "amarillo" },
      { dias: -7, nivel: "naranja" },
      { dias: -20, nivel: "rojo" },
    ],
    parametros: {},
  },
  {
    codigo: "pagos.conciliado",
    modulo: "pagos",
    nombre: "Pago conciliado recientemente",
    descripcion: "Notifica los pagos verificados que quedaron completamente conciliados.",
    umbrales: [],
    parametros: { dias: 7, nivel: "info" },
  },
  {
    codigo: "pagos.deuda_antigua",
    modulo: "pagos",
    nombre: "Deuda antigua",
    descripcion: "Alumnos con saldo vencido hace más de N días.",
    umbrales: [],
    parametros: { dias: 90, nivel: "rojo" },
  },
  {
    codigo: "pagos.devolucion_pendiente",
    modulo: "pagos",
    nombre: "Devolución pendiente",
    descripcion: "Devoluciones de dinero solicitadas y aún no realizadas.",
    umbrales: [
      { dias: 0, nivel: "amarillo" },
      { dias: -15, nivel: "naranja" },
      { dias: -30, nivel: "rojo" },
    ],
    parametros: {},
  },
  {
    codigo: "pagos.mensualidades_sin_generar",
    modulo: "pagos",
    nombre: "Mensualidades del mes sin generar",
    descripcion: "Alumnos activos que aún no tienen la mensualidad del mes en curso.",
    umbrales: [],
    parametros: { nivel: "amarillo" },
  },
  {
    codigo: "pagos.cierre_mes",
    modulo: "pagos",
    nombre: "Cierre de mes pendiente",
    descripcion: "El mes anterior aún no se ha cerrado. Referencia: día límite del mes siguiente.",
    umbrales: [
      { dias: 5, nivel: "amarillo" },
      { dias: 0, nivel: "naranja" },
      { dias: -10, nivel: "rojo" },
    ],
    parametros: { dia_limite: 10 },
  },
  {
    codigo: "general.recordatorio",
    modulo: "general",
    nombre: "Recordatorios",
    descripcion: "Recordatorios manuales próximos o atrasados.",
    umbrales: [
      { dias: 3, nivel: "amarillo" },
      { dias: 0, nivel: "naranja" },
      { dias: -1, nivel: "rojo" },
    ],
    parametros: {},
  },
];
