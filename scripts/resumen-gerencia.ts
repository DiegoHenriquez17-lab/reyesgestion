import "./_entorno";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import { configuracion } from "@/server/db/schema";
import { leerConfig } from "@/server/configuracion";
import { datosGerencia } from "@/server/modulos/gerencia";
import { recomendaciones } from "@/server/modulos/asesor";
import { correoHabilitado, enviarCorreoDocumento } from "@/server/correo";
import { informeAPdf } from "@/server/informes/exportar";
import { formatearFecha, formatearPesos } from "@/lib/formato";
import { semanaDeAsistencia } from "@/lib/fechas";

async function ejecutar() {
  const [d, empresa] = await Promise.all([datosGerencia(), leerConfig("empresa.nombre")]);
  const asunto = "Resumen de gerencia al " + formatearFecha(d.corte);
  const mensaje = [
    asunto + " · " + empresa,
    "Caja del mes hasta hoy",
    "Cobros verificados " + formatearPesos(d.cobrado),
    "Salidas registradas " + formatearPesos(d.gasto),
    "Saldo del mes " + formatearPesos(d.saldo),
    "Reservas de marzo " + d.temporada + " confirmadas · " + formatearPesos(d.reservado),
    ...recomendaciones(d)
      .slice(0, 3)
      .map((t) => t.texto),
  ].join("\n");
  const pdf = informeAPdf({
    codigo: "gerencia",
    titulo: "Caja del mes por bus",
    empresa,
    generadoEn: formatearFecha(d.corte),
    columnas: [
      { clave: "numero", titulo: "Bus" },
      { clave: "n", titulo: "Alumnos hoy", tipo: "numero" },
      { clave: "ingreso", titulo: "Cobros", tipo: "pesos" },
      { clave: "costo", titulo: "Salidas", tipo: "pesos" },
      { clave: "saldo", titulo: "Saldo", tipo: "pesos" },
    ],
    secciones: [
      { filas: d.filas.map(({ numero, n, ingreso, costo, saldo }) => ({ numero, n, ingreso, costo, saldo })) },
    ],
    totalGeneral: { numero: "Total", n: d.alumnos, ingreso: d.cobrado, costo: d.gasto, saldo: d.saldo },
    notas: ["El saldo refleja solo los costos ingresados. La asignación de pagos antiguos usa el bus actual."],
  });
  if (!process.argv.includes("--enviar")) {
    console.log("Vista previa sin envío", pdf.length, "bytes", mensaje);
    return;
  }
  const destino = z.email().parse(process.env.EMAIL_RESUMEN);
  if (!correoHabilitado()) throw Error("Configura Brevo.");
  const clave = "correo.gerencia." + semanaDeAsistencia(d.corte).inicio;
  const solicitud = randomUUID();
  const [turno] = await db
    .insert(configuracion)
    .values({ clave, valor: { solicitud, estado: "en proceso" } })
    .onConflictDoNothing()
    .returning();
  if (!turno) {
    const [anterior] = await db.select().from(configuracion).where(eq(configuracion.clave, clave));
    if ((anterior.valor as { estado: string }).estado !== "aceptado")
      throw Error("Confirma en Brevo el intento de esta semana.");
    console.log("Resumen de esta semana ya aceptado.");
    return;
  }
  const id = await enviarCorreoDocumento({
    empresa,
    destino,
    asunto,
    mensaje,
    solicitud,
    pdf,
    nombreArchivo: "gerencia-" + d.corte + ".pdf",
  });
  await db
    .update(configuracion)
    .set({ valor: { solicitud, estado: "aceptado", id } })
    .where(eq(configuracion.clave, clave));
  console.log("Resumen aceptado por Brevo.");
}
ejecutar().then(
  () => process.exit(0),
  (e) => {
    console.error("No se completó el resumen.", e.name);
    process.exit(1);
  },
);
