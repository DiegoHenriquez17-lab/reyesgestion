import "../_entorno";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { leerArchivo } from "@/server/almacenamiento";
import { db } from "@/server/db";
import { documentos } from "@/server/db/schema";
import { entorno } from "@/server/entorno";

const ejecutar = promisify(execFile);
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");

async function respaldo() {
  const url = new URL(entorno.DATABASE_URL);
  const bin = process.env.PG_BIN ?? (process.platform === "win32" ? "C:\\Program Files\\PostgreSQL\\18\\bin" : "");
  const env = {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGSSLMODE:
      url.searchParams.get("sslmode") ||
      (url.hostname === "127.0.0.1" || url.hostname === "localhost" ? "prefer" : "require"),
  };
  const fin = path.resolve(
    process.env.RESPALDO_DIR ?? "respaldos",
    "integral-" + new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomUUID(),
  );
  const dir = fin + ".incompleto";
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const dump = path.join(dir, "base.dump");
  const archivos = await db.transaction(
    async (tx) => {
      const [fila] = await tx.execute<{ id: string }>(sql`select pg_export_snapshot() as id`);
      await ejecutar(
        path.join(bin, "pg_dump"),
        [
          "--no-password",
          "--format=custom",
          "--schema=public",
          "--schema=drizzle",
          "--no-owner",
          "--no-privileges",
          "--snapshot=" + fila.id,
          "--file=" + dump,
        ],
        { env, windowsHide: true },
      );
      return tx.select({ id: documentos.id, ruta: documentos.ruta, sha256: documentos.sha256 }).from(documentos);
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  const { stdout } = await ejecutar(path.join(bin, "pg_restore"), ["--list", dump], { windowsHide: true });
  if (!stdout.includes("TABLE DATA public alumnos ") || !stdout.includes("TABLE DATA public pagos "))
    throw Error("Faltan tablas.");
  const adjuntos = [];
  for (const a of archivos) {
    const datos = await leerArchivo(a.ruta);
    if (hash(datos) !== a.sha256) throw Error("Huella inválida en documento " + a.id);
    const copia = a.id + ".bin";
    await writeFile(path.join(dir, copia), datos, { flag: "wx", mode: 0o600 });
    adjuntos.push({ ...a, copia });
  }
  await writeFile(
    path.join(dir, "manifest.json"),
    JSON.stringify({ fecha: new Date(), sha256: hash(await readFile(dump)), adjuntos }, null, 2),
  );
  await rename(dir, fin);
  console.log("Copia verificada", fin, adjuntos.length, "adjuntos");
}
respaldo().then(
  () => process.exit(0),
  (e) => {
    console.error("Copia incompleta", e.code ?? "", e.stderr?.slice(0, 240) ?? e.name);
    process.exit(1);
  },
);
