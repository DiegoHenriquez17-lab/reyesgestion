import { obtenerUsuarioActual } from "@/server/auth/sesion";
import { hoy } from "@/server/fechas";
import { informeAsistencia } from "@/server/informes/escolares";
import { informeAExcel, informeAPdf } from "@/server/informes/exportar";
import { aPeriodo } from "@/lib/fechas";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!await obtenerUsuarioActual()) return new Response("No autorizado", { status: 401 });
  const { id } = await params;
  if (!/^\d{1,10}$/.test(id) || Number(id) > 2147483647) return new Response("Bus no encontrado", { status: 404 });
  const query = new URL(request.url).searchParams;
  const periodo = aPeriodo(query.get("mes") ?? hoy().slice(0, 7));
  if (!periodo) return new Response("Mes inválido", { status: 400 });
  const informe = await informeAsistencia(Number(id), periodo);
  if (!informe) return new Response("Bus no encontrado", { status: 404 });
  const excel = query.get("formato") === "xlsx";
  const nombre = `asistencia-bus-${id}-${periodo.slice(0, 7)}.${excel ? "xlsx" : "pdf"}`;
  const contenido = excel ? await informeAExcel(informe, true) : informeAPdf(informe, { cuadricula: true });
  return new Response(new Uint8Array(contenido), { headers: {
    "Content-Type": excel ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
    "Content-Disposition": `${excel ? "attachment" : "inline"}; filename="${nombre}"`,
    "Cache-Control": "private, no-store",
  } });
}
