import { obtenerUsuarioActual } from "@/server/auth/sesion";
import { generarDocumentoOperacion } from "@/server/informes/operaciones";
import { informeAExcel, informeAPdf } from "@/server/informes/exportar";
import { documentoWordOperacion } from "@/server/modulos/plantillas-operacion";
import { readFile } from "node:fs/promises";

export async function GET(request: Request, { params }: { params: Promise<{ tipo: string; id: string }> }) {
  if (!await obtenerUsuarioActual()) return new Response("No autorizado", { status: 401 });
  const { tipo, id } = await params;
  if ((tipo !== "cotizacion" && tipo !== "contrato" && tipo !== "viaje" && tipo !== "checklist") || !/^\d{1,10}$/.test(id) || Number(id) < 1 || Number(id) > 2147483647) {
    return new Response("Documento no encontrado", { status: 404 });
  }
  const documento = await generarDocumentoOperacion(tipo, Number(id));
  if (!documento) return new Response("Documento no encontrado", { status: 404 });
  const query = new URL(request.url).searchParams;
  const formato = query.get("formato");
  const contenido = formato === "docx"
    ? await documentoWordOperacion(tipo, documento.campos)
    : formato === "xlsx" ? await informeAExcel(documento.informe)
    : informeAPdf(documento.informe, { vertical: true, cuadricula: tipo === "checklist",
      logo: tipo === "cotizacion" ? await readFile("public/reyes-logo.png") : undefined });
  if (!contenido) return new Response("Carga primero la plantilla Word en Operaciones.", { status: 404 });
  const [extension, mime] = formato === "docx" ? ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]
    : formato === "xlsx" ? ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"] : ["pdf", "application/pdf"];
  return new Response(new Uint8Array(contenido), { headers: {
    "Content-Type": mime, "Content-Disposition": `${extension === "pdf" && query.get("ver") === "1" ? "inline" : "attachment"}; filename="${tipo}-${id}.${extension}"`, "Cache-Control": "private, no-store",
  } });
}
