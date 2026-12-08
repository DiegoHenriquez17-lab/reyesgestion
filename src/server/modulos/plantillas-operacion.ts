import "server-only";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";
import { CAMPOS_COMUNES_PLANTILLA, PLANTILLAS_OPERACION, type TipoPlantillaOperacion } from "@/lib/operaciones";
import { db } from "@/server/db";
import { contratos, cotizaciones, documentos, viajes } from "@/server/db/schema";
import { guardarArchivo, leerArchivo, tipoFuenteDeArchivo } from "@/server/almacenamiento";
import { auditar, type Contexto } from "@/server/auditoria";
import { ErrorNegocio } from "@/server/errores";
import { entorno } from "@/server/entorno";

const tipos = Object.keys(PLANTILLAS_OPERACION) as TipoPlantillaOperacion[];
const entidadPlantilla = (tipo: TipoPlantillaOperacion) => `plantilla_operacion_${tipo}`;

function renderizar(buffer: Buffer, tipo: TipoPlantillaOperacion, datos: Record<string, string>) {
  const permitidos = new Set<string>([...CAMPOS_COMUNES_PLANTILLA, ...PLANTILLAS_OPERACION[tipo].campos]);
  let campos = 0;
  const zip = new PizZip(buffer);
  if (!zip.file("word/document.xml") || Object.keys(zip.files).some((n) => /(?:vbaProject|word\/embeddings)/i.test(n))) {
    throw new ErrorNegocio("Sube un Word .docx sin macros ni objetos incrustados.");
  }
  const doc = new Docxtemplater(zip, {
    linebreaks: true,
    errorLogging: false,
    parser: (nombre) => {
      const campo = nombre.trim();
      if (!permitidos.has(campo)) throw new ErrorNegocio(`Campo de plantilla desconocido: ${campo}.`);
      campos++;
      return { get: () => datos[campo] ?? "" };
    },
  });
  doc.render(datos);
  if (!campos) throw new ErrorNegocio("Agrega al menos un campo entre llaves al Word, como {empresa}.");
  return doc.toBuffer();
}

export async function listarPlantillasOperacion() {
  const lista = await db.select({ id: documentos.id, origen: documentos.entidadTipo, nombre: documentos.nombreOriginal })
    .from(documentos).where(and(inArray(documentos.entidadTipo, tipos.map(entidadPlantilla)), isNull(documentos.eliminadoEn)))
    .orderBy(desc(documentos.id));
  return tipos.map((tipo) => ({ tipo, archivo: lista.find((d) => d.origen === entidadPlantilla(tipo)) }));
}

export async function guardarPlantillaOperacion(ctx: Contexto, valor: string, archivo: File) {
  const tipo = tipos.find((t) => t === valor);
  if (!tipo) throw new ErrorNegocio("Selecciona el tipo de plantilla.");
  if (!/\.docx$/i.test(archivo.name) || !archivo.size || archivo.size > Math.min(entorno.UPLOAD_MAX_MB, 4) * 1024 * 1024) {
    throw new ErrorNegocio("Selecciona un archivo .docx de hasta 4 MB.");
  }
  try {
    renderizar(Buffer.from(await archivo.arrayBuffer()), tipo, {});
  } catch (e) {
    if (e instanceof ErrorNegocio) throw e;
    throw new ErrorNegocio("No se pudo leer el Word o contiene campos inválidos. Revisa las llaves y los nombres de campo.");
  }
  return db.transaction(async (tx) => {
    const { documento } = await guardarArchivo(archivo, { tipo: "otro", usuarioId: ctx.usuarioId, entidadTipo: entidadPlantilla(tipo) }, tx);
    await auditar(tx, ctx, { accion: "guardar_plantilla", entidad: "documento", entidadId: documento.id, resumen: PLANTILLAS_OPERACION[tipo].nombre });
    return documento.id;
  });
}

export async function documentoWordOperacion(tipo: TipoPlantillaOperacion, datos: Record<string, string>) {
  const [plantilla] = await db.select({ ruta: documentos.ruta }).from(documentos)
    .where(and(eq(documentos.entidadTipo, entidadPlantilla(tipo)), isNull(documentos.eliminadoEn))).orderBy(desc(documentos.id)).limit(1);
  return plantilla ? renderizar(await leerArchivo(plantilla.ruta), tipo, datos) : null;
}

export function listarAdjuntosOperacion() {
  return db.select({ id: documentos.id, entidadTipo: documentos.entidadTipo, entidadId: documentos.entidadId, nombre: documentos.nombreOriginal })
    .from(documentos).where(and(inArray(documentos.entidadTipo, ["adjunto_cotizacion", "adjunto_contrato", "adjunto_viaje"]), isNull(documentos.eliminadoEn)))
    .orderBy(desc(documentos.id));
}

export async function guardarAdjuntoOperacion(ctx: Contexto, tipo: "cotizacion" | "contrato" | "viaje", id: number, archivo: File) {
  const tablas = { cotizacion: cotizaciones, contrato: contratos, viaje: viajes };
  const tabla = tablas[tipo];
  if (!tabla || !Number.isInteger(id) || id < 1 || id > 2147483647) throw new ErrorNegocio("La operación no es válida.");
  if (!archivo.size || !tipoFuenteDeArchivo(archivo.name, archivo.type)) throw new ErrorNegocio("Adjunta Word, PDF, Excel, CSV o una foto.");
  return db.transaction(async (tx) => {
    const [registro] = await tx.select({ id: tabla.id }).from(tabla).where(eq(tabla.id, id));
    if (!registro) throw new ErrorNegocio("La operación no existe.");
    const { documento } = await guardarArchivo(archivo, { tipo: "otro", usuarioId: ctx.usuarioId, entidadTipo: `adjunto_${tipo}`, entidadId: id }, tx);
    await auditar(tx, ctx, { accion: "adjuntar_documento", entidad: tipo, entidadId: id, despues: { documentoId: documento.id } });
    return documento.id;
  });
}
