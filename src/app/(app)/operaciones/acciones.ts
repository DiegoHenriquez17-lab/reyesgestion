"use server";

import { formDataAObjeto } from "@/lib/validaciones";
import { ejecutarAccion } from "@/server/acciones";
import { guardarContrato, guardarCotizacion, guardarViaje, programarCotizacion } from "@/server/modulos/operaciones";
import { proponerDocumento } from "@/server/importacion/documento";
import { ErrorNegocio } from "@/server/errores";
import { guardarAdjuntoOperacion, guardarPlantillaOperacion } from "@/server/modulos/plantillas-operacion";
import { auditar } from "@/server/auditoria";
import { db } from "@/server/db";
import { correoHabilitado, enviarCorreoDocumento } from "@/server/correo";
import { documentoOperacionAPdf, generarDocumentoOperacion } from "@/server/informes/operaciones";

const revalidar = ["/operaciones", "/alertas", "/informes", "/"];

export async function accionEnviarOperacion(tipo: "cotizacion" | "contrato", id: number, solicitud: string, _: unknown, fd: FormData) {
  return ejecutarAccion(async (ctx) => {
    if (!correoHabilitado()) throw new ErrorNegocio("El envío de correos se habilita al configurar Brevo en Render.");
    if ((tipo !== "cotizacion" && tipo !== "contrato") || !Number.isInteger(id) || id < 1 || id > 2147483647) {
      throw new ErrorNegocio("Documento inválido.");
    }
    const documento = await generarDocumentoOperacion(tipo, id);
    if (!documento) throw new ErrorNegocio("El documento ya no está disponible.");
    const destino = String(fd.get("destino") ?? "").trim();
    const nombre = tipo === "cotizacion" ? "cotización" : "borrador de contrato";
    const asunto = documento.informe.titulo;
    const idBrevo = await enviarCorreoDocumento({
      destino, empresa: documento.informe.empresa,
      asunto: `${asunto} · ${documento.informe.empresa}`,
      mensaje: `Hola,\n\nAdjuntamos el documento solicitado (${nombre} N° ${id}). Si tienes alguna duda, puedes responder a este correo.\n\nSaludos,\n${documento.informe.empresa}`,
      nombreArchivo: `${tipo}-${id}.pdf`,
      pdf: await documentoOperacionAPdf(documento.informe, tipo), solicitud,
    });
    try {
      await auditar(db, ctx, { accion: "enviar_correo", entidad: tipo, entidadId: id,
        resumen: `${asunto} enviado a ${destino}`, despues: { destinatario: destino, idBrevo } });
    } catch {
      console.error("Brevo aceptó un correo de Operaciones y no se pudo guardar su auditoría.", { tipo, id });
      return { auditado: false };
    }
    return { auditado: true };
  }, { revalidar: ["/operaciones", "/auditoria"], alertas: false, mensaje: ({ auditado }) =>
    auditado ? "Brevo aceptó el correo para envío." : "Brevo aceptó el correo. El registro está en el historial de Brevo." });
}

export async function accionPlantillaOperacion(_: unknown, fd: FormData) {
  return ejecutarAccion(async (ctx) => {
    const archivo = fd.get("archivo");
    if (!(archivo instanceof File)) throw new ErrorNegocio("Selecciona la plantilla Word.");
    return guardarPlantillaOperacion(ctx, String(fd.get("tipo")), archivo);
  }, { roles: ["admin"], revalidar: ["/operaciones"], alertas: false, mensaje: "Plantilla guardada y lista para generar documentos." });
}

export async function accionAdjuntoOperacion(tipo: "cotizacion" | "viaje" | "contrato", id: number, _: unknown, fd: FormData) {
  return ejecutarAccion(async (ctx) => {
    const archivo = fd.get("archivo");
    if (!(archivo instanceof File)) throw new ErrorNegocio("Selecciona el archivo de la operación.");
    return guardarAdjuntoOperacion(ctx, tipo, id, archivo);
  }, { revalidar: ["/operaciones"], alertas: false, mensaje: "Archivo incorporado." });
}

export async function accionLeerContrato(fd: FormData) {
  return ejecutarAccion((ctx) => {
    const archivo = fd.get("archivo");
    if (!(archivo instanceof File)) throw new ErrorNegocio("Selecciona un archivo.");
    return proponerDocumento(ctx, archivo, "contrato");
  }, { revalidar: [], alertas: false });
}

export async function accionCotizacion(id: number | null, _: unknown, fd: FormData) {
  return ejecutarAccion((ctx) => guardarCotizacion(ctx, id, formDataAObjeto(fd)), { revalidar, mensaje: "Cotización guardada." });
}

export async function accionProgramarCotizacion(id: number) {
  return ejecutarAccion((ctx) => programarCotizacion(ctx, id), { revalidar, mensaje: "Viaje programado. Revisa las asignaciones en Viajes." });
}

export async function accionViaje(id: number | null, _: unknown, fd: FormData) {
  return ejecutarAccion((ctx) => guardarViaje(ctx, id, formDataAObjeto(fd, ["documentacionLista"])), { revalidar, mensaje: "Viaje guardado." });
}

export async function accionContrato(id: number | null, _: unknown, fd: FormData) {
  const archivo = fd.get("archivo");
  return ejecutarAccion((ctx) => guardarContrato(ctx, id, formDataAObjeto(fd, ["activo"]), archivo instanceof File ? archivo : undefined),
    { revalidar, mensaje: "Contrato guardado." });
}
