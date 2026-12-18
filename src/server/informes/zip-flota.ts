import "server-only";
import { createHash } from "node:crypto";
import { Zip, ZipPassThrough, strToU8 } from "fflate";
import { leerArchivo } from "@/server/almacenamiento";
type Adjunto = {
  id: number;
  numero: string;
  tipo: string;
  vence: string;
  nombre: string | null;
  ruta: string | null;
  hash: string | null;
};

const limpio = (s: string) =>
  s
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} ._-]/gu, "_")
    .replace(/\.{2,}/g, "_")
    .trim()
    .slice(-100);

// Un archivo por lectura. Las imágenes y los PDF ya vienen comprimidos.
export function zipFlota(docs: Adjunto[], signal: AbortSignal, vouchers = false) {
  let i = 0;
  let zip: Zip;
  const indice = [
    "Transporte Reyes · Documentos de la flota",
    vouchers
      ? "Pagos con adjunto sin anular. Revisa la verificación antes de rendir."
      : "Solo se incluyen controles sin archivar con adjunto.",
    "",
  ];
  function agregar(nombre: string, datos: Uint8Array) {
    const archivo = new ZipPassThrough(nombre);
    zip.add(archivo);
    archivo.push(datos, true);
  }
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      zip = new Zip((error, chunk, final) => {
        if (error) {
          controller.error(error);
          return;
        }
        controller.enqueue(new Uint8Array(chunk));
        if (final) controller.close();
      });
    },
    async pull(controller) {
      if (signal.aborted) {
        zip.terminate();
        controller.close();
        return;
      }
      while (i < docs.length) {
        const d = docs[i++];
        const nombre = `Bus ${limpio(d.numero)}/${d.id}-${limpio(d.tipo)}-${limpio(d.nombre || "archivo")}`;
        let datos: Buffer;
        try {
          datos = await leerArchivo(d.ruta!);
          if (d.hash && createHash("sha256").update(datos).digest("hex") !== d.hash)
            throw new Error("Archivo inconsistente");
        } catch {
          indice.push("NO DISPONIBLE · " + nombre);
          continue;
        }
        if (signal.aborted) return;
        agregar(nombre, datos);
        indice.push("Incluido · " + nombre + (vouchers ? " · Fecha de pago " : " · Vencimiento ") + d.vence);
        return;
      }
      agregar("Indice.txt", strToU8(indice.join("\r\n")));
      zip.end();
    },
    cancel() {
      zip.terminate();
    },
  });
}
