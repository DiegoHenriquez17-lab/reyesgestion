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
      {sp.eliminado === "1" && <div className="mb-4"><Aviso tipo="exito">Ficha eliminada. Puedes volver a ingresar al alumno.</Aviso></div>}
      {sp.eliminado==="archivo" && <Aviso tipo="exito">Ficha archivada. Se conservan sus movimientos. Para reingresar, busca a la persona y elige Crear ficha de alumno.</Aviso>}
      <ListadoAlumnos admin={usuario.rol==="admin"} alumnos={lista} buses={buses.map(({ bus }) => ({ id: bus.id, numero: bus.numero }))}
        servicios={servicios.map(({ id, nombre }) => ({ id, nombre }))} puedeEditar={puedeEditar} />
    </>
  );
}
