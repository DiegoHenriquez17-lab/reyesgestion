import { disponibilidad } from "@/lib/cupos";
import type { busesParaAsignar } from "@/server/modulos/catalogos";

export type BusAsignable = Awaited<ReturnType<typeof busesParaAsignar>>[number];

export function opcionesBus(buses: BusAsignable[]) {
  return buses.map(b => ({
    valor: b.id,
    texto: `Bus ${b.numero} · ${b.ocupados}/${b.capacidad || "?"}${b.capacidad && b.ocupados >= b.capacidad ? " · Completo" : ""}`,
  }));
}

export function AvisoCupos({ bus }: { bus?: BusAsignable }) {
  if (!bus?.capacidad || bus.ocupados < bus.capacidad) return null;
  return (
    <div role="status" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <strong>Bus {bus.numero} · Marzo {bus.anio} · {disponibilidad(bus.ocupados, bus.capacidad)}</strong>
      <p>Puedes guardar la ficha. En Buses, revisa los turnos o deja una reasignación pendiente. Cada viaje debe respetar los asientos disponibles.</p>
    </div>
  );
}
