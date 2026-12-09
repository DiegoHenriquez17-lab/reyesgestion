"use server";

import { redirect } from "next/navigation";
import { ejecutarAccion } from "@/server/acciones";
import { anularPago, cambiarVerificacion, conciliarPago, convertirPagoEnReserva, quitarAplicacion, registrarPago, type Aplicacion } from "@/server/modulos/pagos";
import { mensualidadesConSaldo } from "@/server/modulos/alumnos";
import { guardarArchivo, tipoFuenteDeArchivo } from "@/server/almacenamiento";
import { contextoAccion } from "@/server/auth/sesion";
import { db } from "@/server/db";
import { documentos, pagos } from "@/server/db/schema";
import { eq } from "drizzle-orm";
import { formDataAObjeto } from "@/lib/validaciones";
import { parsearMonto } from "@/lib/formato";
import type { ResultadoAccion } from "@/lib/utils";
import { notaDelAbonoPendiente, periodoDeReserva } from "@/lib/reservas";
import { editarAbono, programarReserva, revisarReserva } from "@/server/modulos/acuerdos-reserva";
import { hoy } from "@/server/fechas";
import { ErrorNegocio } from "@/server/errores";
import { auditar, bloquearCobranza } from "@/server/auditoria";

function leerAplicaciones(fd: FormData): Aplicacion[] {
  const salida: Aplicacion[] = [];
  for (const [k, v] of fd.entries()) {
    const m = /^aplicar_(\d+)$/.exec(k);
    if (!m) continue;
    const monto = parsearMonto(v);
    if (monto && monto > 0) salida.push({ mensualidadId: Number(m[1]), monto });
  }
  return salida;
}

/** Para el formulario de pago: mensualidades con saldo del alumno elegido. */
export async function accionMensualidadesDeAlumno(alumnoId: number) {
  await contextoAccion(["admin", "operador", "consulta"]);
  const lista = await mensualidadesConSaldo(alumnoId);
  return lista.map((m) => ({ id: m.id, periodo: m.periodo, saldo: m.monto - m.montoPagado, fechaVencimiento: m.fechaVencimiento }));
}

export async function accionRegistrarPago(_: unknown, fd: FormData): Promise<ResultadoAccion<unknown>> {
  const o = formDataAObjeto(fd, ["verificado", "permitirDuplicado"]);
  const aplicaciones = leerAplicaciones(fd);
  const archivo = fd.get("comprobante");
  const r = await ejecutarAccion(
    async (ctx) => {
      return db.transaction(async (tx) => {
        let documentoId: number | null = null;
        if (archivo instanceof File && archivo.size > 0) {
          const { documento } = await guardarArchivo(archivo, { tipo: "voucher", usuarioId: ctx.usuarioId, entidadTipo: "pago" }, tx);
          documentoId = documento.id;
        }
        const pago = await registrarPago(
          ctx,
          {
            datos: o,
            origen: documentoId ? "voucher" : "manual",
            documentoId,
            aplicaciones,
            permitirDuplicado: !!o.permitirDuplicado,
            motivo: String(o.motivo ?? "") || null,
          },
          tx,
        );
        if (documentoId) await tx.update(documentos).set({ entidadId: pago.id }).where(eq(documentos.id, documentoId));
        return pago;
      });
    },
    { revalidar: ["/pagos", "/alumnos", "/"] },
  );
  if (r.ok) redirect(`/pagos/${(r.datos as { id: number }).id}?registrado=1`);
  return r;
}

export async function accionConciliar(pagoId: number, _: unknown, fd: FormData) {
  const o = formDataAObjeto(fd, ["registrarPagador"]);
  const aplicaciones = leerAplicaciones(fd);
  const pagadorPersonaId = Number(o.pagadorPersonaId) || undefined;
  return ejecutarAccion(
    (ctx) =>
      conciliarPago(ctx, pagoId, aplicaciones, {
        motivo: String(o.motivo ?? "").trim() || null,
        registrarPagador: o.registrarPagador ? { personaId: pagadorPersonaId, nombre: String(o.nombrePagador ?? "") } : null,
      }),
    { revalidar: [`/pagos/${pagoId}`, "/pagos", "/alumnos", "/"], mensaje: "Pago conciliado." },
  );
}

export async function accionRegistrarReserva(alumnoId: number, periodo: string, _: unknown, fd: FormData) {
  const r = await ejecutarAccion(async (ctx) => {
    if (periodo !== periodoDeReserva(hoy())) throw new ErrorNegocio("La temporada cambió. Vuelve a abrir la ficha para registrar la reserva.");
    const datos = formDataAObjeto(fd);
    if (String(datos.fechaPago ?? "") > hoy()) throw new ErrorNegocio("Ingresa la fecha en que recibiste el abono.");
    const archivo = fd.get("comprobante");
    const adjunto = archivo instanceof File && archivo.size > 0 ? archivo : null;
    if (adjunto && !["imagen", "pdf"].includes(tipoFuenteDeArchivo(adjunto.name, adjunto.type) ?? "")) {
      throw new ErrorNegocio("El comprobante debe ser una foto o un PDF.");
    }
    return db.transaction(async (tx) => {
      const actual = await revisarReserva(tx, alumnoId, periodo, String(fd.get("revision")));
      if (fd.get("tipo") === "acuerdo") {
        await programarReserva(tx, ctx, alumnoId, periodo, actual, { fecha: String(fd.get("fechaAcordada") ?? ""),
          monto: Number(fd.get("monto")), observaciones: String(fd.get("observaciones") ?? ""), motivo: String(fd.get("motivo") ?? "") });
        return;
      }
      if (notaDelAbonoPendiente(String(datos.observaciones ?? ""), Number(periodo.slice(0,4)))) throw new ErrorNegocio("La observación indica que el dinero está pendiente. Usa «Pagará en otra fecha» o corrige la observación para confirmar el abono.");
      if (fd.get("tipo") !== "abono") throw new ErrorNegocio("Elige el tipo de reserva.");
      if (adjunto && actual.pago?.documentoId) throw new ErrorNegocio("Esta reserva ya tiene un comprobante.");
      const pago = actual.pago ? await editarAbono(tx, ctx, actual.pago, datos, String(fd.get("motivo") ?? "")) : await registrarPago(ctx, {
        datos: { ...datos, alumnoId, verificado: true },
        origen: adjunto ? "voucher" : "manual",
      }, tx);
      if (!actual.pago) await convertirPagoEnReserva(ctx, pago.id, periodo, tx);
      if (adjunto) {
        const { documento } = await guardarArchivo(adjunto, { tipo: "voucher", usuarioId: ctx.usuarioId, entidadTipo: "pago", entidadId: pago.id }, tx);
        await tx.update(pagos).set({ documentoId: documento.id }).where(eq(pagos.id, pago.id));
      }
      return;
    });
  }, { revalidar: [`/alumnos/${alumnoId}`, "/pagos", "/mensualidades", "/alertas", "/"] });
  if (r.ok) redirect(`/alumnos/${alumnoId}?reserva=1`);
  return r;
}

export async function accionReservaDesdePago(pagoId: number, _: unknown, fd: FormData) {
  return ejecutarAccion((ctx) => db.transaction(async (tx) => {
    await bloquearCobranza(tx);
    const [pago] = await tx.select().from(pagos).where(eq(pagos.id, pagoId));
    const alumnoId = Number(fd.get("alumnoId"));
    if (!pago || pago.anuladoEn || pago.reservaPeriodo || pago.montoAplicado || pago.estadoVerificacion !== "verificado") {
      throw new ErrorNegocio("Este pago ya no cumple los requisitos para registrarse como reserva.");
    }
    if (!pago.alumnoId) {
      if (!Number.isInteger(alumnoId) || alumnoId < 1 || alumnoId > 2147483647) throw new ErrorNegocio("Selecciona el alumno de la reserva.");
      await tx.update(pagos).set({ alumnoId }).where(eq(pagos.id, pagoId));
    }
    return convertirPagoEnReserva(ctx, pagoId, periodoDeReserva(hoy()), tx);
  }), { revalidar: ["/pagos", "/alumnos", "/alertas", "/informes", "/"], mensaje: "Pago asignado a la reserva de marzo." });
}

export async function accionAdjuntarComprobante(pagoId: number, _: unknown, fd: FormData) {
  return ejecutarAccion(async (ctx) => {
    const archivo = fd.get("comprobante");
    if (!(archivo instanceof File) || !archivo.size || !["imagen", "pdf"].includes(tipoFuenteDeArchivo(archivo.name, archivo.type) ?? "")) {
      throw new ErrorNegocio("Selecciona una foto o un PDF.");
    }
    return db.transaction(async (tx) => {
      const [pago] = await tx.select().from(pagos).where(eq(pagos.id, pagoId)).for("update");
      if (!pago || pago.anuladoEn || pago.documentoId) throw new ErrorNegocio("El pago no admite un nuevo comprobante.");
      const { documento } = await guardarArchivo(archivo, { tipo: "voucher", usuarioId: ctx.usuarioId, entidadTipo: "pago", entidadId: pagoId }, tx);
      await tx.update(pagos).set({ documentoId: documento.id }).where(eq(pagos.id, pagoId));
      await auditar(tx, ctx, { accion: "adjuntar_comprobante", entidad: "pago", entidadId: pagoId, despues: { documentoId: documento.id } });
    });
  }, { revalidar: [`/pagos/${pagoId}`, "/pagos/revisar"], alertas: false, mensaje: "Comprobante adjuntado." });
}

export async function accionVerificar(pagoId: number, _: unknown, fd: FormData) {
  const estado = String(fd.get("estado")) as "verificado" | "rechazado" | "por_verificar";
  return ejecutarAccion((ctx) => cambiarVerificacion(ctx, pagoId, estado, String(fd.get("motivo") ?? "") || null), {
    revalidar: [`/pagos/${pagoId}`, "/pagos", "/"],
    mensaje: estado === "verificado" ? "Dinero confirmado." : "Estado actualizado.",
  });
}

export async function accionQuitarAplicacion(pagoId: number, _: unknown, fd: FormData) {
  return ejecutarAccion((ctx) => quitarAplicacion(ctx, Number(fd.get("aplicacionId")), String(fd.get("motivo") ?? "")), {
    revalidar: [`/pagos/${pagoId}`, "/alumnos", "/"],
    mensaje: "Aplicación quitada.",
  });
}

export async function accionAnularPago(pagoId: number, _: unknown, fd: FormData) {
  return ejecutarAccion((ctx) => anularPago(ctx, pagoId, String(fd.get("motivo") ?? "")), {
    roles: ["admin"],
    revalidar: [`/pagos/${pagoId}`, "/pagos", "/alumnos", "/"],
    mensaje: "Pago anulado.",
  });
}
