"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { BotonEnlace, EstadoVacio, Insignia, Pesos } from "@/components/ui/basicos";
import { ESTADOS_ALUMNO, ESTADO_ALUMNO_ETIQUETA } from "@/lib/constantes";
import { formatearPesos, nombreCompleto } from "@/lib/formato";
import { formatearRut } from "@/lib/rut";
import { normalizarTexto } from "@/lib/texto";
import type { listarAlumnos } from "@/server/modulos/alumnos";

const POR_PAGINA = 40;
const sinSeparadores = (texto: string) => texto.replace(/[.\-]/g, "");

export function ListadoAlumnos({ alumnos, buses, servicios, puedeEditar }: {
  alumnos: Awaited<ReturnType<typeof listarAlumnos>>;
  buses: { id: number; numero: string }[];
  servicios: { id: number; nombre: string }[];
  puedeEditar: boolean;
}) {
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const palabras = normalizarTexto(q).split(" ").filter(Boolean);
  const bus = params.get("bus") ?? "";
  const servicio = params.get("servicio") ?? "";
  const estado = params.get("estado") ?? "activo";
  const continuidad = params.get("continuidad") ?? "";
  const deuda = params.get("deuda") === "1";
  const lista = alumnos.filter((a) =>
    (!bus || String(a.busId) === bus) && (!servicio || String(a.servicioId) === servicio) &&
    (estado === "todos" || a.estado === estado) && (!deuda || a.deuda > 0) &&
    (!continuidad || (continuidad === "pendiente" ? a.continua2027 == null : a.continua2027 === (continuidad === "si"))) &&
    palabras.every((palabra) => a.busqueda.includes(palabra) ||
      (/\d/.test(palabra) && sinSeparadores(a.busqueda).includes(sinSeparadores(palabra)))),
  );
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const pagina = Math.min(paginas, Math.max(1, Math.trunc(Number(params.get("pagina"))) || 1));
  const visibles = lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const deudaTotal = lista.reduce((suma, a) => suma + a.deuda, 0);
  const filtra = !!(q || bus || servicio || continuidad || deuda || estado !== "activo");

  function actualizar(campo: string, valor: string) {
    const url = new URL(window.location.href);
    if (valor) url.searchParams.set(campo, valor);
    else url.searchParams.delete(campo);
    if (campo !== "pagina") url.searchParams.delete("pagina");
    window.history.replaceState(null, "", url.pathname + url.search);
  }

  return (
    <>
      <div className="tarjeta mb-4 space-y-3 p-4" aria-label="Filtros de alumnos">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input type="search" aria-label="Buscar alumno, RUT o apoderado" placeholder="Buscar alumno, RUT o apoderado"
              value={q} onChange={(e) => actualizar("q", e.target.value)} className="campo pl-9" />
          </label>
          {filtra && <button type="button" onClick={() => window.history.replaceState(null, "", "/alumnos")}
            className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">
            <X className="size-4" aria-hidden /> Limpiar filtros
          </button>}
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
          <select aria-label="Bus" value={bus} onChange={(e) => actualizar("bus", e.target.value)} className="campo">
            <option value="">Todos los buses</option>
            {buses.map((b) => <option key={b.id} value={b.id}>Bus {b.numero}</option>)}
          </select>
          <select aria-label="Continuidad en 2027" value={continuidad} onChange={(e) => actualizar("continuidad", e.target.value)} className="campo">
            <option value="">Continuidad 2027</option><option value="pendiente">Pendiente</option>
            <option value="si">Sí continúa</option><option value="no">No continúa</option>
          </select>
          <select aria-label="Servicio" value={servicio} onChange={(e) => actualizar("servicio", e.target.value)} className="campo">
            <option value="">Todos los servicios</option>
            {servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
          <select aria-label="Estado del alumno" value={estado} onChange={(e) => actualizar("estado", e.target.value)} className="campo">
            <option value="todos">Todos los estados</option>
            {ESTADOS_ALUMNO.map((e) => <option key={e} value={e}>{ESTADO_ALUMNO_ETIQUETA[e]}</option>)}
          </select>
          <label className="flex items-center gap-2 px-2 text-sm text-slate-700">
            <input type="checkbox" checked={deuda} onChange={(e) => actualizar("deuda", e.target.checked ? "1" : "")} className="size-4" />
            Con deuda
          </label>
        </div>
      </div>
      <p className="mb-3 text-sm text-slate-600" aria-live="polite" aria-atomic="true">
        {lista.length} {lista.length === 1 ? "alumno" : "alumnos"}{deudaTotal > 0 && ` · deuda vencida ${formatearPesos(deudaTotal)}`}
      </p>
      {lista.length === 0 ? (
        <EstadoVacio titulo={filtra ? "No hay alumnos con estos filtros" : "No hay alumnos activos"}
          accion={puedeEditar && !filtra ? <BotonEnlace href="/alumnos/nuevo">Crear alumno</BotonEnlace> : undefined} />
      ) : (
        <div className="tarjeta overflow-x-auto">
          <table className="tabla">
            <thead>
              <tr>
                <th>Alumno</th>
                <th className="hidden md:table-cell">Apoderado</th>
                <th>Bus</th>
                <th className="hidden lg:table-cell">Servicio</th>
                <th className="text-right">Tarifa</th>
                <th className="text-right">Deuda vencida</th>
                <th className="hidden sm:table-cell">Estado</th>
                <th>2027</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((a) => (
                <tr key={a.id}>
                  <td>
                    <Link href={`/alumnos/${a.id}`} prefetch={false} className="enlace">
                      {nombreCompleto(a)}
                    </Link>
                    <span className="block text-xs text-slate-500">
                      {[a.rut && formatearRut(a.rut), a.establecimiento, a.curso].filter(Boolean).join(" · ")}
                    </span>
                  </td>
                  <td className="hidden md:table-cell">{a.titular ?? <span className="text-slate-400">—</span>}</td>
                  <td>{a.busNumero ? <Insignia color="azul">Bus {a.busNumero}</Insignia> : <span className="text-slate-400">—</span>}</td>
                  <td className="hidden lg:table-cell">{a.servicioNombre ?? "—"}</td>
                  <td className="text-right">
                    {a.tarifaMensual == null ? <span className="text-slate-500">—</span> : <Pesos monto={a.tarifaMensual} />}
                  </td>
                  <td className="text-right">
                    {a.deuda > 0 ? (
                      <span className="font-semibold text-red-700">
                        <Pesos monto={a.deuda} />
                        <span className="block text-[11px] font-normal">{a.mesesDeuda} mes(es)</span>
                      </span>
                    ) : (
                      <span className="text-emerald-700">Al día</span>
                    )}
                  </td>
                  <td className="hidden sm:table-cell">
                    <Insignia color={a.estado === "activo" ? "verde" : a.estado === "suspendido" ? "amarillo" : "gris"}>
                      {ESTADO_ALUMNO_ETIQUETA[a.estado]}
                    </Insignia>
                  </td>
                  <td>{a.continua2027 == null ? "Pendiente" : a.continua2027 ? "Sí" : "No"}</td>
                  <td>
                    <div className="flex gap-3">
                      <Link href={`/alumnos/${a.id}`} prefetch={false} className="enlace">Ver</Link>
                      {puedeEditar && <Link href={`/alumnos/${a.id}/editar`} className="enlace">Editar</Link>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {paginas > 1 && (
        <nav aria-label="Páginas de alumnos" className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-slate-600">Página {pagina} de {paginas}</span>
          <div className="flex gap-2">
            <button type="button" disabled={pagina === 1} onClick={() => actualizar("pagina", String(pagina - 1))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-40">Anterior</button>
            <button type="button" disabled={pagina === paginas} onClick={() => actualizar("pagina", String(pagina + 1))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-40">Siguiente</button>
          </div>
        </nav>
      )}
    </>
  );
}
