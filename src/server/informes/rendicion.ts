import "server-only";
import { and, asc, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { alumnoResponsables, buses, comprobantesPago, pagos, personas } from "@/server/db/schema";
import { MEDIO_PAGO_ETIQUETA, ESTADO_CONCILIACION_ETIQUETA, ESTADO_VERIFICACION_ETIQUETA } from "@/lib/constantes";
import { formatearPeriodo, nombreCompleto } from "@/lib/formato";
import { finDeMes } from "@/lib/fechas";
import type { CodigoInforme, FilaInforme, Informe, SeccionInforme } from "@/lib/informe";
import { coincide, porMedio, resumenMedios, tituloFiltro, total, type FiltrosRendicion } from "@/lib/rendicion";
import { datosEncabezadoInforme } from "./escolares";
import { entradasCaja } from "@/server/modulos/caja";
import { hoy } from "@/server/fechas";

export async function informePagos(codigo: CodigoInforme, periodo: string, f: FiltrosRendicion): Promise<Informe> {
  const porApoderado = codigo === "pagos_apoderado";
  const verificar = codigo === "por_verificar";
  const conciliar = codigo === "por_conciliar";
  const mensual = !verificar && !conciliar;
  const [enc, registros, flota, titulares, entradas] = await Promise.all([
    datosEncabezadoInforme(),
    db.query.pagos.findMany({
      where: and(
        codigo === "vouchers" ? isNotNull(pagos.documentoId) : undefined,
        mensual ? undefined : isNull(pagos.anuladoEn),
        verificar
          ? eq(pagos.estadoVerificacion, "por_verificar")
          : conciliar
            ? and(
                eq(pagos.estadoVerificacion, "verificado"),
                ne(pagos.estadoConciliacion, "conciliado"),
                sql`${pagos.fechaPago} <= ${hoy()}`,
              )
            : sql`${pagos.fechaPago} between ${periodo} and ${finDeMes(periodo)}`,
      ),
      with: { alumno: { with: { persona: true } }, pagador: true },
      orderBy: [asc(pagos.fechaPago), asc(pagos.id)],
    }),
    db.select({ id: buses.id, numero: buses.numero }).from(buses),
    porApoderado
      ? db
          .select({ alumnoId: alumnoResponsables.alumnoId, persona: personas })
          .from(alumnoResponsables)
          .innerJoin(personas, eq(personas.id, alumnoResponsables.personaId))
          .where(eq(alumnoResponsables.esTitular, true))
      : [],
    verificar ? [] : entradasCaja(mensual ? periodo : "1900-01-01", mensual ? finDeMes(periodo) : hoy()),
  ]);
  const caja = new Set(entradas.map((e) => e.id));
  const busPorId = new Map(flota.map((b) => [b.id, b.numero]));
  const apoderados = new Map(titulares.map((t) => [t.alumnoId, t.persona]));
  const recibidos: FilaInforme[] = [],
    pendientes: FilaInforme[] = [],
    rechazados: FilaInforme[] = [];
  const grupos = new Map<string, SeccionInforme>();
  for (const p of registros) {
    const bus = busPorId.get(p.busRegistroId ?? p.alumno?.busId ?? 0) ?? null;
    const medio = MEDIO_PAGO_ETIQUETA[p.medio];
    const estado =
      p.anuladoEn || p.estadoVerificacion === "rechazado" ? "excluido" : caja.has(p.id) ? "confirmado" : "pendiente";
    if (!coincide(f, bus, medio, estado)) continue;
    const fila: FilaInforme = {
      id: p.id,
      fecha: p.fechaPago,
      bus,
      medio,
      origen: p.nombreOrigen ?? (p.pagador ? nombreCompleto(p.pagador) : null),
      alumno: p.alumno ? nombreCompleto(p.alumno.persona) : null,
      operacion: p.numeroOperacion,
      verificacion: p.anuladoEn
        ? "Anulado"
        : estado === "pendiente" && p.estadoVerificacion === "verificado"
          ? "Por revisar"
          : ESTADO_VERIFICACION_ETIQUETA[p.estadoVerificacion],
      conciliacion: ESTADO_CONCILIACION_ETIQUETA[p.estadoConciliacion],
      monto: p.monto,
      sinAsignar: p.monto - p.montoAplicado,
    };
    if (estado === "pendiente") pendientes.push(fila);
    else if (estado === "excluido") rechazados.push(fila);
    else {
      recibidos.push(fila);
      if (codigo === "pagos_alumno" || porApoderado) {
        const persona = porApoderado ? (p.pagador ?? apoderados.get(p.alumnoId ?? 0)) : p.alumno?.persona;
        const clave = persona ? String(persona.id) : "sin-" + (porApoderado ? (p.nombreOrigen ?? "") : "");
        const titulo = persona
          ? nombreCompleto(persona)
          : porApoderado
            ? (p.nombreOrigen ?? "Sin responsable identificado")
            : "Sin alumno asignado";
        const grupo = grupos.get(clave) ?? { titulo, filas: [] };
        grupo.filas.push(fila);
        grupos.set(clave, grupo);
      }
    }
  }
  const secciones: SeccionInforme[] = grupos.size
    ? [...grupos.values()]
        .sort((a, b) => a.titulo!.localeCompare(b.titulo!, "es"))
        .map((g) => ({
          ...g,
          subtotal: { origen: "Subtotal", monto: total(g.filas), sinAsignar: sinAsignar(g.filas) },
        }))
    : porMedio(recibidos, "origen");
  if (pendientes.length)
    secciones.push({
      titulo: "Pendientes de verificación o revisión · Fuera de caja",
      filas: pendientes,
      subtotal: { origen: "Pendiente", monto: total(pendientes) },
    });
  if (rechazados.length) secciones.push({ titulo: "Anulados o rechazados · Fuera de caja", filas: rechazados });
  const titulo = verificar
    ? "Pagos por verificar"
    : conciliar
      ? "Pagos por conciliar"
      : (codigo === "vouchers"
          ? "Pagos con voucher"
          : porApoderado
            ? "Pagos por apoderado"
            : codigo === "pagos_alumno"
              ? "Pagos por alumno"
              : "Pagos recibidos") +
        " · " +
        formatearPeriodo(periodo);
  return {
    ...enc,
    codigo,
    titulo,
    subtitulo: tituloFiltro(f) + " · Bus al registrar el pago o bus actual si falta ese dato.",
    indicadores: [
      { etiqueta: "Pagos confirmados", valor: recibidos.length },
      { etiqueta: "Recaudado", valor: total(recibidos), tipo: "pesos", destacado: true },
      ...resumenMedios(recibidos),
      { etiqueta: "Sin asignar confirmado", valor: sinAsignar(recibidos), tipo: "pesos" },
      { etiqueta: "Por revisar (" + pendientes.length + ")", valor: total(pendientes), tipo: "pesos" },
    ],
    columnas: [
      { clave: "id", titulo: "N° pago", tipo: "numero", ancho: 10 },
      { clave: "fecha", titulo: "Fecha", tipo: "fecha", ancho: 13 },
      { clave: "bus", titulo: "Bus", ancho: 8 },
      { clave: "origen", titulo: "Origen / pagador", ancho: 28 },
      { clave: "alumno", titulo: "Alumno", ancho: 28 },
      { clave: "medio", titulo: "Medio", ancho: 17 },
      { clave: "operacion", titulo: "N° operación", ancho: 14 },
      { clave: "verificacion", titulo: "Verificación", ancho: 16 },
      { clave: "conciliacion", titulo: "Conciliación", ancho: 16 },
      { clave: "monto", titulo: "Monto", tipo: "pesos", ancho: 14 },
      { clave: "sinAsignar", titulo: "Sin asignar", tipo: "pesos", ancho: 14 },
    ],
    secciones,
    totalGeneral: { origen: "TOTAL COBRADO", monto: total(recibidos), sinAsignar: sinAsignar(recibidos) },
  };
}
function sinAsignar(filas: FilaInforme[]) {
  return filas.reduce((s, f) => s + Number(f.sinAsignar), 0);
}

export async function informeComprobantes(periodo: string, f: FiltrosRendicion): Promise<Informe> {
  const [enc, docs, entradas] = await Promise.all([
    datosEncabezadoInforme(),
    db
      .select({ doc: comprobantesPago, pago: pagos })
      .from(comprobantesPago)
      .innerJoin(pagos, eq(pagos.id, comprobantesPago.pagoId))
      .where(sql`${comprobantesPago.fechaEmision} between ${periodo} and ${finDeMes(periodo)}`)
      .orderBy(asc(comprobantesPago.numero)),
    entradasCaja("1900-01-01", hoy(), { emisionDesde: periodo, emisionHasta: finDeMes(periodo) }),
  ]);
  const caja = new Set(entradas.map((e) => e.id));
  const vigentes: FilaInforme[] = [],
    otros: FilaInforme[] = [];
  for (const { doc, pago } of docs) {
    const d = doc.datos;
    const bus = d.bus?.replace(/^Bus /, "").split(" · ")[0] ?? null;
    const cambia =
      pago.monto !== doc.monto || d.medio !== MEDIO_PAGO_ETIQUETA[pago.medio] || d.fechaPago !== pago.fechaPago;
    const estado =
      pago.anuladoEn || pago.estadoVerificacion === "rechazado"
        ? "excluido"
        : cambia || !caja.has(pago.id)
          ? "pendiente"
          : "confirmado";
    if (!coincide(f, bus, d.medio, estado)) continue;
    (estado === "confirmado" ? vigentes : otros).push({
      numero: doc.numero,
      emision: doc.fechaEmision,
      fecha: d.fechaPago,
      bus,
      alumno: d.alumno.nombre,
      concepto: d.concepto,
      medio: d.medio,
      monto: doc.monto,
      estado:
        estado === "excluido"
          ? "Anulado o rechazado"
          : cambia
            ? "Pago modificado"
            : estado === "pendiente"
              ? "Revisar pago"
              : "Vigente",
    });
  }
  const secciones = porMedio(vigentes, "alumno");
  if (otros.length) secciones.push({ titulo: "Documentos excluidos del total", filas: otros });
  return {
    ...enc,
    codigo: "comprobantes",
    titulo: "Comprobantes emitidos · " + formatearPeriodo(periodo),
    subtitulo: tituloFiltro(f) + " · Por fecha de emisión. Los datos corresponden al documento original.",
    indicadores: [
      { etiqueta: "Vigentes", valor: vigentes.length },
      { etiqueta: "Monto documentado", valor: total(vigentes), tipo: "pesos", destacado: true },
      ...resumenMedios(vigentes),
      { etiqueta: "Excluidos", valor: otros.length },
    ],
    columnas: [
      { clave: "numero", titulo: "Folio" },
      { clave: "emision", titulo: "Emisión", tipo: "fecha" },
      { clave: "fecha", titulo: "Pago", tipo: "fecha" },
      { clave: "bus", titulo: "Bus" },
      { clave: "alumno", titulo: "Alumno", ancho: 32 },
      { clave: "concepto", titulo: "Concepto", ancho: 25 },
      { clave: "medio", titulo: "Medio", ancho: 18 },
      { clave: "estado", titulo: "Estado", ancho: 22 },
      { clave: "monto", titulo: "Monto", tipo: "pesos", ancho: 14 },
    ],
    secciones,
    totalGeneral: { alumno: "TOTAL VIGENTE", monto: total(vigentes) },
  };
}
