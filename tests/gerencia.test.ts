import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Requiere la base local de demostración. Los cambios contables se revierten al terminar.
test("pago futuro, bus de origen, verificación bancaria y doble cruce", async () => {
  const url = new URL(process.env.DATABASE_URL || "postgres://sin-base");
  assert.equal(url.hostname, "127.0.0.1");
  assert.match(url.pathname, /^\/reyes_gerencia_\d+$/);
  const {
    db,
    schema: { pagos, alumnos },
  } = await import("@/server/db");
  const { registrarPago, confirmarCruceBancario } = await import("@/server/modulos/pagos");
  const { contextoSistema } = await import("@/server/auditoria");
  const { hoy } = await import("@/server/fechas");
  const { sumarDias } = await import("@/lib/fechas");
  const { isNotNull, eq } = await import("drizzle-orm");
  const fin = new Error("fin de prueba");
  await assert.rejects(
    db.transaction(async (tx) => {
      await assert.rejects(
        registrarPago(contextoSistema, { datos: { fechaPago: sumarDias(hoy(), 1), monto: 12500 } }, tx),
        /fecha futura/,
      );
      const [a] = await tx.select().from(alumnos).where(isNotNull(alumnos.busId)).limit(1);
      const mov = { numeroOperacion: randomUUID(), fechaPago: hoy(), monto: 12500 };
      const [p] = await tx
        .insert(pagos)
        .values({ ...mov, estadoVerificacion: "por_verificar", alumnoId: a.id })
        .returning();
      assert.equal(p.busRegistroId, a.busId);
      await tx.update(alumnos).set({ busId: null }).where(eq(alumnos.id, a.id));
      const ok = await confirmarCruceBancario(contextoSistema, tx, p.id, mov, "Revisión con cartola");
      assert.equal(ok.busRegistroId, a.busId);
      assert.equal(ok.estadoVerificacion, "verificado");
      await assert.rejects(confirmarCruceBancario(contextoSistema, tx, p.id, mov, "Segundo intento"), /ya se utilizó/);
      throw fin;
    }),
    (e) => e === fin,
  );
});

test("la suma por bus cuadra con la caja y el asesor no expone datos de alumnos", async (t) => {
  assert.match(process.env.DATABASE_URL ?? "", /^postgres(?:ql)?:\/\/(?:[^/]*@)?127\.0\.0\.1:\d+\/reyes_gerencia_\d+$/);
  const { datosGerencia } = await import("@/server/modulos/gerencia");
  const { priorizar, recomendaciones } = await import("@/server/modulos/asesor");
  const { entorno } = await import("@/server/entorno");
  const d = await datosGerencia();
  assert.equal(
    d.saldo,
    d.filas.reduce((s, b) => s + b.saldo, 0),
  );
  assert.equal(d.cobrado, d.tendencia.at(-1)?.ingreso);
  assert.equal(d.gasto, d.tendencia.at(-1)?.costo);
  d.control.licencias = 2;
  d.control.conciliar = 1;
  entorno.GEMINI_API_KEY = "simulado";
  entorno.GROQ_API_KEY = "simulado";
  entorno.AI_PROVEEDOR_PRINCIPAL = "gemini";
  const orden = recomendaciones(d)
    .map((t) => t.clave)
    .reverse();
  const llamadas: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, op: RequestInit) => {
    llamadas.push(String(op.body));
    if (url.includes("googleapis")) return new Response("", { status: 429 });
    return Response.json({ choices: [{ message: { content: JSON.stringify({ orden }) } }] });
  });
  const r = await priorizar(d);
  assert.equal(r.fuente, "Groq");
  assert.equal(r.tareas[0].clave, "licencias");
  assert.equal(llamadas.length, 2);
  assert.doesNotMatch(llamadas.join(""), /apellidos|nombres|observaciones|alumnoId|rutOrigen/);
  entorno.GROQ_API_KEY = "";
  assert.equal((await priorizar(d)).fuente, "Reglas locales");
});
