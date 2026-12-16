import Link from "next/link";
import { Paginador } from "@/components/ui/paginador";
import { BotonAccion } from "@/components/ui/acciones";
import { EncabezadoPagina, EstadoVacio, Insignia, Pesos } from "@/components/ui/basicos";
import { cortarPagina } from "@/lib/paginacion";
import { formatearFecha } from "@/lib/formato";
import { requerirUsuario } from "@/server/auth/sesion";
import { listarComprobantes, numeroComprobante, pagosSinComprobante } from "@/server/modulos/comprobantes";
import { accionEmitirPendientes } from "./acciones";

export const metadata = { title: "Comprobantes de pago" };

export default async function PaginaComprobantes({ searchParams }: { searchParams: Promise<{ q?: string; pagina?: string }> }) {
  const usuario = await requerirUsuario();
  const sp = await searchParams;
  const [lista, pendientes] = await Promise.all([listarComprobantes(sp.q), pagosSinComprobante()]);
  const { filas, rango } = cortarPagina(lista, sp.pagina);
  return (
    <>
      <EncabezadoPagina
        titulo="Comprobantes de pago"
        descripcion="Comprobantes institucionales emitidos desde pagos confirmados. Cada uno tiene número correlativo único y su contenido no cambia después de emitido."
      />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <form className="flex flex-wrap items-end gap-2">
          <label className="text-sm">Buscar por alumno, apoderado o N°
            <input name="q" defaultValue={sp.q ?? ""} className="campo mt-1 w-72" placeholder="Ej: Pérez o 15" />
          </label>
          <button className="campo w-auto font-semibold">Buscar</button>
          {sp.q && <Link href="/comprobantes" className="enlace text-sm">Limpiar</Link>}
        </form>
        {usuario.rol === "admin" && pendientes.length > 0 && (
          <div className="flex flex-col items-end gap-1 text-sm">
            <span className="text-slate-600">{pendientes.length} pago(s) confirmado(s) sin comprobante</span>
            <BotonAccion accion={accionEmitirPendientes} variante="exito"
              confirmar={`Se emitirán ${pendientes.length} comprobante(s), numerados en orden de fecha de pago. ¿Continuar?`}>
              Emitir comprobantes pendientes
            </BotonAccion>
          </div>
        )}
      </div>
      {!lista.length ? (
        <EstadoVacio titulo={sp.q ? "Sin resultados" : "Aún no hay comprobantes emitidos"}
          descripcion={sp.q ? "Prueba con otro nombre o número." : "Emite el comprobante desde el detalle de un pago confirmado."} />
      ) : (
        <>
          <Paginador rango={rango} etiqueta="Páginas de comprobantes" ruta="/comprobantes" filtros={sp} />
          <div className="overflow-x-auto">
            <table className="tabla">
              <thead>
                <tr><th>N°</th><th>Emisión</th><th>Alumno</th><th>Apoderado o responsable</th><th>Concepto</th><th className="text-right">Monto</th><th>Estado</th><th /></tr>
              </thead>
              <tbody>
                {filas.map(({ comprobante: c, anuladoEn }) => (
                  <tr key={c.id}>
                    <td className="font-semibold">{numeroComprobante(c.numero)}</td>
                    <td>{formatearFecha(c.fechaEmision)}</td>
                    <td>{c.datos.alumno.nombre}</td>
                    <td>{c.datos.responsable?.nombre ?? "—"}</td>
                    <td>{c.datos.concepto}{c.datos.periodo ? <span className="block text-xs text-slate-500">{c.datos.periodo}</span> : null}</td>
                    <td className="text-right"><Pesos monto={c.monto} /></td>
                    <td>{anuladoEn ? <Insignia color="rojo">Pago anulado</Insignia> : <Insignia color="verde">Vigente</Insignia>}</td>
                    <td className="whitespace-nowrap text-right">
                      <a href={`/api/comprobantes/${c.numero}`} target="_blank" className="enlace">Ver PDF</a>
                      {" · "}<Link href={`/pagos/${c.pagoId}`} className="enlace">Pago</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
