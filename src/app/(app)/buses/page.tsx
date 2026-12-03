import Link from "next/link";
import { requerirUsuario } from "@/server/auth/sesion";
import { listarBuses } from "@/server/modulos/catalogos";
import { BotonEnlace, EncabezadoPagina, Insignia, Tarjeta } from "@/components/ui/basicos";
import { accionGuardarBus } from "./acciones";
import { FormularioBus } from "./formulario";

export const metadata = { title: "Buses" };

export default async function PaginaBuses() {
  await requerirUsuario(["admin", "operador"]);
  const lista = await listarBuses();
  return (
    <>
      <EncabezadoPagina
        titulo="Buses"
        descripcion="Administra los buses y sus asignaciones."
        acciones={<Link href="/flota" className="enlace text-sm">Control de flota y vencimientos</Link>}
      />
      <Tarjeta titulo="Agregar bus" className="mb-6">
        <FormularioBus accion={accionGuardarBus.bind(null, null)} />
      </Tarjeta>
      <div className="space-y-3">
        {lista.map(({ bus, totalAlumnos }) => (
          <article key={bus.id} className="tarjeta flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/buses/${bus.id}`} className="text-lg font-bold text-slate-900 hover:underline">Bus {bus.numero}</Link>
                {bus.patente && <Insignia>{bus.patente}</Insignia>}
                {!bus.activo && <Insignia color="gris">Inactivo</Insignia>}
              </div>
              {bus.descripcion && <p className="text-sm text-slate-600">{bus.descripcion}</p>}
              <Link href={`/alumnos?bus=${bus.id}&estado=todos`} className="enlace text-sm">{totalAlumnos} alumno(s)</Link>
            </div>
            <div className="flex flex-wrap gap-2">
              <BotonEnlace href={`/buses/${bus.id}`} variante="secundario">Ver bus</BotonEnlace>
              <BotonEnlace href={`/buses/${bus.id}#documentos`}>Documentos</BotonEnlace>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
