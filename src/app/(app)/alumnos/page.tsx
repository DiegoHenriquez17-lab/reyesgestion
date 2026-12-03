import { requerirUsuario } from "@/server/auth/sesion";
import { listarAlumnos } from "@/server/modulos/alumnos";
import { listarBuses, listarServicios } from "@/server/modulos/catalogos";
import { Aviso, BotonEnlace, EncabezadoPagina } from "@/components/ui/basicos";
import { ListadoAlumnos } from "./listado";

export const metadata = { title: "Alumnos" };

export default async function PaginaAlumnos({ searchParams }: { searchParams: Promise<{ eliminado?: string }> }) {
  const usuario = await requerirUsuario();
  const [lista, buses, servicios, sp] = await Promise.all([
    listarAlumnos({ incluirBusqueda: true }), listarBuses(), listarServicios(), searchParams,
  ]);
  const puedeEditar = usuario.rol !== "consulta";

  return (
    <>
      <EncabezadoPagina titulo="Alumnos" acciones={puedeEditar && (
        <>
          <BotonEnlace href="/importar?destino=alumnos" variante="secundario">Importar</BotonEnlace>
          <BotonEnlace href="/alumnos/nuevo">+ Nuevo alumno</BotonEnlace>
        </>
      )} />
      {sp.eliminado === "1" && <div className="mb-4"><Aviso tipo="exito">Ficha eliminada del listado.</Aviso></div>}
      <ListadoAlumnos alumnos={lista} buses={buses.map(({ bus }) => ({ id: bus.id, numero: bus.numero }))}
        servicios={servicios.map(({ id, nombre }) => ({ id, nombre }))} puedeEditar={puedeEditar} />
    </>
  );
}
