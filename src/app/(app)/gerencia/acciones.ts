"use server";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import { buses, gastosBus } from "@/server/db/schema";
import { ejecutarAccion } from "@/server/acciones";
import { auditar, bloquearCobranza, exigirMotivoSiCerrado } from "@/server/auditoria";
import { ErrorNegocio } from "@/server/errores";
import { hoy } from "@/server/fechas";
import { inicioDeMes } from "@/lib/fechas";
import { formatearPesos } from "@/lib/formato";
import { datosGerencia } from "@/server/modulos/gerencia";
import { priorizar } from "@/server/modulos/asesor";
import { categorias } from "./categorias";

export async function consultarPrioridades(mes: string, bus: number) {
  return ejecutarAccion(
    async () => priorizar(await datosGerencia(z.string().max(7).parse(mes), z.number().int().parse(bus))),
    { roles: ["admin"], alertas: false, revalidar: [] },
  );
}

const esquema = z.object({
  busId: z.coerce.number().int().positive(),
  fecha: z.iso.date(),
  detalle: z.string().trim().min(2).max(200),
  categoria: z.enum(categorias),
  monto: z.coerce.number().int().positive().max(2147483647),
  solicitud: z.uuid(),
});

export async function guardarGasto(_: unknown, fd: FormData) {
  return ejecutarAccion(
    (ctx) =>
      db.transaction(async (tx) => {
        const d = esquema.parse(Object.fromEntries(fd));
        if (d.fecha < "2000-01-01") throw new ErrorNegocio("Revisa el año del gasto.");
        if (d.fecha > hoy()) throw new ErrorNegocio("La fecha del gasto debe ser hoy o anterior.");
        const motivo = String(fd.get("motivo") ?? "").trim();
        await bloquearCobranza(tx);
        const periodoCerrado = await exigirMotivoSiCerrado(tx, [inicioDeMes(d.fecha)], motivo);
        const [bus] = await tx
          .select()
          .from(buses)
          .where(and(eq(buses.id, d.busId), isNull(buses.eliminadoEn)));
        if (!bus) throw new ErrorNegocio("Elige un bus disponible.");
        const [nuevo] = await tx.insert(gastosBus).values(d).onConflictDoNothing().returning();
        if (!nuevo) throw new ErrorNegocio("Este formulario ya fue procesado. Actualiza antes de ingresar otro gasto.");
        await auditar(tx, ctx, {
          accion: "registrar_gasto",
          entidad: "gasto_bus",
          entidadId: nuevo.id,
          despues: nuevo,
          periodoCerrado,
          motivo,
          resumen: `Bus ${bus.numero} · ${d.categoria} · ${formatearPesos(d.monto)}`,
        });
      }),
    {
      roles: ["admin"],
      alertas: false,
      revalidar: ["/gerencia"],
      mensaje: "Gasto registrado en el mes de la fecha indicada.",
    },
  );
}

export async function anularGasto(_: unknown, fd: FormData) {
  return ejecutarAccion(
    (ctx) =>
      db.transaction(async (tx) => {
        const id = z.coerce.number().int().positive().parse(fd.get("id"));
        const motivo = String(fd.get("motivo") ?? "").trim();
        if (motivo.length < 5 || motivo.length > 300)
          throw new ErrorNegocio("Indica el motivo de anulación en 5 a 300 caracteres.");
        await bloquearCobranza(tx);
        const [antes] = await tx
          .select()
          .from(gastosBus)
          .where(and(eq(gastosBus.id, id), isNull(gastosBus.eliminadoEn)))
          .for("update");
        if (!antes) throw new ErrorNegocio("El gasto ya fue anulado o no existe.");
        const periodoCerrado = await exigirMotivoSiCerrado(tx, [inicioDeMes(antes.fecha)], motivo);
        const [despues] = await tx
          .update(gastosBus)
          .set({ eliminadoEn: new Date(), motivoAnulacion: motivo })
          .where(eq(gastosBus.id, id))
          .returning();
        await auditar(tx, ctx, {
          accion: "anular_gasto",
          entidad: "gasto_bus",
          entidadId: id,
          antes,
          despues,
          motivo,
          periodoCerrado,
          resumen: antes.detalle,
        });
      }),
    { roles: ["admin"], alertas: false, revalidar: ["/gerencia"], mensaje: "Gasto anulado." },
  );
}
