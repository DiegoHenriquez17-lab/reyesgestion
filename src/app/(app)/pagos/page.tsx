import { Paginador } from "@/components/ui/paginador";
import Link from "next/link";
import { requerirUsuario } from "@/server/auth/sesion";
import { paginaDePagos, type FiltrosPagos } from "@/server/modulos/pagos";
import { BotonEnlace, EncabezadoPagina, EstadoVacio, Pesos } from "@/components/ui/basicos";
import { EstadoPagoInsignia } from "@/components/ui/estados";
import { MEDIO_PAGO_ETIQUETA, ORIGEN_PAGO_ETIQUETA, type EstadoConciliacion, type EstadoVerificacion } from "@/lib/constantes";
import { formatearFecha, formatearPeriodo, nombreCompleto } from "@/lib/formato";
import { esFechaIso } from "@/lib/fechas";
import { cn } from "@/lib/utils";

export const metadata = { title: "Pagos" };

const PESTANAS = [
  { clave: "todos", texto: "Todos", params: {} },
  { clave: "verificar", texto: "Por verificar", params: { verificacion: "por_verificar" } },
  { clave: "conciliar", texto: "Por conciliar", params: { conciliacion: "no_conciliado" } },
  { clave: "conciliados", texto: "Conciliados", params: { conciliacion: "conciliado" } },
  { clave: "reservas", texto: "Reservas", params: { reserva: "todas" } },
] as const;

type Sp = { pagina?: string; verificacion?: string; conciliacion?: string; q?: string; desde?: string; hasta?: string; reserva?: string };

export default async function PaginaPagos({ searchParams }: { searchParams: Promise<Sp> }) {
  const usuario = await requerirUsuario();
  const sp = await searchParams;
  const filtros: FiltrosPagos = {
    verificacion: sp.verificacion as EstadoVerificacion | undefined,
    conciliacion: sp.conciliacion as EstadoConciliacion | "no_conciliado" | undefined,
    q: sp.q,
    desde: sp.desde,
    hasta: sp.hasta,
    reserva: sp.reserva === "todas" || esFechaIso(sp.reserva) ? sp.reserva : undefined,
  };
  const { filas: lista, rango, monto: total } = await paginaDePagos(filtros, sp.pagina);
  const activa =
    filtros.reserva ? "reservas" : sp.verificacion === "por_verificar" ? "verificar" : sp.conciliacion === "no_conciliado" ? "conciliar" : sp.conciliacion === "conciliado" ? "conciliados" : "todos";

  return (
    <>
      <EncabezadoPagina
        titulo="Pagos"
        descripcion={`${rango.total} pago(s) · ${total.toLocaleString("es-CL", { style: "currency", currency: "CLP" })}`}
        acciones={
          <>
            {usuario.rol !== "consulta" && <BotonEnlace href="/pagos/revisar" variante="secundario">Revisar en lote</BotonEnlace>}
            <BotonEnlace href="/informes/reservas" variante="secundario">Informe de reservas</BotonEnlace>
            <BotonEnlace href="/devoluciones" variante="secundario">Devoluciones</BotonEnlace>
            <BotonEnlace href="/importar?destino=pagos" variante="secundario">
              Importar cartola
            </BotonEnlace>
            {usuario.rol !== "consulta" && <BotonEnlace href="/pagos/comprobantes" variante="secundario">Cargar comprobantes</BotonEnlace>}
            <BotonEnlace href="/pagos/nuevo" variante="exito">
              + Registrar pago
            </BotonEnlace>
          </>
        }
      />

      <div className="mb-3 flex flex-wrap gap-1 border-b border-slate-200">
        {PESTANAS.map((p) => (
          <Link
            key={p.clave}
            href={{ pathname: "/pagos", query: p.params }}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-semibold",
              activa === p.clave ? "border-marca-700 text-marca-800" : "border-transparent text-slate-500 hover:text-slate-800",
            )}
          >
            {p.texto}
          </Link>
        ))}
      </div>

      {activa === "conciliar" && <p className="mb-3 text-sm text-slate-600">Conciliar es asignar dinero recibido a la cuota de un alumno. Las reservas ya quedan aplicadas a marzo.</p>}
      {filtros.reserva && <p className="mb-3 text-sm text-slate-600">{filtros.reserva === "todas" ? "Abonos aplicados a marzo." : `Abonos aplicados a ${formatearPeriodo(filtros.reserva)}.`}</p>}
      <form className="tarjeta mb-4 grid gap-3 p-3 sm:grid-cols-4">
        {filtros.reserva && <input type="hidden" name="reserva" value={filtros.reserva} />}
        {sp.verificacion && <input type="hidden" name="verificacion" value={sp.verificacion} />}
        {sp.conciliacion && <input type="hidden" name="conciliacion" value={sp.conciliacion} />}
        <input name="q" defaultValue={sp.q} placeholder="Nombre, N° operación o monto" className="campo sm:col-span-2" />
        <input type="date" name="desde" defaultValue={sp.desde} className="campo" aria-label="Desde" />
        <div className="flex gap-2">
          <input type="date" name="hasta" defaultValue={sp.hasta} className="campo" aria-label="Hasta" />
          <button className="rounded-lg bg-slate-800 px-3 text-sm font-semibold text-white">Filtrar</button>
        </div>
      </form>

      <Paginador rango={rango} etiqueta="Páginas de pagos" ruta="/pagos" filtros={sp} />
      {lista.length === 0 ? (
        <EstadoVacio titulo="No hay pagos con estos filtros" accion={<BotonEnlace href="/pagos/nuevo">Registrar pago</BotonEnlace>} />
      ) : (
        <div className="tarjeta overflow-x-auto">
          <table className="tabla">
            <thead>
              <tr>
                <th>N°</th>
                <th>Fecha</th>
                <th>Quién paga</th>
                <th className="hidden md:table-cell">Alumno</th>
                <th className="text-right">Monto</th>
                <th>Estado</th>
                <th className="hidden lg:table-cell">Origen</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link href={`/pagos/${p.id}`} className="enlace">
                      #{p.id}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap">{formatearFecha(p.fechaPago)}</td>
                  <td>
                    {p.nombreOrigen ?? (p.pagador ? nombreCompleto(p.pagador) : <span className="text-slate-400">No identificado</span>)}
                    <span className="block text-[11px] text-slate-500">
                      {MEDIO_PAGO_ETIQUETA[p.medio]}
                      {p.numeroOperacion && ` · Op. ${p.numeroOperacion}`}
                    </span>
                  </td>
                  <td className="hidden md:table-cell">
                    {p.alumno ? (
                      <Link href={`/alumnos/${p.alumno.id}`} className="enlace">
                        {nombreCompleto(p.alumno.persona)}
                      </Link>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="text-right font-semibold">
                    <Pesos monto={p.monto} />
                    {p.montoAplicado > 0 && p.montoAplicado < p.monto && (
                      <span className="block text-[11px] font-normal text-amber-700">
                        sin asignar <Pesos monto={p.monto - p.montoAplicado} />
                      </span>
                    )}
                  </td>
                  <td>
                    <EstadoPagoInsignia verificacion={p.estadoVerificacion} conciliacion={p.estadoConciliacion} anulado={!!p.anuladoEn} />
                    {p.reservaPeriodo && <span className="mt-1 block text-xs font-semibold text-marca-700">Reserva · {formatearPeriodo(p.reservaPeriodo)}</span>}
                  </td>
                  <td className="hidden text-xs text-slate-500 lg:table-cell">{ORIGEN_PAGO_ETIQUETA[p.origen]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
