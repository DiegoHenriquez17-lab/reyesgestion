import { obtenerUsuarioActual } from "@/server/auth/sesion";
import { fichaImprimible } from "@/server/informes/escolares";
import { informeAPdf } from "@/server/informes/exportar";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!await obtenerUsuarioActual()) return new Response("No autorizado", { status: 401 });
  const { id } = await params;
  if (!/^\d{1,10}$/.test(id) || Number(id) > 2147483647) return new Response("Alumno no encontrado", { status: 404 });
  const ficha = await fichaImprimible(Number(id));
  if (!ficha) return new Response("Alumno no encontrado", { status: 404 });
  return new Response(new Uint8Array(informeAPdf(ficha, { vertical: true })), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `inline; filename="ficha-alumno-${id}.pdf"`,
    "Cache-Control": "private, no-store",
  } });
}
