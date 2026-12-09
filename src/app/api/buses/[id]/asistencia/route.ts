import { obtenerUsuarioActual } from "@/server/auth/sesion";
import { hoy } from "@/server/fechas";
import { informeAsistencia } from "@/server/informes/escolares";
import { pdfNomina } from "@/server/informes/nomina-asistencia";
import { readFile } from "node:fs/promises";
import { informeAExcel } from "@/server/informes/exportar";
import { aPeriodo } from "@/lib/fechas";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!await obtenerUsuarioActual()) return new Response("No autorizado", { status: 401 });
  const { id } = await params;
  if (!/^\d{1,10}$/.test(id) || Number(id) > 2147483647) return new Response("Bus no encontrado", { status: 404 });
  const query = new URL(request.url).searchParams;
  const periodo = aPeriodo(query.get("mes") ?? hoy().slice(0, 7));
  if (!periodo) return new Response("Mes inválido", { status: 400 });
  const desde = Number(query.get("desde") ?? 1);
  if (!Number.isInteger(desde) || desde < 1 || desde > 31) return new Response("Día inicial inválido", { status: 400 });
  const informe = await informeAsistencia(Number(id), periodo, desde);
  if (!informe) return new Response("Bus no encontrado", { status: 404 });
  if (informe.columnas.length <= 3) return new Response("Elige un día inicial con días hábiles hasta fin de mes.", { status: 400 });
  const excel = query.get("formato") === "xlsx";
  const nombre = `asistencia-bus-${informe.numeroBus.replace(/[^a-z0-9_-]/gi, "_")}-${periodo.slice(0, 7)}.${excel ? "xlsx" : "pdf"}`;
  const contenido = excel ? await informeAExcel(informe, true) : pdfNomina(informe, hoy(), await readFile("public/reyes-logo-nomina.jpg"));
  return new Response(new Uint8Array(contenido), { headers: {
    "Content-Type": excel ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
    "Content-Disposition": `attachment; filename="${nombre}"`,
    "Cache-Control": "private, no-store",
  } });
}
