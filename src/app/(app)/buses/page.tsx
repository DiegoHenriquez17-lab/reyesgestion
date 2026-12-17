import { Paginador } from "@/components/ui/paginador";
import { cortarPagina } from "@/lib/paginacion";
import Link from "next/link";
import { requerirUsuario } from "@/server/auth/sesion";
import { hoy } from "@/server/fechas";
import { periodoDeReserva } from "@/lib/reservas";
import { cuposReservados, listarReservasYObservaciones } from "@/server/informes/escolares";
import { formatearPesos } from "@/lib/formato";
import { listarBuses } from "@/server/modulos/catalogos";
import { BotonEnlace, EncabezadoPagina, Insignia, Tarjeta } from "@/components/ui/basicos";
import { accionGuardarBus } from "./acciones";
import { FormularioBus } from "./formulario";

export const metadata = { title: "Buses" };

export default async function PaginaBuses({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  await requerirUsuario(["admin", "operador"]);
  const anio = Number(periodoDeReserva(hoy()).slice(0, 4));
  const [lista, sp, reservas] = await Promise.all([listarBuses(), searchParams, listarReservasYObservaciones(anio)]);
  const resumen = cuposReservados(reservas);
  const { filas, rango } = cortarPagina(lista, sp.pagina);
  return (
    <>
      <EncabezadoPagina
        titulo="Buses"
        descripcion="Administra los buses y sus asignaciones."
        acciones={
          <Link href="/flota" className="enlace text-sm">
            Control de flota y vencimientos
          </Link>
        }
      />
      <Tarjeta titulo="Agregar bus" className="mb-6">
        <FormularioBus accion={accionGuardarBus.bind(null, null)} />
      </Tarjeta>
      <Paginador rango={rango} etiqueta="Páginas de buses" ruta="/buses" filtros={sp} />
      <div className="space-y-3">
        {filas.map(({ bus, totalAlumnos }) => {
          const datos = resumen.get(bus.id);
          const n = datos?.confirmadas ?? 0;
          const libre = bus.capacidad == null ? null : bus.capacidad - n;
          return (
            <article key={bus.id} className="tarjeta flex flex-wrap items-center justify-between gap-4 p-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/buses/${bus.id}`} className="text-lg font-bold text-slate-900 hover:underline">
                    Bus {bus.numero}
                  </Link>
                  {bus.patente && <Insignia>{bus.patente}</Insignia>}
                  {!bus.activo && <Insignia color="gris">Inactivo</Insignia>}
                </div>
                {bus.descripcion && <p className="text-sm text-slate-600">{bus.descripcion}</p>}
                <Link href={`/alumnos?bus=${bus.id}&estado=activo`} className="enlace text-sm">
                  {totalAlumnos} {totalAlumnos === 1 ? "alumno activo" : "alumnos activos"}
                </Link>
                <p className="mt-2 text-sm">
                  <b>
                    Marzo {anio} · {n} {n === 1 ? "reserva confirmada" : "reservas confirmadas"}
                  </b>{" "}
                  · {formatearPesos(datos?.monto ?? 0)}
                </p>
                {libre != null &&
                  (libre <= 0 ? (
                    <p className="text-sm font-semibold text-red-700">
                      Sin cupos · {n} reservas para {bus.capacidad} asientos
                    </p>
                  ) : (
                    <p className="text-sm text-emerald-800">
                      {libre} cupos disponibles de {bus.capacidad}
                    </p>
                  ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <BotonEnlace
                  href={`/informes/reservas?anio=${anio}&bus=${encodeURIComponent(bus.numero)}`}
                  variante="secundario"
                >
                  Imprimir reservas
                </BotonEnlace>
                <BotonEnlace href={`/buses/${bus.id}#asistencia`}>Descargar lista</BotonEnlace>
                <BotonEnlace href={`/buses/${bus.id}`} variante="secundario">
                  Ver bus
                </BotonEnlace>
                <BotonEnlace href={`/buses/${bus.id}#documentos`}>Documentos</BotonEnlace>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
