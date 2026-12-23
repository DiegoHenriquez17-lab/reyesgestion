import { Paginador } from "@/components/ui/paginador";
import { cortarPagina } from "@/lib/paginacion";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirUsuario } from "@/server/auth/sesion";
import { INICIO_CONTINUIDAD_2027, obtenerFichaAlumno } from "@/server/modulos/alumnos";
import { hoy } from "@/server/fechas";
import { AccionConMotivo, BotonAccion } from "@/components/ui/acciones";
import { BotonEnviar, Campo, Formulario } from "@/components/ui/formularios";
import { Aviso, BotonEnlace, DatoFicha, EncabezadoPagina, Indicador, Insignia, Pesos, Tarjeta } from "@/components/ui/basicos";
import { EstadoMensualidadInsignia, EstadoPagoInsignia } from "@/components/ui/estados";
import { ESTADO_ALUMNO_ETIQUETA, MEDIO_PAGO_ETIQUETA } from "@/lib/constantes";
import { formatearFecha, formatearFechaHora, formatearPeriodo, formatearPesos, nombreCompleto } from "@/lib/formato";
import { formatearRut } from "@/lib/rut";
import { datosReserva } from "@/server/modulos/acuerdos-reserva";
import { notaDelAbonoPendiente, observacionReservaPendiente, periodoDeReserva } from "@/lib/reservas";
import { accionCambiarEstadoMensualidad } from "../../mensualidades/acciones";
import { accionAdjuntarAlumno, accionAgregarResponsable, accionContinuidad2027, accionQuitarResponsable } from "../acciones";
import { FormularioResponsable } from "./formulario-responsable";

export default async function FichaAlumno({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ creado?: string; reserva?: string; cuotas?: string; pagos?: string; historial?: string; documentos?: string; responsables?: string }> }) {
  const usuario = await requerirUsuario();
  const { id } = await params;
  const sp = await searchParams;
  const ficha = await obtenerFichaAlumno(Number(id));
  if (!ficha) notFound();
  const { alumno, estadoVigente, resumen } = ficha;
  const p = alumno.persona;
  const ruta = `/alumnos/${alumno.id}`;
  const cuotas = cortarPagina(ficha.mensualidades, sp.cuotas);
  const pagos = cortarPagina(ficha.pagos, sp.pagos);
  const historial = cortarPagina(ficha.historial, sp.historial);
  const documentos = cortarPagina(ficha.documentos, sp.documentos);
  const responsables = cortarPagina([...alumno.responsables].sort((a, b) => Number(b.esTitular) - Number(a.esTitular)), sp.responsables);
  const hoyStr = hoy();
  const puedeEditar = usuario.rol !== "consulta";
  const periodoReserva = periodoDeReserva(hoyStr);
  const reserva = ficha.pagos.find((pago) => pago.reservaPeriodo === periodoReserva && !pago.anuladoEn);
  const { acuerdo } = await datosReserva(alumno.id, periodoReserva);
  const reservaPendiente = reserva && reserva.fechaPago>hoyStr ? "La fecha del pago es futura." : notaDelAbonoPendiente(reserva?.observaciones ?? null, Number(periodoReserva.slice(0,4))) ?? (!acuerdo?.cumplidoEn && observacionReservaPendiente(Number(periodoReserva.slice(0, 4)), alumno.observaciones, p.observaciones));
  const marzo = ficha.mensualidades.find((m) => m.periodo === periodoReserva);
  const saldoMarzo = marzo && ["pendiente", "parcial"].includes(marzo.estado) ? Math.max(0, marzo.monto - marzo.montoPagado) : 0;
  const aplicacionesPorMes = new Map<number, typeof ficha.aplicaciones>();
  for (const a of ficha.aplicaciones) aplicacionesPorMes.set(a.mensualidadId, [...(aplicacionesPorMes.get(a.mensualidadId) ?? []), a]);

  return (
    <>
      {sp.creado && <div className="mb-4"><Aviso tipo="exito">Alumno creado correctamente.</Aviso></div>}
      {sp.reserva && <div className="mb-4"><Aviso tipo="exito">Reserva actualizada.</Aviso></div>}
      <EncabezadoPagina
        volver={{ href: "/alumnos", texto: "Alumnos" }}
        titulo={nombreCompleto(p)}
        descripcion={
          <span className="flex flex-wrap items-center gap-2">
            {p.rut && <span>{formatearRut(p.rut)}</span>}
            <Insignia color={estadoVigente === "activo" ? "verde" : "gris"}>{ESTADO_ALUMNO_ETIQUETA[estadoVigente]}</Insignia>
            {alumno.bus && (puedeEditar && !alumno.bus.eliminadoEn
              ? <Link href={`/buses/${alumno.bus.id}`} className="enlace">Bus {alumno.bus.numero}</Link>
              : <Insignia color="azul">Bus {alumno.bus.numero}</Insignia>)}
            {alumno.servicio && <Insignia>{alumno.servicio.nombre}</Insignia>}
          </span>
        }
        acciones={
          <>
            <BotonEnlace href={`/api/alumnos/${alumno.id}/ficha`} variante="secundario" target="_blank" prefetch={false}>Imprimir ficha</BotonEnlace>
            {puedeEditar && <>
              <BotonEnlace href={`/alumnos/${alumno.id}/editar`} variante="secundario">
                Editar
              </BotonEnlace>
              <BotonEnlace href={`/pagos/nuevo?alumno=${alumno.id}`} variante="exito">
                Registrar pago
              </BotonEnlace>
              <BotonEnlace href={`/alumnos/${alumno.id}/reserva`} variante="secundario">
                {reserva ? "Editar reserva" : "Reserva"}
              </BotonEnlace>
              <BotonEnlace href={`/devoluciones?alumno=${alumno.id}`} variante="secundario">Devoluciones</BotonEnlace>
            </>}
            {usuario.rol==="admin" && <BotonEnlace href={`/alumnos/${alumno.id}/eliminar`} variante="peligro">Eliminar alumno</BotonEnlace>}
          </>
        }
      />
      {acuerdo && !acuerdo.cumplidoEn && !reserva && <Aviso tipo="advertencia">
        {alumno.bus && !alumno.bus.eliminadoEn && estadoVigente === "activo" &&
          !(periodoReserva >= INICIO_CONTINUIDAD_2027 && alumno.continua2027 === false) &&
          (!alumno.fechaRetiro || alumno.fechaRetiro >= periodoReserva) &&
          <>Cupo asignado en bus {alumno.bus.numero} · </>}
        Reserva pendiente · {formatearPesos(acuerdo.monto)} acordados para el {formatearFecha(acuerdo.fecha)}.
        {acuerdo.fecha < hoyStr && " La fecha ya pasó. Revisa el acuerdo o registra el pago si lo recibiste."}
      </Aviso>}
      {reservaPendiente && <div className="mb-4"><Aviso tipo="advertencia">
        Revisar reserva de {formatearPeriodo(periodoReserva)}. Observación: {reservaPendiente}
      </Aviso></div>}

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Indicador etiqueta="Deuda vencida" valor={formatearPesos(resumen.deudaVencida)} detalle={`${resumen.mesesVencidos} mes(es)`} color={resumen.deudaVencida > 0 ? "rojo" : "verde"} />
        <Indicador etiqueta="Por vencer" valor={formatearPesos(resumen.porVencer)} color="amarillo" />
        <Indicador etiqueta="Tarifa mensual" valor={alumno.tarifaMensual == null ? "Sin definir" : formatearPesos(alumno.tarifaMensual)} detalle={alumno.diaVencimiento ? `Vence el día ${alumno.diaVencimiento}` : "Vencimiento general"} />
      </div>

      {marzo && alumno.tarifaMensual != null && marzo.monto !== alumno.tarifaMensual && ["parcial","pendiente"].includes(marzo.estado) && (
        <p className="rounded-xl bg-amber-50 p-4 text-amber-900">La cuota de marzo difiere de la tarifa actual. Si corresponde, en Editar marca «Aplicar la tarifa actual» y guarda los cambios.</p>
      )}
      {reserva && marzo && !reservaPendiente && (
        <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-emerald-950">Reserva de {formatearPeriodo(periodoReserva)}</h2>
              <p className="text-sm text-emerald-900">{formatearPesos(reserva.monto)} abonados a la mensualidad de {formatearPesos(marzo.monto)}.</p>
            </div>
            <div className="text-sm text-emerald-900">
              {saldoMarzo ? <><strong>{formatearPesos(saldoMarzo)} por pagar</strong> · vence el {formatearFecha(marzo.fechaVencimiento)}</> : <strong>Sin saldo pendiente de marzo</strong>}
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Tarjeta titulo="Mensualidades">
            <Paginador rango={cuotas.rango} etiqueta="Páginas de mensualidades" ruta={ruta} filtros={sp} parametro="cuotas" />
            {ficha.mensualidades.length === 0 ? (
              <p className="text-sm text-slate-500">
                Aún no hay mensualidades. Se generan en{" "}
                <Link href="/mensualidades" className="enlace">
                  Mensualidades
                </Link>
                .
              </p>
            ) : (
              <div className="-mx-4 overflow-x-auto">
                <table className="tabla">
                  <thead>
                    <tr>
                      <th>Mes</th>
                      <th className="text-right">Monto</th>
                      <th className="text-right">Pagado</th>
                      <th className="text-right">Saldo</th>
                      <th>Estado</th>
                      <th className="hidden md:table-cell">Pagos</th>
                      {puedeEditar && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {cuotas.filas.map((m) => {
                      const vencida = m.fechaVencimiento < hoyStr;
                      const aps = aplicacionesPorMes.get(m.id) ?? [];
                      return (
                        <tr key={m.id}>
                          <td>
                            <span className="font-medium">{formatearPeriodo(m.periodo)}</span>
                            <span className="block text-[11px] text-slate-500">vence {formatearFecha(m.fechaVencimiento)}</span>
                          </td>
                          <td className="text-right">
                            <Pesos monto={m.monto} />
                          </td>
                          <td className="text-right">
                            <Pesos monto={m.montoPagado} />
                          </td>
                          <td className="text-right font-semibold">
                            <Pesos monto={["condonada", "no_recuperable", "anulada"].includes(m.estado) ? 0 : m.monto - m.montoPagado} />
                          </td>
                          <td>
                            <EstadoMensualidadInsignia estado={m.estado} vencida={vencida} />{m.abonoHistorico > 0 && <small className="block">Pago histórico</small>}
                          </td>
                          <td className="hidden text-xs md:table-cell">
                            {aps.map((a) => (
                              <Link key={a.id} href={`/pagos/${a.pagoId}`} className="enlace block">
                                #{a.pagoId} · {formatearFecha(a.fechaPago)} · {formatearPesos(a.monto)}
                                {a.estadoVerificacion === "por_verificar" && " (por verificar)"}
                              </Link>
                            ))}
                          </td>
                          {puedeEditar && (
                            <td className="text-right">
                              {(m.estado === "pendiente" || m.estado === "parcial") && (
                                <details className="relative inline-block text-left">
                                  <summary className="cursor-pointer list-none text-xs font-semibold text-slate-500 hover:text-slate-800">⋯</summary>
                                  <div className="absolute right-0 z-10 mt-1 w-72 space-y-2 rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
                                    <AccionConMotivo accion={accionCambiarEstadoMensualidad} texto="Condonar" ocultos={{ id: m.id, estado: "condonada" }} titulo="Condonar mensualidad" />
                                    <AccionConMotivo
                                      accion={accionCambiarEstadoMensualidad}
                                      texto="Marcar no recuperable"
                                      ocultos={{ id: m.id, estado: "no_recuperable" }}
                                      titulo="Monto no recuperable"
                                      variante="peligro"
                                    />
                                  </div>
                                </details>
                              )}
                              {["condonada", "no_recuperable"].includes(m.estado) && (
                                <AccionConMotivo accion={accionCambiarEstadoMensualidad} texto="Revertir" ocultos={{ id: m.id, estado: "pendiente" }} titulo="Volver a pendiente" />
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Tarjeta>

          <Tarjeta titulo="Pagos">
            <Paginador rango={pagos.rango} etiqueta="Páginas de pagos" ruta={ruta} filtros={sp} parametro="pagos" />
            {ficha.pagos.length === 0 ? (
              <p className="text-sm text-slate-500">Sin pagos registrados.</p>
            ) : (
              <div className="-mx-4 overflow-x-auto">
                <table className="tabla">
                  <thead>
                    <tr>
                      <th>N°</th>
                      <th>Fecha</th>
                      <th>Origen</th>
                      <th className="text-right">Monto</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagos.filas.map((pg) => (
                      <tr key={pg.id}>
                        <td>
                          <Link href={`/pagos/${pg.id}`} className="enlace">
                            #{pg.id}
                          </Link>
                        </td>
                        <td>{formatearFecha(pg.fechaPago)}</td>
                        <td>
                          {pg.nombreOrigen ?? (pg.pagador ? nombreCompleto(pg.pagador) : "—")}
                          <span className="block text-[11px] text-slate-500">{MEDIO_PAGO_ETIQUETA[pg.medio]}</span>
                        </td>
                        <td className="text-right">
                          <Pesos monto={pg.monto} />
                        </td>
                        <td>
                          <EstadoPagoInsignia verificacion={pg.estadoVerificacion} conciliacion={pg.estadoConciliacion} anulado={!!pg.anuladoEn} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Tarjeta>

          <Tarjeta titulo="Historial de cambios">
            <Paginador rango={historial.rango} etiqueta="Páginas de historial de cambios" ruta={ruta} filtros={sp} parametro="historial" />
            {ficha.historial.length === 0 ? (
              <p className="text-sm text-slate-500">Sin movimientos.</p>
            ) : (
              <ol className="space-y-3">
                {historial.filas.map((h) => (
                  <li key={h.id} className="border-l-2 border-slate-200 pl-3 text-sm">
                    <p className="text-xs text-slate-500">
                      {formatearFechaHora(h.fecha)} · {h.usuario ?? "Sistema"} · <span className="font-mono">{h.accion}</span>
                    </p>
                    <p className="text-slate-800">{h.resumen}</p>
                    {h.cambios && h.cambios.length > 0 && h.accion === "actualizar" && (
                      <ul className="mt-1 text-xs text-slate-600">
                        {h.cambios.slice(0, 6).map((c) => (
                          <li key={c.campo}>
                            <span className="font-medium">{c.campo}:</span> {String(c.antes ?? "—")} → {String(c.despues ?? "—")}
                          </li>
                        ))}
                      </ul>
                    )}
                    {h.motivo && <p className="text-xs italic text-slate-500">Motivo: {h.motivo}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Tarjeta>
        </div>

        <div className="space-y-6">
          <Tarjeta titulo="¿Continúa en 2027?">
            <p className="mb-3 text-sm text-slate-700">
              {alumno.continua2027 == null ? "Pendiente de confirmar" : alumno.continua2027 ? "Sí, continúa" : "No, no continúa"}
            </p>
            {puedeEditar && (
              <div className="flex flex-wrap gap-2">
                <BotonAccion accion={accionContinuidad2027.bind(null, alumno.id)} ocultos={{ continua2027: "si" }} variante={alumno.continua2027 === true ? "exito" : "secundario"}>Sí</BotonAccion>
                <BotonAccion accion={accionContinuidad2027.bind(null, alumno.id)} ocultos={{ continua2027: "no" }}
                  variante={alumno.continua2027 === false ? "peligro" : "secundario"}
                  confirmar="¿Confirmar que el alumno deja de estar vigente el 1 de enero de 2027? Se conserva su historial.">No</BotonAccion>
              </div>
            )}
          </Tarjeta>
          <Tarjeta titulo="Datos">
            <dl className="grid grid-cols-2 gap-3">
              <DatoFicha etiqueta="Teléfono">{p.telefono}</DatoFicha>
              <DatoFicha etiqueta="Correo">{p.email}</DatoFicha>
              <div className="col-span-2">
                <DatoFicha etiqueta="Domicilio">{[p.direccion, p.comuna].filter(Boolean).join(", ")}</DatoFicha>
              </div>
              <DatoFicha etiqueta="Colegio">{alumno.establecimiento}</DatoFicha>
              <DatoFicha etiqueta="Curso">{alumno.curso}</DatoFicha>
              <DatoFicha etiqueta="Ingreso">{alumno.fechaIngreso && formatearFecha(alumno.fechaIngreso)}</DatoFicha>
              <DatoFicha etiqueta="Retiro">{alumno.fechaRetiro && formatearFecha(alumno.fechaRetiro)}</DatoFicha>
              {alumno.observaciones && (
                <div className="col-span-2">
                  <DatoFicha etiqueta="Observaciones">{alumno.observaciones}</DatoFicha>
                </div>
              )}
            </dl>
            <Link href={`/personas/${p.id}`} className="enlace mt-3 inline-block text-xs">
              Ver ficha de persona →
            </Link>
          </Tarjeta>

          <Tarjeta titulo="Apoderados y pagadores">
            <Paginador rango={responsables.rango} etiqueta="Páginas de apoderados y pagadores" ruta={ruta} filtros={sp} parametro="responsables" />
            {alumno.responsables.length === 0 && <p className="mb-3 text-sm text-slate-500">Sin apoderados registrados.</p>}
            <ul className="mb-3 space-y-3">
              {responsables.filas.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-2">
                    <div>
                      <Link href={`/personas/${r.persona.id}`} className="enlace text-sm">
                        {nombreCompleto(r.persona)}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {r.esTitular && <Insignia color="azul">Titular</Insignia>}
                        {r.esApoderado && !r.esTitular && <Insignia>Apoderado</Insignia>}
                        {r.esPagador && <Insignia color="verde">Pagador</Insignia>}
                        {r.parentesco && <Insignia>{r.parentesco}</Insignia>}
                      </div>
                      <p className="text-xs text-slate-500">{[r.persona.rut && formatearRut(r.persona.rut), r.persona.telefono, r.persona.email].filter(Boolean).join(" · ")}</p>
                    </div>
                    {puedeEditar && (
                      <BotonAccion accion={accionQuitarResponsable.bind(null, alumno.id, r.id)} variante="fantasma" confirmar="¿Quitar a esta persona de los responsables?">
                        Quitar
                      </BotonAccion>
                    )}
                  </li>
                ))}
            </ul>
            {puedeEditar && <FormularioResponsable accion={accionAgregarResponsable.bind(null, alumno.id)} />}
          </Tarjeta>

          <Tarjeta titulo="Documentos">
            <Paginador rango={documentos.rango} etiqueta="Páginas de documentos" ruta={ruta} filtros={sp} parametro="documentos" />
            {ficha.documentos.length === 0 ? (
              <p className="text-sm text-slate-500">Sin documentos.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {documentos.filas.map((d) => (
                  <li key={d.id}>
                    <a href={`/api/documentos/${d.id}`} target="_blank" className="enlace">
                      {d.nombreOriginal}
                    </a>
                    <span className="ml-1 text-xs text-slate-500">({d.tipo})</span>
                  </li>
                ))}
              </ul>
            )}
            {puedeEditar && (
              <div className="mt-3 border-t border-slate-200 pt-3">
                <Formulario accion={accionAdjuntarAlumno.bind(null, alumno.id)}>
                  <Campo etiqueta="Archivo" nombre="archivo" type="file" accept=".pdf,.docx,.xlsx,.csv,.jpg,.jpeg,.png,.webp" required />
                  <BotonEnviar tamano="sm">Adjuntar documento</BotonEnviar>
                </Formulario>
              </div>
            )}
          </Tarjeta>
        </div>
      </div>
    </>
  );
}
