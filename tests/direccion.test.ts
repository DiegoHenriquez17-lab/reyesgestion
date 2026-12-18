import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { writeFile, unlink, mkdir } from "node:fs/promises";
import path from "node:path";
import { unzipSync, strFromU8 } from "fflate";

function soloDemo() {
  const url = new URL(process.env.DATABASE_URL || "postgres://sin-base");
  assert.equal(url.hostname, "127.0.0.1");
  assert.match(url.pathname, /^\/reyes_gerencia_\d+$/);
}

test("el panel y la descarga por bus conservan el saldo y el desglose por medio", async () => {
  soloDemo();
  const { datosGerencia } = await import("@/server/modulos/gerencia");
  const { resumenEjecutivo } = await import("@/server/modulos/direccion");
  const todos = await datosGerencia();
  for (const d of [todos, await datosGerencia(undefined, todos.buses[0].id)]) {
    const inf = resumenEjecutivo(d, { empresa: "Demo", generadoEn: d.corte });
    assert.equal(d.medios.reduce((s, m) => s + m.monto, 0), d.cobrado);
    assert.equal(inf.totalGeneral?.saldo, d.cobrado - d.gasto);
    assert.equal(inf.totalGeneral?.reservado, d.filas.reduce((s, b) => s + b.reservado, 0));
    if (d.bus) assert.equal(inf.secciones[0].filas.length, 1);
  }
});

test("el ZIP separa buses, limpia nombres e identifica archivos no disponibles", async () => {
  soloDemo();
  const { entorno } = await import("@/server/entorno");
  assert.equal(entorno.STORAGE_DRIVER, "local");
  const { zipFlota } = await import("@/server/informes/zip-flota");
  const ruta = randomUUID() + ".txt";
  const archivo = path.resolve(entorno.STORAGE_DIR, ruta);
  await mkdir(path.dirname(archivo), { recursive: true });
  const contenido = "Prueba local";
  const hash = createHash("sha256").update(contenido).digest("hex");
  const doc = { id: 1, tipo: "Permiso", numero: "17", vence: "2027-01-01", nombre: "../ejemplo.txt", ruta, hash };
  await writeFile(archivo, contenido, { flag: "wx" });
  try {
    const zip = zipFlota([doc, { ...doc, numero: "27" }, { ...doc, id: 2, hash: "incorrecto" }], new AbortController().signal);
    const files = unzipSync(new Uint8Array(await new Response(zip).arrayBuffer()));
    assert.equal(Object.keys(files).length, 3);
    assert.ok(Object.keys(files).every(k => !k.includes("..")));
    for (const bus of [17, 27]) {
      const k = Object.keys(files).find(k => k.startsWith("Bus " + bus + "/"));
      assert.ok(k);
      assert.equal(strFromU8(files[k]), contenido);
    }
    assert.match(strFromU8(files["Indice.txt"]), /NO DISPONIBLE/);
  } finally {
    await unlink(archivo);
  }
});
