type Asignacion = {
  id: number;
  busId: number | null;
  bus: string | null;
  capacidad: number | null;
  ocupaCupo: boolean;
  reservaId: number | null;
  pago: number | null;
  programada: boolean;
  observacionPendiente: string | null;
};

export function resumenCupos(filas: Asignacion[]) {
  const alumnos = new Set<number>();
  let pagadas = 0, acuerdos = 0, revisar = 0, sinRegistro = 0;
  for (const a of filas) {
    if (!a.ocupaCupo || !a.busId || !a.bus || alumnos.has(a.id)) continue;
    alumnos.add(a.id);
    if (a.programada) acuerdos++;
    else if (a.observacionPendiente) revisar++;
    else if (a.reservaId) pagadas++;
    else sinRegistro++;
  }
  return { ocupados: alumnos.size, pagadas, acuerdos, revisar, sinRegistro };
}

export function disponibilidad(ocupados: number, capacidad: number | null) {
  if (!capacidad) return `${ocupados} asignados · Capacidad sin registrar`;
  const libres = capacidad - ocupados;
  const estado = libres > 0 ? (libres === 1 ? "1 cupo libre" : `${libres} cupos libres`)
    : libres === 0 ? "Sin cupos" : `Sin cupos · ${-libres} sobre capacidad · Revisar turnos`;
  return `${ocupados} asignados / ${capacidad} asientos · ${estado}`;
}
