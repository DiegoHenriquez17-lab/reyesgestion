import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirUsuario } from "@/server/auth/sesion";
import { hoy } from "@/server/fechas";
import { periodoDeReserva } from "@/lib/reservas";
import { disponibilidad } from "@/lib/cupos";
import { busesParaAsignar, listarServicios } from "@/server/modulos/catalogos";
import { listaTurnos } from "@/server/modulos/reasignacion";
import { EncabezadoPagina } from "@/components/ui/basicos";
import { Turnos } from "./turnos";

export const metadata = { title: "Turnos y reasignaciones" };

export default async function PaginaTurnos({ params }: { params: Promise<{ id: string }> }) {
  await requerirUsuario(["admin", "operador"]);
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) notFound();
  const periodo = periodoDeReserva(hoy());
  const [buses, alumnos, servicios] = await Promise.all([
    busesParaAsignar(false, periodo), listaTurnos(id, periodo), listarServicios(true),
  ]);
  const bus = buses.find(b => b.id === id);
  if (!bus) notFound();
  const grupos = new Map<string, number>();
  for (const a of alumnos) grupos.set(a.servicio, (grupos.get(a.servicio) ?? 0) + 1);
  const exceso = bus.capacidad ? alumnos.length - bus.capacidad : 0;
  return (
    <>
      <EncabezadoPagina titulo={`Bus ${bus.numero} · Turnos y reasignaciones`}
        volver={{ href: "/buses", texto: "Buses" }}
        descripcion={`Marzo ${bus.anio} · ${disponibilidad(alumnos.length, bus.capacidad)}`} />
      <section className="tarjeta mb-4 space-y-3 p-4">
        {exceso > 0 && <p className="rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-950">
          Si todos viajan juntos, {exceso === 1 ? "falta 1 asiento" : `faltan ${exceso} asientos`}. Todas las fichas se conservan.
          Comprueba los turnos antes de salir.
        </p>}
        <div className="flex flex-wrap gap-2">
          {Array.from(grupos, ([nombre, n]) => (
            <span key={nombre} className="rounded-lg bg-slate-100 px-3 py-2 text-sm">{nombre} · <b>{n}</b></span>
          ))}
        </div>
        <p className="text-sm text-slate-600">
          El total cuenta a cada alumno con o sin pago. Cambiar de turno en el mismo bus mantiene ese total.
          {" "}<Link href="/servicios" className="enlace">Crear o revisar recorridos en Servicios</Link>
        </p>
      </section>
      <Turnos bus={bus} periodo={periodo} alumnos={alumnos}
        buses={buses.filter(b => b.activo || b.id === id)}
        servicios={servicios.map(s => ({ id: s.id, nombre: s.nombre }))} />
    </>
  );
}
