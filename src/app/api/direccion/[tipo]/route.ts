import { obtenerUsuarioActual } from "@/server/auth/sesion";
import { informeDireccion, documentosDireccion, vouchersDireccion } from "@/server/modulos/direccion";
import { esFechaIso } from "@/lib/fechas";
import { hoy } from "@/server/fechas";

export async function GET(request: Request, { params }: { params: Promise<{ tipo: string }> }) {
  const usuario = await obtenerUsuarioActual();
  if (!usuario || !["gerencia", "admin"].includes(usuario.rol))
    return new Response("Sin acceso", { status: usuario ? 403 : 401 });
  const { tipo } = await params;
  const p = new URL(request.url).searchParams;
  const bus = Number(p.get("bus") || 0);
  const mes = p.get("mes") || hoy().slice(0, 7);
  if (
    !Number.isSafeInteger(bus) ||
    bus < 0 ||
    bus > 2147483647 ||
    !/^20\d\d-\d\d$/.test(mes) ||
    !esFechaIso(mes + "-01") ||
    mes > hoy().slice(0, 7)
  )
    return new Response("Selección inválida", { status: 400 });
  const headers = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  if (tipo === "documentos" || tipo === "vouchers") {
    const docs =
      tipo === "vouchers"
        ? await vouchersDireccion(bus, mes)
        : (await documentosDireccion("bus", bus)).filter((d) => d.ruta);
    if (!docs.length) return new Response("No hay archivos adjuntos para esta selección.", { status: 404 });
    const { zipFlota } = await import("@/server/informes/zip-flota");
    const nombre = bus ? "bus-" + docs[0].numero.replace(/[^a-z0-9-]/gi, "_") : "flota";
    headers.set("Content-Type", "application/zip");
    headers.set(
      "Content-Disposition",
      `attachment; filename="${tipo === "vouchers" ? "vouchers-" + mes : "documentos"}-${nombre}.zip"`,
    );
    return new Response(zipFlota(docs, request.signal, tipo === "vouchers"), { headers });
  }
  if (!["resumen", "nomina"].includes(tipo)) return new Response(null, { status: 404 });
  const inf = await informeDireccion(tipo, mes, bus, (p.get("q") || "").slice(0, 80));
  if (!inf) return new Response("Bus no encontrado", { status: 404 });
  const { informeAPdf, informeAExcel } = await import("@/server/informes/exportar");
  const xlsx = p.get("formato") === "xlsx";
  const buffer = xlsx ? await informeAExcel(inf) : informeAPdf(inf);
  headers.set(
    "Content-Type",
    xlsx ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
  );
  headers.set(
    "Content-Disposition",
    `attachment; filename="${inf.titulo.replace(/[^a-z0-9]+/gi, "-")}.${xlsx ? "xlsx" : "pdf"}"`,
  );
  return new Response(new Uint8Array(buffer), { headers });
}
