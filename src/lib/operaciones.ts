export const ESTADOS_COTIZACION = ["pendiente", "aceptada", "rechazada", "cancelada"] as const;
export const ESTADOS_VIAJE = ["programado", "confirmado", "realizado", "cancelado"] as const;

export const CAMPOS_COTIZACION = [
  ["origen", "Origen"], ["destino", "Destino"], ["fecha_regreso", "Fecha de regreso"],
  ["horarios", "Horarios"], ["alojamiento", "Alojamiento"], ["modalidad", "Modalidad"],
  ["vehiculos", "Vehículos y capacidad"], ["pasajeros", "Cantidad de pasajeros"], ["valor_unitario", "Valor por bus o por día"],
  ["incluye", "El servicio incluye"], ["observaciones", "Observaciones y vigencia"],
] as const;
export type DatosCotizacion = Partial<Record<(typeof CAMPOS_COTIZACION)[number][0], string>>;

export const PLANTILLAS_OPERACION = {
  cotizacion: { nombre: "Cotización", campos: ["cliente", "rut_cliente", "direccion_cliente", "fecha_solicitud", "fecha_servicio", ...CAMPOS_COTIZACION.map(([clave]) => clave)] },
  contrato: { nombre: "Contrato", campos: ["titulo", "cliente", "rut_cliente", "direccion_cliente", "fecha_inicio", "fecha_vencimiento"] },
  viaje: { nombre: "Planilla de viaje", campos: ["cliente", "rut_cliente", "fecha", "bus", "patente", "conductor"] },
  checklist: { nombre: "Check-list de bus", campos: ["fecha", "bus", "patente", "conductor"] },
} as const;
export type TipoPlantillaOperacion = keyof typeof PLANTILLAS_OPERACION;
export const CAMPOS_COMUNES_PLANTILLA = ["empresa", "numero", "servicio", "monto", "detalle"] as const;

export const CONTROLES_BUS = [
  ["Documentos", ["Revisión técnica", "Permiso de circulación", "Seguro", "Documentación de transporte"]],
  ["Seguridad", ["Extintor y vencimiento", "Chaleco reflectante", "Botiquín", "Triángulos", "Salida de emergencia", "Cinturones y asientos"]],
  ["Luces y tablero", ["Luces altas y bajas", "Luces de posición y freno", "Marcha atrás", "Intermitentes", "Presión de aire", "Temperatura y tacómetro"]],
  ["Neumáticos", ["Delantero derecho", "Delantero izquierdo", "Trasero derecho", "Trasero izquierdo", "Repuesto"]],
  ["Mecánica", ["Aceite de motor", "Refrigerante", "Batería", "Correas", "Dirección", "Amortiguadores", "Frenos de servicio", "Freno de mano"]],
] as const;

export const ESTADO_OPERACION_ETIQUETA = {
  pendiente: "Pendiente", aceptada: "Aceptada", rechazada: "Rechazada", cancelada: "Cancelada",
  programado: "Programado", confirmado: "Confirmado", realizado: "Realizado", cancelado: "Cancelado",
} as const;
