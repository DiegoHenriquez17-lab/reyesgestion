"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { after } from "next/server";
import { notificarAlumnoNuevo } from "@/server/notificaciones";
import { ejecutarAccion } from "@/server/acciones";
import {
  actualizarFichaAlumno,
  alumnoVigenteDePersona,
  crearAlumno,
  desvincularResponsable,
  registrarContinuidad2027,
  vincularResponsable,
} from "@/server/modulos/alumnos";
import { buscarPersonaPorRut, obtenerOCrearPersona, posiblesDuplicados } from "@/server/modulos/personas";
import { eliminarFichaAlumno } from "@/server/modulos/bajas";
import { ErrorNegocio } from "@/server/errores";
import { esquemaPersona, formDataAObjeto } from "@/lib/validaciones";
import { nombreCompleto } from "@/lib/formato";
import { normalizarTexto } from "@/lib/texto";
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
  return guardarNuevoAlumno(null, fd);
}

export async function accionCrearAlumnoConPersona(personaId: number, _: unknown, fd: FormData): Promise<ResultadoAccion<unknown>> {
  return guardarNuevoAlumno(personaId, fd);
}

async function guardarNuevoAlumno(personaId: number | null, fd: FormData): Promise<ResultadoAccion<unknown>> {
  const { o, persona, alumno } = separar(fd);
  const r = await ejecutarAccion(
    async (ctx) => {
      const datosPersona = esquemaPersona.parse(persona);
      let personaExistenteId = personaId;
      if (!personaExistenteId) {
        const porRut = await buscarPersonaPorRut(datosPersona.rut);
        if (porRut) {
          const nombreCoincide = normalizarTexto(nombreCompleto(porRut)) === normalizarTexto(nombreCompleto(datosPersona))
            || (!datosPersona.apellidos && normalizarTexto(porRut.nombres) === normalizarTexto(datosPersona.nombres));
          if (!nombreCoincide) {
            throw new ErrorNegocio("Ese RUT ya está registrado con otro nombre. Revisa los datos antes de continuar.", undefined, [
              { href: `/personas/${porRut.id}`, texto: "Abrir registro de la persona" },
            ]);
          }
          personaExistenteId = porRut.id;
        }
      }
      if (!personaExistenteId && !o.confirmarDuplicado) {
        const dupes = await posiblesDuplicados(datosPersona, { limite: 3 });
        if (dupes.length) {
          const enlaces = await Promise.all(dupes.map(async ({ persona: candidata }) => {
            const ficha = await alumnoVigenteDePersona(candidata.id);
            const nombre = nombreCompleto(candidata);
            const identificacion = candidata.rut ? ` (${candidata.rut})` : "";
            return ficha
              ? { href: `/alumnos/${ficha.id}`, texto: `Ver ficha de alumno de ${nombre}${identificacion}` }
              : { href: `/alumnos/nuevo?personaId=${candidata.id}`, texto: `Crear ficha para ${nombre}${identificacion}` };
          }));
          throw new ErrorNegocio(
            "Encontré personas con un nombre parecido. Abre su ficha o elige a la persona que quieres dar de alta. Si se trata de alguien distinto, marca «Crear como persona nueva».",
            undefined,
            enlaces,
          );
        }
      }
      const apNombre = String(o.apNombres ?? "").trim();
      const creado = await crearAlumno(ctx, {
        personaId: personaExistenteId,
        persona: datosPersona,
        completarPersona: !!personaExistenteId,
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
      // Aviso por correo a la empresa, después de responder (si falla, el registro ya quedó guardado).
      const h = await headers();
      const origen = h.get("origin") ?? (h.get("host") ? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}` : null);
      after(() => notificarAlumnoNuevo(creado.id, ctx.usuarioNombre, origen));
      return creado;
    },
    { revalidar: ["/alumnos", "/buses", "/buscar", "/"] },
  );
  if (r.ok) redirect(`/alumnos/${(r.datos as { id: number }).id}?creado=1`);
  return r;
}

export async function accionEditarAlumno(id: number, _: unknown, fd: FormData) {
  const { o, persona, alumno } = separar(fd);
  const r = await ejecutarAccion((ctx) => actualizarFichaAlumno(ctx, id, { persona, alumno, sincronizar: fd.has("sincronizar") }, String(o.motivo ?? "") || null), {
    revalidar: ["/"],
  });
  if (r.ok) redirect(`/alumnos/${id}`);
  return r;
}

export async function accionContinuidad2027(id: number, _: unknown, fd: FormData) {
  return ejecutarAccion(async (ctx) => {
    const respuesta = fd.get("continua2027");
    if (respuesta !== "si" && respuesta !== "no") throw new ErrorNegocio("Marca Sí o No.");
    await registrarContinuidad2027(ctx, id, respuesta === "si");
  }, { revalidar: [`/alumnos/${id}`, "/alumnos", "/buses", "/buscar", "/mensualidades", "/"], alertas: false, mensaje: "Continuidad guardada." });
}

export async function accionEliminarAlumno(id: number, _: unknown, fd: FormData) {
  const r = await ejecutarAccion((ctx) => {
    if(fd.get("confirmar")!=="SI")throw new ErrorNegocio("Confirma que revisaste la ficha.");
    return eliminarFichaAlumno(ctx,id,String(fd.get("motivo")??""),String(fd.get("modo")),String(fd.get("revision")));
  }, {
    roles: ["admin"], revalidar: ["/"],
  });
  if (r.ok) redirect(r.datos==="archivar"?"/alumnos?eliminado=archivo":"/alumnos?eliminado=1");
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
  return ejecutarAccion((ctx) => desvincularResponsable(ctx, alumnoId, responsableId, "Quitado desde la ficha"), {
    revalidar: [`/alumnos/${alumnoId}`],
  });
}
