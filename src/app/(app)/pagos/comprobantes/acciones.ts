"use server";

import { ejecutarAccion } from "@/server/acciones";
import { tipoFuenteDeArchivo } from "@/server/almacenamiento";
import { ErrorNegocio } from "@/server/errores";
import { iniciarImportacion } from "@/server/importacion";

export async function prepararComprobante(fd: FormData) {
  return ejecutarAccion(async (ctx) => {
    const archivo = fd.get("archivo");
    if (!(archivo instanceof File) || !["imagen", "pdf"].includes(tipoFuenteDeArchivo(archivo.name, archivo.type) ?? "")) {
      throw new ErrorNegocio("Selecciona una foto o un PDF.");
    }
    return iniciarImportacion(ctx, archivo, "pagos", { verificado: false });
  }, { revalidar: ["/importar"], alertas: false });
}
