import { and, eq, isNull } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Aviso, EncabezadoPagina, Tarjeta } from "@/components/ui/basicos";
import { AreaTexto, BotonEnviar, Campo, Formulario, Selector } from "@/components/ui/formularios";
import { MEDIOS_PAGO, MEDIO_PAGO_ETIQUETA } from "@/lib/constantes";
import { formatearFecha, formatearPeriodo, formatearPesos, nombreCompleto } from "@/lib/formato";
import { MONTO_RESERVA, notaDelAbonoPendiente, observacionReservaPendiente, periodoDeReserva } from "@/lib/reservas";
import { requerirUsuario } from "@/server/auth/sesion";
import { db } from "@/server/db";
import { alumnos, mensualidades } from "@/server/db/schema";
import { datosReserva } from "@/server/modulos/acuerdos-reserva";
import { hoy } from "@/server/fechas";
import { accionRegistrarReserva } from "../../../pagos/acciones";

export const metadata = { title: "Reserva de marzo" };

export default async function Reserva({ params }: { params: Promise<{ id: string }> }) {
  await requerirUsuario(["admin", "operador"]);
  const { id } = await params;
  if (!/^\d{1,10}$/.test(id) || Number(id) > 2147483647) notFound();
  const alumnoId = Number(id);
  const fecha = hoy();
  const periodo = periodoDeReserva(fecha);
  const [alumno, [marzo], { pago, acuerdo, revision }] = await Promise.all([
    db.query.alumnos.findFirst({ where: and(eq(alumnos.id, alumnoId), isNull(alumnos.eliminadoEn)), with: { persona: true } }),
    db.select().from(mensualidades).where(and(eq(mensualidades.alumnoId, alumnoId), eq(mensualidades.periodo, periodo))),
    datosReserva(alumnoId, periodo),
  ]);
  if (!alumno) notFound();
  const saldo = (marzo?.monto ?? alumno.tarifaMensual ?? 0) - (marzo?.montoPagado ?? 0);
  const pendiente = acuerdo && !acuerdo.cumplidoEn ? acuerdo : null;
  const notaPendiente = pago && pago.fechaPago > fecha ? "La fecha del pago es futura." : notaDelAbonoPendiente(pago?.observaciones ?? null, Number(periodo.slice(0,4))) ??
    (!acuerdo?.cumplidoEn && observacionReservaPendiente(Number(periodo.slice(0,4)), alumno.observaciones, alumno.persona.observaciones));
  const accion = accionRegistrarReserva.bind(null, alumnoId, periodo);
  return <div className="space-y-5">
    <EncabezadoPagina titulo={"Reserva de " + formatearPeriodo(periodo)} descripcion={nombreCompleto(alumno.persona)}
      volver={{ href: "/alumnos/" + id, texto: "Ficha del alumno" }} />
    {pago && notaPendiente && <Aviso tipo="advertencia">La reserva figura recibida por {formatearPesos(pago.monto)}, pero la nota dice «{notaPendiente}». Si aún no pagó, completa «Pagará en otra fecha».</Aviso>}
    {pago && !notaPendiente && <Aviso tipo="exito">Abono registrado de {formatearPesos(pago.monto)}. Saldo de marzo: {formatearPesos(saldo)}.</Aviso>}
    {pendiente && <Aviso tipo="advertencia">Pago acordado para el {formatearFecha(pendiente.fecha)} por {formatearPesos(pendiente.monto)}.</Aviso>}
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Tarjeta titulo={pago ? "Editar abono recibido" : "Registrar dinero recibido"}>
        {saldo + (pago?.monto ?? 0) <= 0 ? <Aviso tipo="info">Revisa la tarifa y el saldo de marzo antes de registrar un abono.</Aviso> :
        <Formulario accion={accion}>
          <input type="hidden" name="revision" value={revision} /><input type="hidden" name="tipo" value="abono" />
          <Campo etiqueta="Monto recibido ($)" nombre="monto" type="number" step="1" min="1" max={saldo + (pago?.monto ?? 0)}
            defaultValue={pago?.monto ?? Math.min(pendiente?.monto ?? MONTO_RESERVA, saldo)} required />
          <Campo etiqueta="Fecha en que entró el dinero" nombre="fechaPago" type="date" defaultValue={pago?.fechaPago ?? fecha} max={fecha} required />
          <Selector etiqueta="Medio de pago" nombre="medio" defaultValue={pago?.medio ?? "transferencia"} opciones={MEDIOS_PAGO.map(m => ({ valor: m, texto: MEDIO_PAGO_ETIQUETA[m] }))} />
          <Campo etiqueta="Nombre de quien paga" nombre="nombreOrigen" defaultValue={pago?.nombreOrigen ?? ""} />
          <Campo etiqueta="N° de operación" nombre="numeroOperacion" defaultValue={pago?.numeroOperacion ?? ""} />
          {pago?.documentoId ? <a className="enlace" href={"/api/documentos/" + pago.documentoId} target="_blank" rel="noreferrer">Ver comprobante</a> :
            <Campo etiqueta="Adjuntar comprobante" nombre="comprobante" type="file" accept="image/*,application/pdf" />}
          <AreaTexto etiqueta="Observaciones del abono" nombre="observaciones" defaultValue={pago?.observaciones ?? ""} />
          {pago && <Campo etiqueta="Motivo de la corrección" nombre="motivo" required />}
          <BotonEnviar variante="exito">{pago ? "Guardar corrección" : "Confirmar abono recibido"}</BotonEnviar>
        </Formulario>}
      </Tarjeta>
      <Tarjeta titulo="Pagará en otra fecha">
        <p className="mb-4 text-sm text-slate-600">El alumno activo ya ocupa su cupo en el bus asignado. Guarda la fecha y el monto para recibir un aviso. El acuerdo se muestra como pendiente hasta que registres el pago.</p>
        <Formulario accion={accion}>
          <input type="hidden" name="revision" value={revision} /><input type="hidden" name="tipo" value="acuerdo" />
          <Campo etiqueta="Fecha acordada" nombre="fechaAcordada" type="date" defaultValue={pendiente?.fecha} required />
          <Campo etiqueta="Monto acordado ($)" nombre="monto" type="number" step="1" min="1" max="2147483647" defaultValue={pendiente?.monto ?? pago?.monto ?? MONTO_RESERVA} required />
          <AreaTexto etiqueta="Observaciones del acuerdo" nombre="observaciones" defaultValue={pendiente?.observaciones ?? pago?.observaciones ?? ""} />
          {pago && <><Aviso tipo="advertencia">Al guardar, el abono registrado quedará anulado y su importe volverá al saldo de marzo. El comprobante y la corrección quedan en el historial.</Aviso>
            <Campo etiqueta="Motivo por el que el abono figura recibido por error" nombre="motivo" required /></>}
          <BotonEnviar>{pago ? "Corregir abono a pendiente" : "Guardar reserva pendiente"}</BotonEnviar>
        </Formulario>
      </Tarjeta>
    </div>
  </div>;
}
