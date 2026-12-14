import "server-only";
import { readFile } from "node:fs/promises";

export async function logoEmpresa(tipo: "nomina" | "cotizacion") {
  const archivo = tipo === "nomina" ? "logo-nomina.jpg" : "logo.png";
  const id = process.env.CLIENTE_ID;
  if (id && /^[a-z0-9-]{2,40}$/.test(id)) {
    try {
      return await readFile("public/" + id + "-" + archivo);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      throw e;
    }
  }
  if (!process.env.APP_EMPRESA && !id) return readFile("public/reyes-" + archivo);
}
