import { Paginador } from "@/components/ui/paginador";
import { cortarPagina } from "@/lib/paginacion";
import { and, asc, eq, isNull } from "drizzle-orm";
import { notFound } from "next/navigation";
import { AccionConMotivo } from "@/components/ui/acciones";
import { BotonEnlace, DatoFicha, EncabezadoPagina, Insignia, Tarjeta } from "@/components/ui/basicos";
import { AreaTexto, BotonEnviar, Campo, Formulario, Selector } from "@/components/ui/formularios";
import { formatearFecha } from "@/lib/formato";
import { TIPOS_CONTROL_BUS } from "@/lib/flota";
import { requerirUsuario } from "@/server/auth/sesion";
import { db } from "@/server/db";
import { buses, documentos, documentosControl } from "@/server/db/schema";
import { hoy } from "@/server/fechas";
import { leerConfig } from "@/server/configuracion";
import { leerDiasSinClases } from "@/lib/calendario";
import { busesConAlumnosActivos } from "@/server/modulos/catalogos";
import { accionArchivarDocumento } from "../../flota/acciones";
import { accionAgregarDocumentoBus, accionGuardarBus } from "../acciones";
import { DescargaAsistencia } from "../descarga-asistencia";
import { FormularioBus } from "../formulario";
import { CuposBus } from "../cupos";
import { periodoDeReserva } from "@/lib/reservas";
import { cuposReservados, listarReservasYObservaciones } from "@/server/informes/escolares";

export const metadata = { title: "Ficha del bus" };

export default async function FichaBus({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ pagina?: string }> }) {
  await requerirUsuario(["admin", "operador"]);
  const { id } = await params;
  if (!/^\d{1,10}$/.test(id) || Number(id) > 2147483647) notFound();
  const busId = Number(id);
  const anio = Number(periodoDeReserva(hoy()).slice(0, 4));
  const [[ficha], lista, calendario, reservas] = await Promise.all([
    busesConAlumnosActivos().where(and(eq(buses.id, busId), isNull(buses.eliminadoEn))),
    db.select({ documento: documentosControl, archivo: documentos.nombreOriginal }).from(documentosControl)
      .leftJoin(documentos, and(eq(documentos.id, documentosControl.documentoId), isNull(documentos.eliminadoEn)))
      .where(eq(documentosControl.busId, busId))
      .orderBy(asc(documentosControl.eliminadoEn), asc(documentosControl.fechaVencimiento), asc(documentosControl.id)),
    leerConfig("calendario.dias_sin_clases"),
    listarReservasYObservaciones(anio, db, busId),
  ]);
  if (!ficha) notFound();
  const { bus, totalAlumnos } = ficha;
  const fecha = hoy();
  const sp = await searchParams;
  const { filas, rango } = cortarPagina(lista, sp.pagina);

  return (
    <div className="space-y-6">
      <EncabezadoPagina titulo={`Bus ${bus.numero}`} descripcion={bus.descripcion ?? undefined}
        volver={{ href: "/buses", texto: "Buses" }}
        acciones={<BotonEnlace href={`/alumnos?bus=${busId}&estado=activo`} variante="secundario">Ver {totalAlumnos} {totalAlumnos === 1 ? "alumno activo" : "alumnos activos"}</BotonEnlace>} />

      <Tarjeta titulo="Datos del bus">
        <dl className="grid gap-4 sm:grid-cols-3">
          <DatoFicha etiqueta="Patente">{bus.patente}</DatoFicha>
          <DatoFicha etiqueta="Capacidad">{bus.capacidad && `${bus.capacidad} asientos`}</DatoFicha>
          <DatoFicha etiqueta="Estado"><Insignia color={bus.activo ? "verde" : "gris"}>{bus.activo ? "Activo" : "Inactivo"}</Insignia></DatoFicha>
        </dl>
        <CuposBus anio={anio} bus={bus} datos={cuposReservados(reservas).get(busId)} />
        <details className="mt-4 border-t border-slate-100 pt-3">
          <summary className="cursor-pointer font-semibold text-marca-700">Editar datos del bus</summary>
          <div className="mt-3"><FormularioBus accion={accionGuardarBus.bind(null, busId)} bus={bus} /></div>
        </details>
      </Tarjeta>
      <section id="asistencia" className="scroll-mt-20">
        <Tarjeta titulo="Lista de asistencia">
          <DescargaAsistencia busId={busId} hoy={fecha} diasSinClases={leerDiasSinClases(calendario)} />
        </Tarjeta>
      </section>

      <section id="documentos" className="grid scroll-mt-20 items-start gap-5 lg:grid-cols-5">
        <Tarjeta titulo="Documentos del bus" className="lg:col-span-3">
          {lista.length === 0 && <p className="text-sm text-slate-600">Este bus todavía no tiene documentos registrados.</p>}
          <Paginador rango={rango} etiqueta="Páginas de documentos del bus" ruta={`/buses/${busId}`} filtros={sp} ancla="documentos" />
          <ul className="divide-y divide-slate-100">
            {filas.map(({ documento, archivo }) => (
              <li key={documento.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-sm">{documento.tipo}</strong>
                  {documento.eliminadoEn ? <Insignia color="gris">Archivado</Insignia> : (
                    <Insignia color={documento.fechaVencimiento < fecha ? "rojo" : "verde"}>
                      {documento.fechaVencimiento < fecha ? "Venció" : "Vence"} {formatearFecha(documento.fechaVencimiento)}
                    </Insignia>
                  )}
                </div>
                {documento.observaciones && <p className="text-sm text-slate-600">{documento.observaciones}</p>}
                <div className="flex flex-wrap items-center gap-4">
                  {archivo && <a href={`/api/documentos/${documento.documentoId}`} target="_blank" rel="noreferrer" className="enlace break-all text-sm">
                    Abrir {archivo}
                  </a>}
                  {!documento.eliminadoEn && (
                    <AccionConMotivo accion={accionArchivarDocumento.bind(null, documento.id)} texto="Archivar"
                      titulo="Archivar documento" variante="secundario" ocultos={{}} />
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Tarjeta>
        <Tarjeta titulo="Adjuntar documento" className="lg:col-span-2">
          <Formulario accion={accionAgregarDocumentoBus.bind(null, busId)} reiniciar>
            <Selector etiqueta="Tipo de documento" nombre="tipo" defaultValue="Permiso de circulación"
              opciones={TIPOS_CONTROL_BUS.map((tipo) => ({ valor: tipo, texto: tipo }))} required />
            <div className="grid gap-2 sm:grid-cols-2">
              <Campo etiqueta="Fecha de emisión" nombre="fechaEmision" type="date" />
              <Campo etiqueta="Vencimiento" nombre="fechaVencimiento" type="date" required />
            </div>
            <Campo etiqueta="Archivo del documento" nombre="archivo" type="file" accept="image/*,application/pdf,.docx" required />
            <AreaTexto etiqueta="Observaciones" nombre="observaciones" />
            <BotonEnviar>Guardar documento</BotonEnviar>
          </Formulario>
        </Tarjeta>
      </section>
    </div>
  );
}
