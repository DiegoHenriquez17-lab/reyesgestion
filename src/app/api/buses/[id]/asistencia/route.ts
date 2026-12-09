import { obtenerUsuarioActual } from "@/server/auth/sesion";
import { hoy } from "@/server/fechas";
import { informeAsistencia } from "@/server/informes/escolares";
import { pdfNomina } from "@/server/informes/nomina-asistencia";
import { readFile } from "node:fs/promises";
import { informeAExcel } from "@/server/informes/exportar";
import { aPeriodo, esFechaIso, finDeMes, semanaDeAsistencia } from "@/lib/fechas";
import { formatearFecha } from "@/lib/formato";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!await obtenerUsuarioActual()) return new Response("No autorizado", { status: 401 });
  const { id } = await params;
  if (!/^\d{1,10}$/.test(id) || Number(id) > 2147483647) return new Response("Bus no encontrado", { status: 404 });
  const query = new URL(request.url).searchParams;
  const actual = hoy();
  const tipo = query.get("tipo") ?? "mes";
  let inicio: string;
  let fin: string;
  if (tipo === "semana") {
    const fecha = query.get("fecha") ?? actual;
    if (!esFechaIso(fecha) || fecha < "1001" || fecha >= "9999") return new Response("Fecha inválida", { status: 400 });
    ({ inicio, fin } = semanaDeAsistencia(fecha));
  } else if (tipo === "mes") {
    const mes = query.get("mes") ?? actual.slice(0, 7);
    const periodo = aPeriodo(mes);
    if (!periodo || mes < "1001" || mes >= "9999" || !/^\d{4}-\d{2}$/.test(mes)) return new Response("Mes inválido", { status: 400 });
    const desde = Number(query.get("desde") ?? 1);
    fin = finDeMes(periodo);
    if (!Number.isInteger(desde) || desde < 1 || desde > Number(fin.slice(8))) return new Response("Día inicial inválido", { status: 400 });
    inicio = mes + "-" + String(desde).padStart(2, "0");
  } else {
    return new Response("Tipo de lista inválido", { status: 400 });
  }
  const informe = await informeAsistencia(Number(id), inicio, fin);
  if (!informe) return new Response("Bus no encontrado", { status: 404 });
  if (!informe.diasConClases) {
    const motivos = [...new Set(informe.dias.flatMap((d) => (d.sinClases ? [d.sinClases.motivo] : [])))].join(", ");
    const lapso = tipo === "semana" ? `La semana del ${formatearFecha(inicio)} al ${formatearFecha(fin)}` : `El período del ${formatearFecha(inicio)} al ${formatearFecha(fin)}`;
    return new Response(`${lapso} no tiene días con clases${motivos ? ` (${motivos})` : ""}. Elige otra fecha.`, { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const excel = query.get("formato") === "xlsx";
  const nombre = `asistencia-bus-${informe.numeroBus.replace(/[^a-z0-9_-]/gi, "_")}-${tipo === "semana" ? `semana-${inicio}-al-${fin}` : inicio.slice(0, 7)}.${excel ? "xlsx" : "pdf"}`;
  const contenido = excel ? await informeAExcel(informe, true) : pdfNomina(informe, actual, await readFile("public/reyes-logo-nomina.jpg"));
  return new Response(new Uint8Array(contenido), { headers: {
    "Content-Type": excel ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
    "Content-Disposition": `attachment; filename="${nombre}"`,
    "Cache-Control": "private, no-store",
  } });
}
