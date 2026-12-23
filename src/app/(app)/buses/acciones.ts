"use server";

import { accionDocumentoControl } from "../flota/acciones";

import { ejecutarAccion } from "@/server/acciones";
import { guardarBus } from "@/server/modulos/catalogos";
import { gestionarTurno } from "@/server/modulos/reasignacion";
import { formDataAObjeto } from "@/lib/validaciones";

export async function accionGuardarBus(id: number | null, _: unknown, fd: FormData) {
  return ejecutarAccion((ctx) => guardarBus(ctx, id, formDataAObjeto(fd, ["activo"])), {
    roles: ["admin", "operador"],
    revalidar: ["/buses", "/alumnos"],
    mensaje: "Bus guardado.",
  });
}
export async function accionAgregarDocumentoBus(busId: number, _: unknown, fd: FormData) {
  fd.set("busId", String(busId));
  fd.delete("conductorId");
  return accionDocumentoControl(null, _, fd);
}

export async function accionTurno(origen: { busId: number; periodo: string; alumnoId: number; servicioId: number | null }, _: unknown, fd: FormData) {
  const accion = fd.get("accion");
  const servicio = fd.get("servicioId");
  return ejecutarAccion(ctx => gestionarTurno(ctx, {
    ...origen, accion,
    destino: accion === "mover" ? {
      busId: Number(fd.get("busId")), servicioId: servicio === "ninguno" ? null : Number(servicio),
    } : undefined,
  }), { roles: ["admin", "operador"], mensaje: mensaje => mensaje });
}
