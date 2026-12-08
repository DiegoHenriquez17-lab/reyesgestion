import { and, inArray } from "drizzle-orm";
import { BotonEnlace, EncabezadoPagina } from "@/components/ui/basicos";
import { Paginador } from "@/components/ui/paginador";
import { nombreCompleto } from "@/lib/formato";
import { MONTO_RESERVA, periodoDeReserva } from "@/lib/reservas";
import { requerirUsuario } from "@/server/auth/sesion";
import { db } from "@/server/db";
import { mensualidades } from "@/server/db/schema";
import { hoy } from "@/server/fechas";
import { paginaDePagos } from "@/server/modulos/pagos";
import { SeleccionPagos, type PagoLote } from "./seleccion";

export const metadata = { title: "Revisar pagos en lote" };

export default async function RevisarPagos({ searchParams }: { searchParams: Promise<{ modo?: string; pagina?: string }> }) {
  await requerirUsuario(["admin", "operador"]);
  const sp = await searchParams;
  const verificar = sp.modo !== "conciliar";
  const periodo = periodoDeReserva(hoy());
  const { filas, rango } = await paginaDePagos(verificar ? { verificacion: "por_verificar" } : { conciliacion: "no_conciliado" }, sp.pagina);
  const ids = [...new Set(filas.flatMap((p) => p.alumno && !p.alumno.eliminadoEn ? [p.alumno.id] : []))];
  const cuotas = verificar || !ids.length ? [] : await db.select().from(mensualidades)
    .where(and(inArray(mensualidades.alumnoId, ids), inArray(mensualidades.estado, ["pendiente", "parcial"])));
  const lista: PagoLote[] = filas.map((p) => {
    const saldo = p.monto - p.montoAplicado;
    const id = p.alumno && !p.alumno.eliminadoEn ? p.alumno.id : undefined;
    const opciones = cuotas.filter((c) => c.alumnoId === id && c.monto - c.montoPagado === saldo);
    const unica = opciones.length === 1 ? opciones[0] : null;
    return {
      id: p.id, fecha: p.fechaPago, revision: p.actualizadoEn.getTime(), alumnoId: id,
      alumno: p.alumno ? nombreCompleto(p.alumno.persona) : null, pagador: p.nombreOrigen,
      operacion: p.numeroOperacion, documentoId: p.documentoId, saldo: verificar ? p.monto : saldo,
      reserva: !!id && p.monto === MONTO_RESERVA && p.montoAplicado === 0,
      cuota: unica ? { mensualidadId: unica.id, monto: saldo, periodo: unica.periodo } : undefined,
    };
  });
  return <>
    <EncabezadoPagina titulo="Revisar pagos en lote" volver={{ href: "/pagos", texto: "Pagos" }}
      descripcion={verificar ? "Selecciona los abonos que comprobaste en el banco." : "Elige una cuota o confirma que el abono de $30.000 corresponde a la reserva de marzo."}
      acciones={<>
        <BotonEnlace href="/pagos/revisar?modo=verificar" variante={verificar ? "primario" : "secundario"}>Por verificar</BotonEnlace>
        <BotonEnlace href="/pagos/revisar?modo=conciliar" variante={verificar ? "secundario" : "primario"}>Por conciliar</BotonEnlace>
      </>} />
    <Paginador rango={rango} ruta="/pagos/revisar" etiqueta="Páginas de pagos pendientes" filtros={sp} />
    <SeleccionPagos key={String(verificar)} filas={lista} verificar={verificar} periodo={periodo} />
  </>;
}
