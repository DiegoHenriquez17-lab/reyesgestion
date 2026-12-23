"use client";

import { useState } from "react";
import Link from "next/link";
import { normalizarTexto } from "@/lib/texto";
import { Aviso } from "@/components/ui/basicos";
import { BotonEnviar, Campo, Selector } from "@/components/ui/formularios";
import type { listaTurnos } from "@/server/modulos/reasignacion";
import { accionTurno } from "../../acciones";
import { AvisoCupos, opcionesBus, type BusAsignable } from "../../aviso-cupos";

type Datos = {
  alumnos: Awaited<ReturnType<typeof listaTurnos>>;
  buses: BusAsignable[];
  bus: BusAsignable;
  servicios: { id: number; nombre: string }[];
  periodo: string;
};

export function Turnos({ alumnos, bus, buses, servicios, periodo }: Datos) {
  const [q, buscar] = useState("");
  const [id, elegir] = useState("");
  const [destino, cambiarBus] = useState(bus.id);
  const [ruta, cambiarRuta] = useState("ninguno");
  const [mensaje, mostrar] = useState("");
  const [error, mostrarError] = useState("");
  const [guardando, guardar] = useState(false);
  const pendientes = alumnos.filter(a => a.pendiente);
  const lista = [...pendientes, ...alumnos.filter(a => !a.pendiente)]
    .filter(a => normalizarTexto(`${a.nombre} ${a.servicio}`).includes(normalizarTexto(q)));
  const alumno = lista.find(a => a.id === Number(id));
  function seleccionar(valor: string) {
    elegir(valor);
    cambiarBus(bus.id);
    cambiarRuta(String(alumnos.find(a => a.id === Number(valor))?.servicioId ?? "ninguno"));
    mostrar("");
    mostrarError("");
  }
  const rutas = servicios.map(s => ({ valor: s.id, texto: s.nombre }));
  if (alumno?.servicioId && !servicios.some(s => s.id === alumno.servicioId))
    rutas.push({ valor: alumno.servicioId, texto: alumno.servicio + " (actual)" });
  const cambia = alumno && (bus.id !== destino || String(alumno.servicioId ?? "ninguno") !== ruta);
  async function enviar(fd: FormData) {
    if (!alumno || guardando) return;
    guardar(true);
    mostrarError("");
    try {
      const r = await accionTurno({ busId: bus.id, periodo, alumnoId: alumno.id, servicioId: alumno.servicioId }, null, fd);
      if (!r.ok) return mostrarError(r.error);
      seleccionar("");
      buscar("");
      mostrar(r.mensaje ?? "Guardado.");
    } catch {
      mostrarError("No se pudo confirmar el resultado. Recarga la nómina antes de volver a intentarlo.");
    } finally {
      guardar(false);
    }
  }
  return (
    <section className="tarjeta min-w-0 space-y-4 p-4">
      {mensaje && <div role="status"><Aviso tipo="exito">{mensaje}</Aviso></div>}
      {error && <div role="alert"><Aviso tipo="error">{error}</Aviso></div>}
      {!alumnos.length && <p>Este bus no tiene alumnos asignados para marzo.</p>}
      <fieldset className="min-w-0 space-y-4" disabled={guardando} hidden={!alumnos.length}>
      <h2 className="font-bold">Pendientes de reasignación · {pendientes.length}</h2>
      {pendientes.length > 0 && <div className="flex flex-wrap gap-2">
        {pendientes.map(a => <button type="button" key={a.id}
          onClick={() => { buscar(""); seleccionar(String(a.id)); }}
          className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950 hover:bg-amber-200">{a.nombre} · #{a.id}</button>)}
      </div>}
      <div className="grid gap-3 md:grid-cols-2">
        <Campo etiqueta="Buscar alumno o recorrido" nombre="buscar" type="search" value={q}
          onChange={e => { buscar(e.target.value); seleccionar(""); }} />
        <Selector etiqueta="Alumno" nombre="alumno" value={id} className="min-w-0"
          vacio={lista.length ? "Selecciona una ficha" : "Sin coincidencias"}
          onChange={e => seleccionar(e.target.value)}
          opciones={lista.map(a => ({ valor: a.id, texto: `${a.pendiente ? "Pendiente · " : ""}${a.nombre} · #${a.id} · ${a.servicio}` }))} />
      </div>
      {alumno && <form key={alumno.id} action={enviar} className="space-y-4">
        <p className="border-t border-slate-200 pt-4 text-sm">
          <Link className="enlace" href={`/alumnos/${alumno.id}`}>{alumno.nombre}</Link>
          {" · "}Bus {bus.numero} · {alumno.servicio}
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          <Selector nombre="busId" etiqueta="Bus de destino" value={destino} opciones={opcionesBus(buses)}
            onChange={e => cambiarBus(Number(e.target.value))} />
          <Selector nombre="servicioId" etiqueta="Recorrido de destino" value={ruta}
            opciones={[{ valor: "ninguno", texto: "Sin recorrido" }, ...rutas]}
            onChange={e => cambiarRuta(e.target.value)} />
        </div>
        {destino !== bus.id && <AvisoCupos bus={buses.find(b => b.id === destino)} />}
        <p className="text-sm text-slate-600">
          {cambia ? "Al confirmar se actualiza la ficha y se mantienen los pagos y acuerdos."
            : "Puedes dejar la revisión pendiente sin cambiar el cupo. Para reasignar ahora, elige otro bus o recorrido."}
        </p>
        <div className="flex flex-wrap gap-2">
          {cambia ? <BotonEnviar name="accion" value="mover">Confirmar reasignación</BotonEnviar> :
            <BotonEnviar name="accion" value={alumno.pendiente ? "resolver" : "marcar"} variante="secundario">
              {alumno.pendiente ? "Cerrar revisión sin mover" : "Dejar pendiente de reasignación"}
            </BotonEnviar>}
        </div>
      </form>}
      </fieldset>
    </section>
  );
}
