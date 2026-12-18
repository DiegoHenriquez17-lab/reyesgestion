import "server-only";
import { sql } from "drizzle-orm";
import { comprobantesPago } from "@/server/db/schema";
import { db } from "@/server/db";
import { hoy } from "@/server/fechas";
import { notaDelAbonoPendiente, observacionReservaPendiente } from "@/lib/reservas";

// La caja usa la fecha efectiva de recepción. Una cuota histórica no es una entrada de dinero.
export async function entradasCaja(
  desde: string,
  hasta: string,
  comprobantes?: { emisionDesde: string; emisionHasta: string },
) {
  const filas = await db.execute<{
    id: number;
    bus: number | null;
    fecha: string;
    monto: number;
    medio: import("@/lib/constantes").MedioPago;
    periodo: string | null;
    nota: string | null;
    alumno: string | null;
    persona: string | null;
    cumplido: boolean;
  }>(sql`select p.id, coalesce(p.bus_registro_id,a.bus_id) bus, p.fecha_pago fecha, p.monto, p.medio,
    p.reserva_periodo periodo, p.observaciones nota, a.observaciones alumno, pe.observaciones persona,
    ar.cumplido_en is not null cumplido
    from pagos p left join alumnos a on a.id=p.alumno_id left join personas pe on pe.id=a.persona_id
    left join acuerdos_reserva ar on ar.alumno_id=a.id and ar.periodo=p.reserva_periodo
    where p.anulado_en is null and p.estado_verificacion='verificado'
    and p.fecha_pago between ${desde} and ${hasta}
    ${
      comprobantes
        ? sql`and p.id in (
      select ${comprobantesPago.pagoId} from ${comprobantesPago}
      where ${comprobantesPago.fechaEmision} between ${comprobantes.emisionDesde} and ${comprobantes.emisionHasta}
    )`
        : sql``
    }`);
  const corte = hoy();
  return filas.flatMap((f) => {
    const anio = Number(f.periodo?.slice(0, 4));
    if (
      f.fecha > corte ||
      (f.periodo &&
        (notaDelAbonoPendiente(f.nota, anio) ||
          (!f.cumplido && observacionReservaPendiente(anio, f.alumno, f.persona))))
    )
      return [];
    return [{ id: f.id, bus: f.bus, fecha: f.fecha, monto: f.monto, medio: f.medio, reserva: !!f.periodo }];
  });
}
