import "server-only";
import type { Informe, TipoDato } from "@/lib/informe";
import { formatearFecha, formatearFechaHora, formatearPesos, nombreCompleto } from "@/lib/formato";
import { CAMPOS_COTIZACION, CONTROLES_BUS, ESTADO_OPERACION_ETIQUETA, type TipoPlantillaOperacion } from "@/lib/operaciones";
import { formatearRut } from "@/lib/rut";
import { db } from "@/server/db";
import { leerConfig } from "@/server/configuracion";
import { entorno } from "@/server/entorno";
import { listarContratos, listarCotizaciones, listarViajes } from "@/server/modulos/operaciones";
import { conductores, personas } from "@/server/db/schema";
import { eq } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { informeAPdf } from "./exportar";

export async function documentoOperacionAPdf(informe: Informe, tipo: TipoPlantillaOperacion) {
  return informeAPdf(informe, { vertical: true, cuadricula: tipo === "checklist",
    logo: tipo === "cotizacion" ? await readFile("public/reyes-logo.png") : undefined });
}

async function encabezado() {
  return { empresa: String(await leerConfig("empresa.nombre")), generadoEn: formatearFechaHora(new Date(), entorno.APP_TIMEZONE) };
}

export async function generarDocumentoOperacion(tipo: TipoPlantillaOperacion, id: number): Promise<{ informe: Informe; campos: Record<string, string> } | null> {
  const enc = await encabezado();
  const columnas = [{ clave: "campo", titulo: "Campo", ancho: 28 }, { clave: "valor", titulo: "Información", ancho: 65 }];
  const metadatos = { empresa: enc.empresa, numero: String(id) };
  const filas = (fuente: [string, string | null | undefined][]) => fuente.filter(([, valor]) => valor).map(([campo, valor]) => ({ campo, valor: valor! }));
  const datosCliente = (cliente: typeof personas.$inferSelect) => ({
    cliente: nombreCompleto(cliente), rut_cliente: cliente.rut ? formatearRut(cliente.rut) : "",
    direccion_cliente: [cliente.direccion, cliente.comuna].filter(Boolean).join(", "),
  });
  if (tipo === "cotizacion") {
    const [registro] = await listarCotizaciones(db, undefined, id);
    if (!registro) return null;
    const { cotizacion: c, cliente, servicio } = registro;
    const campos = { ...metadatos, ...datosCliente(cliente), ...(c.datosDocumento ?? {}), servicio, monto: formatearPesos(c.monto),
      fecha_solicitud: formatearFecha(c.fechaSolicitud), fecha_servicio: formatearFecha(c.fechaServicio), detalle: c.detalle };
    return { campos, informe: {
      ...enc, codigo: tipo, titulo: `Cotización de transporte N° ${c.id}`, subtitulo: `${campos.cliente} · ${servicio}`, columnas,
      indicadores: [{ etiqueta: "Fecha de cotización", valor: c.fechaSolicitud, tipo: "fecha" },
        { etiqueta: "Fecha del servicio", valor: c.fechaServicio, tipo: "fecha" },
        { etiqueta: "Valor total", valor: c.monto, tipo: "pesos", destacado: true }],
      secciones: [
        { titulo: "Datos del cliente", filas: filas([["RUT", campos.rut_cliente], ["Dirección", campos.direccion_cliente], ["Nombre", campos.cliente]]) },
        { titulo: "Detalle del servicio", filas: filas(CAMPOS_COTIZACION.map(([clave, etiqueta]) => [etiqueta, c.datosDocumento?.[clave]])) },
        { titulo: "Descripción y condiciones", filas: [{ campo: "Servicio", valor: c.detalle }] },
      ].filter((s) => s.filas.length),
    } };
  }
  if (tipo === "contrato") {
    const [registro] = await listarContratos(db, id);
    if (!registro) return null;
    const { contrato: c, cliente, servicio } = registro;
    const campos = { ...metadatos, ...datosCliente(cliente), titulo: c.titulo, servicio, monto: formatearPesos(c.monto),
      fecha_inicio: formatearFecha(c.fechaInicio), fecha_vencimiento: formatearFecha(c.fechaVencimiento), detalle: c.detalle };
    return { campos, informe: {
      ...enc, codigo: tipo, titulo: `Borrador de contrato N° ${c.id}`, subtitulo: c.titulo, columnas,
      secciones: [{ titulo: "Partes y vigencia", filas: filas([["Cliente", campos.cliente], ["RUT", campos.rut_cliente], ["Dirección", campos.direccion_cliente],
        ["Servicio", campos.servicio], ["Inicio", campos.fecha_inicio], ["Vencimiento", campos.fecha_vencimiento], ["Monto", campos.monto]]) },
      { titulo: "Condiciones", filas: [{ campo: "Detalle", valor: c.detalle }] }],
      notas: ["Firma empresa: ____________________", "Firma cliente: ____________________"],
    } };
  }
  const [registro] = await listarViajes(db, undefined, id);
  if (!registro) return null;
  const { viaje, cliente, servicio, bus, patente } = registro;
  const [persona] = viaje.conductorId ? await db.select({ nombres: personas.nombres, apellidos: personas.apellidos, licencia: conductores.claseLicencia })
    .from(conductores).innerJoin(personas, eq(conductores.personaId, personas.id)).where(eq(conductores.id, viaje.conductorId)) : [];
  const campos = { ...metadatos, ...datosCliente(cliente), servicio, monto: formatearPesos(viaje.monto),
    detalle: viaje.detalle, fecha: formatearFecha(viaje.fecha), bus: bus ? String(bus) : "", patente: patente ?? "", conductor: persona ? nombreCompleto(persona) : "" };
  const vehiculo = filas([["Fecha", campos.fecha], ["Bus", campos.bus], ["Patente", campos.patente], ["Conductor", campos.conductor], ["Licencia", persona?.licencia]]);
  if (tipo === "viaje") return { campos, informe: {
    ...enc, codigo: tipo, titulo: `Planilla de viaje N° ${id}`, subtitulo: servicio, columnas,
    secciones: [{ titulo: "Asignación", filas: [...vehiculo, ...filas([["Cliente", campos.cliente], ["Recorrido", viaje.detalle],
      ["Estado", ESTADO_OPERACION_ETIQUETA[viaje.estado]], ["Documentación", viaje.documentacionLista ? "Lista" : "Pendiente"]])] },
    { titulo: "Registro de jornada", filas: ["Hora de salida", "Hora de regreso", "Kilometraje inicial", "Kilometraje final", "Observaciones"].map((campo) => ({ campo, valor: null })) }],
  } };
  return { campos, informe: {
    ...enc, codigo: tipo, titulo: `Check-list de bus · Viaje N° ${id}`,
    subtitulo: [campos.fecha, campos.bus && `Bus ${campos.bus}`, campos.patente, campos.conductor].filter(Boolean).join(" · "),
    columnas: [{ clave: "control", titulo: "Control" }, { clave: "conforme", titulo: "Conforme" }, { clave: "pendiente", titulo: "Pendiente" }, { clave: "observacion", titulo: "Observaciones" }],
    secciones: CONTROLES_BUS.map(([titulo, controles]) => ({ titulo, filas: controles.map((control) => ({ control })) })),
    notas: ["Hora: __________    Encargado: ____________________    Próxima revisión: __________", "Firma: ____________________"],
  } };
}

const columnasBase = [{ clave: "cliente", titulo: "Cliente" }, { clave: "servicio", titulo: "Servicio" }, { clave: "monto", titulo: "Monto", tipo: "pesos" as TipoDato }];

export async function informeOperaciones(codigo: "cotizaciones" | "servicios_realizados" | "contratos", anio: number): Promise<Informe> {
  const enc = await encabezado();
  if (codigo === "cotizaciones") {
    const filas = (await listarCotizaciones()).filter(({ cotizacion }) => cotizacion.fechaSolicitud.startsWith(`${anio}-`))
      .map(({ cotizacion: c, cliente, servicio }) => ({ cliente: nombreCompleto(cliente), servicio, monto: c.monto, fecha: c.fechaServicio, estado: ESTADO_OPERACION_ETIQUETA[c.estado] }));
    return { ...enc, codigo, titulo: `Cotizaciones · ${anio}`, columnas: [...columnasBase, { clave: "fecha", titulo: "Fecha del servicio", tipo: "fecha" }, { clave: "estado", titulo: "Estado" }], secciones: [{ filas }] };
  }
  if (codigo === "servicios_realizados") {
    const filas = (await listarViajes(db, "realizado")).filter(({ viaje }) => viaje.fecha.startsWith(`${anio}-`))
      .map(({ viaje, cliente, servicio, bus }) => ({ cliente: nombreCompleto(cliente), servicio, monto: viaje.monto, bus: bus ? `Bus ${bus}` : null, fecha: viaje.fecha }));
    return { ...enc, codigo, titulo: `Servicios realizados · ${anio}`, columnas: [...columnasBase, { clave: "fecha", titulo: "Fecha", tipo: "fecha" }, { clave: "bus", titulo: "Bus" }],
      secciones: [{ filas }], totalGeneral: { cliente: "TOTAL GENERAL", monto: filas.reduce((total, f) => total + f.monto, 0) } };
  }
  const filas = (await listarContratos()).map(({ contrato: c, cliente, servicio }) => ({ cliente: nombreCompleto(cliente), servicio, monto: c.monto,
    titulo: c.titulo, vencimiento: c.fechaVencimiento, estado: c.activo ? "Activo" : "Inactivo" }));
  return { ...enc, codigo, titulo: "Contratos", columnas: [...columnasBase, { clave: "titulo", titulo: "Contrato" },
    { clave: "vencimiento", titulo: "Vencimiento", tipo: "fecha" }, { clave: "estado", titulo: "Estado" }], secciones: [{ filas }] };
}
