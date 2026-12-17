import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { coincide, porMedio, resumenMedios, total } from "@/lib/rendicion";

test("rendición por bus y medio, sin confundir compromisos con dinero recibido", () => {
  const filas = [
    { bus: "17", medio: "Efectivo", monto: 30000 },
    { bus: "17", medio: "Transferencia", monto: 25000 },
    { bus: "27", medio: "Efectivo", monto: 15000 },
  ];
  const bus = filas.filter((f) => coincide({ bus: "17" }, f.bus, f.medio, "confirmado"));
  assert.equal(total(bus), 55000);
  assert.equal(total(bus.filter((f) => coincide({ medio: "efectivo" }, f.bus, f.medio, "confirmado"))), 30000);
  assert.equal(coincide({ estado: "confirmado" }, "17", null, "pendiente"), false);
  assert.equal(coincide({ medio: "efectivo" }, "17", null, "pendiente"), false);
  assert.equal(coincide({ estado: "pendiente" }, "17", null, "sin_registro"), false);
  assert.equal(porMedio(bus, "alumno").length, 2);
  assert.equal(
    resumenMedios(bus).reduce((s, f) => s + Number(f.valor), 0),
    total(bus),
  );
});

test("la tarifa, la fecha y el abono de marzo se recalculan juntos sin modificar el histórico", async () => {
  const url = new URL(process.env.DATABASE_URL || "postgres://sin-base");
  assert.equal(url.hostname, "127.0.0.1");
  assert.match(url.pathname, /^\/reyes_gerencia_\d+$/);
  const {
    db,
    schema: { mensualidades },
  } = await import("@/server/db");
  const { actualizarAlumno, crearAlumno } = await import("@/server/modulos/alumnos");
  const { esquemaPersona } = await import("@/lib/validaciones");
  const { contextoSistema: ctx } = await import("@/server/auditoria");
  const { registrarPago, convertirPagoEnReserva } = await import("@/server/modulos/pagos");
  const { editarAbono } = await import("@/server/modulos/acuerdos-reserva");
  const { hoy } = await import("@/server/fechas");
  const { eq } = await import("drizzle-orm");
  const periodo = Number(hoy().slice(0, 4)) + 1 + "-03-01";
  const fin = new Error("fin de prueba");
  await assert.rejects(
    db.transaction(async (tx) => {
      const a = await crearAlumno(
        ctx,
        {
          persona: esquemaPersona.parse({ nombres: "Demostración " + randomUUID() }),
          alumno: { tarifaMensual: 100000 },
        },
        tx,
      );
      const [historico] = await tx
        .insert(mensualidades)
        .values({
          alumnoId: a.id,
          periodo: "2020-11-01",
          monto: 100000,
          abonoHistorico: 100000,
          montoPagado: 100000,
          estado: "pagada",
          fechaVencimiento: "2020-11-05",
        })
        .returning();
      const datos = { alumnoId: a.id, fechaPago: hoy(), medio: "efectivo", monto: 30000, verificado: true };
      const pago = await registrarPago(ctx, { datos }, tx);
      const abono = await convertirPagoEnReserva(ctx, pago.id, periodo, tx);
      const cuotas = () =>
        tx.select().from(mensualidades).where(eq(mensualidades.alumnoId, a.id)).orderBy(mensualidades.periodo);
      await actualizarAlumno(ctx, a.id, { tarifaMensual: 90000, diaVencimiento: 12 }, "Demo", tx);
      const [anterior, marzo] = await cuotas();
      assert.deepEqual(anterior, historico);
      assert.equal(marzo.monto - marzo.montoPagado, 60000);
      assert.equal(marzo.fechaVencimiento, periodo.slice(0, 8) + "12");
      await editarAbono(tx, ctx, abono, { ...datos, monto: 20000 }, "Demo");
      const [, editada] = await cuotas();
      assert.equal(editada.monto - editada.montoPagado, 70000);
      await assert.rejects(
        tx.transaction((t) => actualizarAlumno(ctx, a.id, { tarifaMensual: 10000 }, "Demo", t)),
        /menor que lo abonado/,
      );
      assert.deepEqual((await cuotas())[1], editada);
      await actualizarAlumno(ctx, a.id, { tarifaMensual: 20000 }, "Demo", tx);
      assert.equal((await cuotas())[1].estado, "pagada");
      throw fin;
    }),
    (e) => e === fin,
  );
});
