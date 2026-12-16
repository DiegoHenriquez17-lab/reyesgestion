"use server";

import { ejecutarAccion } from "@/server/acciones";
import { emitirComprobante, emitirComprobantesPendientes } from "@/server/modulos/comprobantes";

export async function accionEmitirComprobante(pagoId: number) {
  return ejecutarAccion((ctx) => emitirComprobante(ctx, pagoId), {
    roles: ["admin", "operador"], revalidar: [`/pagos/${pagoId}`, "/comprobantes"], alertas: false,
    mensaje: (c) => (c.nuevo ? `Comprobante N° ${String(c.numero).padStart(6, "0")} emitido.` : "Este pago ya tenía su comprobante."),
  });
}

export async function accionEmitirPendientes() {
  return ejecutarAccion((ctx) => emitirComprobantesPendientes(ctx), {
    roles: ["admin"], revalidar: ["/comprobantes", "/pagos"], alertas: false,
    mensaje: ({ emitidos }) => (emitidos ? `Se emitieron ${emitidos} comprobante(s).` : "No había pagos confirmados sin comprobante."),
  });
}
