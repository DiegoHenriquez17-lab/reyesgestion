import Link from "next/link";
import { disponibilidad } from "@/lib/cupos";
import { formatearPesos } from "@/lib/formato";
import type { CuposBus as Datos } from "@/server/informes/escolares";

export function CuposBus({ anio, bus, datos }: {
  anio: number;
  bus: { numero: string; capacidad: number | null };
  datos?: Datos;
}) {
  const n = datos?.ocupados ?? 0;
  const lleno = bus.capacidad && n >= bus.capacidad;
  const informe = `/informes/reservas?anio=${anio}&bus=${encodeURIComponent(bus.numero)}`;
  return (
    <div className="mt-2 space-y-1 text-sm">
      <p className={lleno ? "font-semibold text-red-700" : "font-semibold text-slate-800"}>
        Marzo {anio} · {disponibilidad(n, bus.capacidad)}
      </p>
      <p>{datos?.confirmadas ?? 0} reservas pagadas · {formatearPesos(datos?.monto ?? 0)} recibidos</p>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        <Link className="enlace" href={informe + "&estado=pendiente"}>
          {datos?.acuerdos ?? 0} con fecha de pago · {datos?.revisar ?? 0} por revisar
        </Link>
        <Link className="enlace" href={informe + "&estado=sin_registro"}>
          {datos?.sinRegistro ?? 0} sin reserva registrada
        </Link>
      </div>
    </div>
  );
}
