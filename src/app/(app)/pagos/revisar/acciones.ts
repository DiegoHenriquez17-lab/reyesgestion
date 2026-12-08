"use server";

import { z } from "zod";
import { ejecutarAccion } from "@/server/acciones";
import { ErrorNegocio } from "@/server/errores";
import { hoy } from "@/server/fechas";
import { aplicarPagoDeLote } from "@/server/modulos/pagos";
import { periodoDeReserva } from "@/lib/reservas";
import { REGISTROS_POR_PAGINA } from "@/lib/paginacion";

const id = z.number().int().positive().max(2147483647);
const seleccion = z.object({
  id, revision: z.number().int().nonnegative(),
  modo: z.enum(["verificar", "conciliar", "reserva"]),
  alumnoId: id.optional(),
  aplicaciones: z.array(z.object({ mensualidadId: id, monto: id })).max(12).optional(),
});

export async function procesarLotePagos(_: unknown, fd: FormData) {
  return ejecutarAccion(async (ctx) => {
    const entradas = fd.getAll("seleccion").filter(Boolean);
    if (entradas.length < 1 || entradas.length > REGISTROS_POR_PAGINA) throw new ErrorNegocio("Selecciona entre 1 y 30 pagos.");
    const lista = entradas.map((e) => {
      try { return seleccion.parse(JSON.parse(String(e))); } catch { throw new ErrorNegocio("Vuelve a cargar la lista de pagos."); }
    });
    if (new Set(lista.map((p) => p.id)).size !== lista.length) throw new ErrorNegocio("Selecciona una acción por cada pago.");
    const motivo = String(fd.get("motivo") ?? "").trim().slice(0, 400) || null;
    const periodo = periodoDeReserva(hoy());
    let guardados = 0;
    const problemas: { id: number; mensaje: string }[] = [];
    for (const fila of lista) {
      try {
        await aplicarPagoDeLote(ctx, fila.id, fila, periodo, motivo);
        guardados++;
      } catch (error) {
        problemas.push({ id: fila.id, mensaje: error instanceof ErrorNegocio ? error.message : "Error al guardar. Revisa el pago individualmente." });
      }
    }
    return { guardados, problemas };
  }, {
    revalidar: ["/pagos", "/alumnos", "/alertas", "/mensualidades", "/informes", "/"],
    mensaje: ({ guardados, problemas }) => `${guardados} pago(s) procesado(s)${problemas.length ? ` · ${problemas.length} requieren revisión` : ""}.`,
  });
}
