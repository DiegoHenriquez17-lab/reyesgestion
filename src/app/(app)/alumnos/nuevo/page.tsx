import { notFound, redirect } from "next/navigation";
import { requerirUsuario } from "@/server/auth/sesion";
import { listarBuses, listarServicios } from "@/server/modulos/catalogos";
import { alumnoVigenteDePersona } from "@/server/modulos/alumnos";
import { obtenerPersona } from "@/server/modulos/personas";
import { Aviso, EncabezadoPagina } from "@/components/ui/basicos";
import { accionCrearAlumno, accionCrearAlumnoConPersona } from "../acciones";
import { FormularioAlumno } from "../formulario-alumno";

export const metadata = { title: "Nuevo alumno" };

export default async function PaginaNuevoAlumno({ searchParams }: { searchParams: Promise<{ nombre?: string; personaId?: string }> }) {
  await requerirUsuario(["admin", "operador"]);
  const [buses, servicios, sp] = await Promise.all([listarBuses(true), listarServicios(true), searchParams]);
  const [nombres, ...resto] = (sp.nombre ?? "").split(" ");
  const personaId = Number(sp.personaId);
  if (sp.personaId && (!Number.isSafeInteger(personaId) || personaId <= 0)) notFound();
  const persona = sp.personaId ? await obtenerPersona(personaId) : null;
  if (sp.personaId && !persona) notFound();
  if (persona) {
    const ficha = await alumnoVigenteDePersona(persona.id);
    if (ficha) redirect(`/alumnos/${ficha.id}`);
  }
  return (
    <>
      <EncabezadoPagina titulo="Nuevo alumno" volver={{ href: "/alumnos", texto: "Alumnos" }} />
      {persona && <div className="mb-4"><Aviso>Se usará el registro de persona existente. Los datos pendientes se pueden completar aquí y el resto se puede actualizar desde la ficha creada.</Aviso></div>}
      <FormularioAlumno
        modo="crear"
        accion={persona ? accionCrearAlumnoConPersona.bind(null, persona.id) : accionCrearAlumno}
        personaExistente={!!persona}
        buses={buses.map((b) => b.bus)}
        servicios={servicios}
        valores={persona ? {
          nombres: persona.nombres, apellidos: persona.apellidos, rut: persona.rut, telefono: persona.telefono,
          email: persona.email, direccion: persona.direccion, comuna: persona.comuna,
        } : { nombres, apellidos: resto.join(" ") }}
      />
    </>
  );
}
