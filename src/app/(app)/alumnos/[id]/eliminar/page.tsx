import { notFound } from "next/navigation";
import Link from "next/link";
import { requerirUsuario } from "@/server/auth/sesion";
import { db } from "@/server/db";
import { tieneHistorialAlumno } from "@/server/modulos/bajas";
import { nombreCompleto } from "@/lib/formato";
import { formatearRut } from "@/lib/rut";
import { Formulario, Campo, BotonEnviar } from "@/components/ui/formularios";
import { accionEliminarAlumno } from "../../acciones";

export default async function ConfirmarBaja({ params }: { params: Promise<{ id: string }> }) {
  await requerirUsuario(["admin"]);
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const a = await db.query.alumnos.findFirst({
    where: (t, { and, eq, isNull }) => and(eq(t.id, id), isNull(t.eliminadoEn)),
    with: { persona: true, bus: true },
  });
  if (!a) notFound();
  const protegido = await tieneHistorialAlumno(id);
  const modo = protegido ? "archivar" : "eliminar";
  return (
    <section className="tarjeta mx-auto max-w-xl space-y-5 p-6">
      <h1 className="text-2xl font-bold">{protegido ? "Archivar alumno" : "Eliminar alumno"}</h1>
      <div className="rounded-lg bg-slate-100 p-4">
        <b>{nombreCompleto(a.persona)}</b>
        <p>
          Ficha #{a.id} · {a.persona.rut ? formatearRut(a.persona.rut) : "Sin RUT"} ·{" "}
          {a.bus ? "Bus " + a.bus.numero : "Sin bus"}
        </p>
      </div>
      <p className="text-sm text-slate-700">
        {protegido
          ? "Esta ficha tiene historial protegido. Saldrá de las listas activas y del conteo de reservas. Se conservan los pagos, las cuotas y los documentos. Si hay dinero por devolver, revisa la devolución antes de archivar."
          : "Se borrará definitivamente la ficha de la base y se desvincularán sus apoderados. Si la persona no tiene otros vínculos, también se eliminará su registro. Esta acción es irreversible."}
      </p>
      <Formulario accion={accionEliminarAlumno.bind(null, id)}>
        <input type="hidden" name="modo" value={modo} />
        <input type="hidden" name="revision" value={a.actualizadoEn.toISOString()} />
        <Campo etiqueta="Motivo" nombre="motivo" minLength={3} maxLength={300} required />
        <label className="flex gap-2 text-sm">
          <input type="checkbox" name="confirmar" value="SI" required />
          Confirmo que revisé el nombre y el número de ficha.
        </label>
        <div className="flex items-center gap-4">
          <BotonEnviar variante="peligro">{protegido ? "Confirmar archivo" : "Eliminar definitivamente"}</BotonEnviar>
          <Link href={`/alumnos/${id}`} className="enlace">
            Cancelar
          </Link>
        </div>
      </Formulario>
    </section>
  );
}
