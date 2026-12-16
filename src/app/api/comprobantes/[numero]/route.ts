import { readFile } from "node:fs/promises";
import { obtenerUsuarioActual } from "@/server/auth/sesion";
import { obtenerComprobante } from "@/server/modulos/comprobantes";
import { pdfComprobantePago } from "@/server/informes/comprobante-pago";

/** PDF de un comprobante ya emitido (se rehace desde los datos congelados al emitir). */
export async function GET(request: Request, { params }: { params: Promise<{ numero: string }> }) {
  if (!await obtenerUsuarioActual()) return new Response("No autorizado", { status: 401 });
  const { numero } = await params;
  if (!/^\d{1,9}$/.test(numero)) return new Response("Comprobante no encontrado", { status: 404 });
  const fila = await obtenerComprobante(Number(numero));
  if (!fila) return new Response("Comprobante no encontrado", { status: 404 });
  const { comprobante: c, anuladoEn, motivoAnulacion } = fila;
  const pdf = pdfComprobantePago(c, await readFile("public/reyes-logo-comprobante.jpg"), anuladoEn ? { fecha: anuladoEn, motivo: motivoAnulacion } : null);
  const descargar = new URL(request.url).searchParams.get("descargar") === "1";
  return new Response(new Uint8Array(pdf), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `${descargar ? "attachment" : "inline"}; filename="comprobante-${String(c.numero).padStart(6, "0")}.pdf"`,
    "Cache-Control": "private, no-store",
  } });
}
