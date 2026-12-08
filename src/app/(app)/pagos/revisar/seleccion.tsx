"use client";

import { useState } from "react";
import Link from "next/link";
import { BotonEnviar, Campo, Formulario } from "@/components/ui/formularios";
import { Aviso, EstadoVacio } from "@/components/ui/basicos";
import { formatearFecha, formatearPeriodo, formatearPesos } from "@/lib/formato";
import { procesarLotePagos } from "./acciones";

export type PagoLote = {
  id: number; fecha: string; revision: number; alumnoId?: number;
  alumno: string | null; pagador: string | null; operacion: string | null; saldo: number; documentoId: number | null;
  reserva: boolean; cuota?: { mensualidadId: number; monto: number; periodo: string };
};

export function SeleccionPagos({ filas, verificar, periodo }: { filas: PagoLote[]; verificar: boolean; periodo: string }) {
  const [eleccion, elegir] = useState<Record<number, string>>({});
  const [problemas, avisar] = useState<{ id: number; mensaje: string }[]>([]);
  const seleccionados = filas.filter((f) => eleccion[f.id]).length;
  return <Formulario accion={procesarLotePagos} alExito={(r) => {
    const datos = r.ok ? r.datos as { problemas: typeof problemas } | undefined : undefined;
    avisar(datos?.problemas ?? []);
    elegir({});
  }}>
    {problemas.length > 0 && <Aviso tipo="advertencia"><ul className="space-y-1">
      {problemas.map((p) => <li key={p.id}><Link href={`/pagos/${p.id}`} className="enlace">Pago #{p.id}</Link> · {p.mensaje}</li>)}
    </ul></Aviso>}
    {!filas.length && <EstadoVacio titulo={verificar ? "Sin pagos por verificar" : "Sin pagos por conciliar"} />}
    {filas.length > 0 && <>
    {verificar && <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="enlace text-sm" onClick={() => elegir(Object.fromEntries(filas.map((f) => [f.id, "verificar"])))}>Seleccionar los de esta página</button>
      {seleccionados > 0 && <button type="button" className="enlace text-sm" onClick={() => elegir({})}>Quitar selección</button>}
    </div>}
    <div className="tarjeta overflow-x-auto">
      <table className="tabla">
        <thead><tr><th>Pago</th><th>Pagador / alumno</th><th>Saldo</th><th>{verificar ? "Confirmar dinero" : "Asignar el pago"}</th></tr></thead>
        <tbody>{filas.map((f) => {
          const valor = eleccion[f.id] ?? "";
          const datos = { id: f.id, revision: f.revision, modo: valor, alumnoId: f.alumnoId,
            aplicaciones: valor === "conciliar" && f.cuota ? [{ mensualidadId: f.cuota.mensualidadId, monto: f.cuota.monto }] : undefined };
          return <tr key={f.id}>
            <td><Link href={`/pagos/${f.id}`} className="enlace">#{f.id}</Link>
              <span className="block text-xs">{formatearFecha(f.fecha)}{f.operacion && ` · Op. ${f.operacion}`}</span>
              {f.documentoId && <a href={`/api/documentos/${f.documentoId}`} target="_blank" rel="noreferrer" className="enlace text-xs">Ver comprobante</a>}
            </td>
            <td>{f.pagador ?? "Pagador sin identificar"}{f.alumno && <span className="block text-xs">{f.alumno}</span>}</td>
            <td className="whitespace-nowrap font-semibold">{formatearPesos(f.saldo)}</td>
            <td>
              {verificar ? <label className="flex gap-2 text-sm">
                <input type="checkbox" checked={valor === "verificar"} onChange={(e) => elegir((actual) => ({ ...actual, [f.id]: e.target.checked ? "verificar" : "" }))} />
                Recibido
              </label> : f.cuota || f.reserva ? <select className="campo min-w-44" aria-label={`Acción para pago ${f.id}`} value={valor}
                onChange={(e) => elegir((actual) => ({ ...actual, [f.id]: e.target.value }))}>
                <option value="">Elegir acción</option>
                {f.cuota && <option value="conciliar">{formatearPeriodo(f.cuota.periodo)}</option>}
                {f.reserva && <option value="reserva">Reserva · {formatearPeriodo(periodo)}</option>}
              </select> : <Link href={`/pagos/${f.id}`} className="enlace">Conciliar manualmente</Link>}
              {valor && <input type="hidden" name="seleccion" value={JSON.stringify(datos)} />}
            </td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <div className="max-w-sm"><Campo etiqueta="Motivo si afecta un mes cerrado" nombre="motivo" maxLength={400} /></div>
    <BotonEnviar {...(!seleccionados && { disabled: true })} variante="exito">
      {verificar ? "Confirmar" : "Conciliar"} {seleccionados} seleccionado(s)
    </BotonEnviar>
    </>}
  </Formulario>;
}
