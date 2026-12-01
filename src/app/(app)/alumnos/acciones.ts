"use server";

import { redirect } from "next/navigation";
import { ejecutarAccion } from "@/server/acciones";
import {
  actualizarFichaAlumno,
  crearAlumno,
  desvincularResponsable,
  eliminarFichaAlumno,
  registrarContinuidad2027,
  vincularResponsable,
} from "@/server/modulos/alumnos";
import { obtenerOCrearPersona, posiblesDuplicados } from "@/server/modulos/personas";
import { ErrorNegocio } from "@/server/errores";
import { esquemaPersona, formDataAObjeto } from "@/lib/validaciones";
import { nombreCompleto } from "@/lib/formato";
import type { ResultadoAccion } from "@/lib/utils";
import { and, eq, isNull } from "drizzle-orm";
import { guardarArchivo } from "@/server/almacenamiento";
import { auditar } from "@/server/auditoria";
import { db } from "@/server/db";
import { alumnos } from "@/server/db/schema";

function separar(fd: FormData) {
  const o = formDataAObjeto(fd, ["apEsTitular", "apEsPagador", "confirmarDuplicado"]);
  const persona = {
    nombres: o.nombres,
    apellidos: o.apellidos,
    rut: o.rut,
    telefono: o.telefono,
    email: o.email,
    direccion: o.direccion,
    comuna: o.comuna,
    observaciones: o.observacionesPersona,
  };
  const alumno = {
    establecimiento: o.establecimiento,
    curso: o.curso,
    busId: o.busId,
    servicioId: o.servicioId,
    tarifaMensual: o.tarifaMensual,
    diaVencimiento: o.diaVencimiento,
    fechaIngreso: o.fechaIngreso,
    fechaRetiro: o.fechaRetiro,
    estado: o.estado || "activo",
    observaciones: o.observaciones,
  };
  return { o, persona, alumno };
}

export async function accionCrearAlumno(_: unknown, fd: FormData): Promise<ResultadoAccion<unknown>> {
  const { o, persona, alumno } = separar(fd);
  const r = await ejecutarAccion(
    async (ctx) => {
      const datosPersona = esquemaPersona.parse(persona);
      if (!o.confirmarDuplicado) {
        const dupes = await posiblesDuplicados(datosPersona, { limite: 3 });
        if (dupes.length) {
          throw new ErrorNegocio(
            `Posible registro existente: ${dupes.map((d) => `${nombreCompleto(d.persona)}${d.persona.rut ? ` (${d.persona.rut})` : ""} — ${d.motivo}`).join("; ")}. ` +
              "Búscalo en el buscador o marca «Crear de todas formas».",
          );
        }
      }
      const apNombre = String(o.apNombres ?? "").trim();
      return crearAlumno(ctx, {
        persona: datosPersona,
        alumno,
        apoderado: apNombre
          ? {
              persona: esquemaPersona.parse({
                nombres: apNombre,
                apellidos: o.apApellidos,
                rut: o.apRut,
                telefono: o.apTelefono,
                email: o.apEmail,
              }),
              esApoderado: true,
              esTitular: !!o.apEsTitular,
              esPagador: !!o.apEsPagador,
              parentesco: String(o.apParentesco ?? "") || null,
            }
          : null,
      });
    },
    { revalidar: ["/alumnos", "/"] },
  );
  if (r.ok) redirect(`/alumnos/${(r.datos as { id: number }).id}?creado=1`);
  return r;
}

export async function accionEditarAlumno(id: number, _: unknown, fd: FormData) {
  const { o, persona, alumno } = separar(fd);
  const r = await ejecutarAccion((ctx) => actualizarFichaAlumno(ctx, id, { persona, alumno }, String(o.motivo ?? "") || null), {
    revalidar: [`/alumnos/${id}`, "/alumnos"],
  });
  if (r.ok) redirect(`/alumnos/${id}`);
  return r;
}

export async function accionContinuidad2027(id: number, _: unknown, fd: FormData) {
  return ejecutarAccion(async (ctx) => {
    const respuesta = fd.get("continua2027");
    if (respuesta !== "si" && respuesta !== "no") throw new ErrorNegocio("Marca Sí o No.");
    await registrarContinuidad2027(ctx, id, respuesta === "si");
  }, { revalidar: [`/alumnos/${id}`, "/alumnos", "/mensualidades", "/"], alertas: false, mensaje: "Continuidad guardada." });
}

export async function accionEliminarAlumno(id: number, _: unknown, fd: FormData) {
  const r = await ejecutarAccion((ctx) => eliminarFichaAlumno(ctx, id, String(fd.get("motivo") ?? "")), {
    roles: ["admin"], revalidar: ["/alumnos", "/"], alertas: false,
  });
  if (r.ok) redirect("/alumnos?eliminado=1");
  return r;
}

const TIPOS_ADJUNTO = new Map([
  ["pdf", "application/pdf"], ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], ["csv", "text/csv"],
  ["jpg", "image/jpeg"], ["jpeg", "image/jpeg"], ["png", "image/png"], ["webp", "image/webp"],
]);

export async function accionAdjuntarAlumno(id: number, _: unknown, fd: FormData) {
  return ejecutarAccion(async (ctx) => {
    const archivo = fd.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) throw new ErrorNegocio("Selecciona un archivo.");
    const extension = archivo.name.split(".").pop()?.toLowerCase() ?? "";
    const mime = TIPOS_ADJUNTO.get(extension);
    if (!mime) throw new ErrorNegocio("Selecciona un PDF, Word, Excel, CSV o una imagen JPG, PNG o WebP.");
    const [alumno] = await db.select({ id: alumnos.id }).from(alumnos).where(and(eq(alumnos.id, id), isNull(alumnos.eliminadoEn)));
    if (!alumno) throw new ErrorNegocio("El alumno no existe.");
    const { documento } = await guardarArchivo(new File([archivo], archivo.name, { type: mime }), {
      tipo: mime.startsWith("image/") ? "foto" : "otro", usuarioId: ctx.usuarioId, entidadTipo: "alumno", entidadId: id,
    });
    await auditar(db, ctx, { accion: "adjuntar_documento", entidad: "alumno", entidadId: id, resumen: documento.nombreOriginal,
      despues: { documentoId: documento.id } });
  }, { revalidar: [`/alumnos/${id}`], alertas: false, mensaje: "Documento adjuntado." });
}

export async function accionAgregarResponsable(alumnoId: number, _: unknown, fd: FormData) {
  const o = formDataAObjeto(fd, ["esApoderado", "esTitular", "esPagador"]);
  return ejecutarAccion(
    async (ctx) => {
      const persona = await obtenerOCrearPersona(
        ctx,
        esquemaPersona.parse({ nombres: o.nombres, apellidos: o.apellidos, rut: o.rut, telefono: o.telefono, email: o.email }),
      );
      return vincularResponsable(ctx, alumnoId, persona.id, {
        esApoderado: !!o.esApoderado,
        esTitular: !!o.esTitular,
        esPagador: !!o.esPagador,
        parentesco: String(o.parentesco ?? "") || null,
      });
    },
    { revalidar: [`/alumnos/${alumnoId}`], mensaje: "Responsable agregado." },
  );
}

export async function accionQuitarResponsable(alumnoId: number, responsableId: number, _estado?: unknown, _fd?: FormData) {
  return ejecutarAccion((ctx) => desvincularResponsable(ctx, responsableId, "Quitado desde la ficha"), {
    revalidar: [`/alumnos/${alumnoId}`],
  });
}
