import { and, eq, isNull } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { Aviso, EncabezadoPagina, Indicador } from "@/components/ui/basicos";
import { AreaTexto, BotonEnviar, Campo, Formulario, Selector } from "@/components/ui/formularios";
import { MEDIOS_PAGO, MEDIO_PAGO_ETIQUETA } from "@/lib/constantes";
import { formatearPeriodo, formatearPesos, nombreCompleto } from "@/lib/formato";
import { MONTO_RESERVA, periodoDeReserva } from "@/lib/reservas";
import { requerirUsuario } from "@/server/auth/sesion";
import { db } from "@/server/db";
import { alumnos, mensualidades, pagos } from "@/server/db/schema";
import { hoy } from "@/server/fechas";
import { accionRegistrarReserva } from "../../../pagos/acciones";

export const metadata = { title: "Registrar reserva" };

export default async function NuevaReserva({ params }: { params: Promise<{ id: string }> }) {
  await requerirUsuario(["admin", "operador"]);
  const { id } = await params;
  if (!/^\d{1,10}$/.test(id) || Number(id) > 2147483647) notFound();
  const alumnoId = Number(id);
  const fecha = hoy();
  const periodo = periodoDeReserva(fecha);
  const [alumno, [marzo], [reserva]] = await Promise.all([
    db.query.alumnos.findFirst({ where: and(eq(alumnos.id, alumnoId), isNull(alumnos.eliminadoEn)), with: { persona: true } }),
    db.select().from(mensualidades).where(and(eq(mensualidades.alumnoId, alumnoId), eq(mensualidades.periodo, periodo))),
    db.select({ id: pagos.id }).from(pagos).where(and(eq(pagos.alumnoId, alumnoId), eq(pagos.reservaPeriodo, periodo), isNull(pagos.anuladoEn))),
  ]);
  if (!alumno) notFound();
  if (reserva) redirect(`/pagos/${reserva.id}`);
  const tarifa = marzo?.monto ?? alumno.tarifaMensual;
  const saldo = (tarifa ?? 0) - (marzo?.montoPagado ?? 0);
  return (
    <>
      <EncabezadoPagina titulo={`Reserva de ${formatearPeriodo(periodo)}`} descripcion={nombreCompleto(alumno.persona)}
        volver={{ href: `/alumnos/${alumnoId}`, texto: "Ficha del alumno" }} />
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Indicador etiqueta="Mensualidad de marzo" valor={tarifa == null ? "Sin definir" : formatearPesos(tarifa)} />
        <Indicador etiqueta="Abono de reserva" valor={formatearPesos(MONTO_RESERVA)} color="verde" />
        <Indicador etiqueta="Saldo después del abono" valor={saldo < MONTO_RESERVA ? "—" : formatearPesos(saldo - MONTO_RESERVA)} />
      </div>
      {saldo < MONTO_RESERVA ? (
        <Aviso tipo="info">{tarifa == null ? "Completa la tarifa mensual en la ficha para poder registrar una reserva." : "El saldo de marzo es menor al valor de la reserva."}</Aviso>
      ) : (
        <Formulario accion={accionRegistrarReserva.bind(null, alumnoId, periodo)} className="tarjeta max-w-2xl p-5">
          <p className="text-sm text-slate-600">Registra la reserva cuando hayas confirmado que recibiste el dinero.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Fecha del abono" nombre="fechaPago" type="date" defaultValue={fecha} max={fecha} required />
            <Selector etiqueta="Medio de pago" nombre="medio" defaultValue="transferencia"
              opciones={MEDIOS_PAGO.map((m) => ({ valor: m, texto: MEDIO_PAGO_ETIQUETA[m] }))} />
            <Campo etiqueta="Nombre de quien paga" nombre="nombreOrigen" />
            <Campo etiqueta="N° de operación" nombre="numeroOperacion" />
          </div>
          <Campo etiqueta="Adjuntar comprobante" nombre="comprobante" type="file" accept="image/*,application/pdf" ayuda="Foto o PDF · opcional" />
          <AreaTexto etiqueta="Observaciones" nombre="observaciones" />
          <BotonEnviar variante="exito">Registrar reserva</BotonEnviar>
        </Formulario>
      )}
    </>
  );
}
