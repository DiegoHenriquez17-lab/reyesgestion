"use client";

import { useState } from "react";
import { aPeriodo, esFechaIso, finDeMes, semanaDeAsistencia, sumarDias } from "@/lib/fechas";
import { formatearFecha } from "@/lib/formato";
import { describirDiaSinClases, diasHabiles, TIPO_DIA_SIN_CLASES, type DiaSinClases } from "@/lib/calendario";

export function DescargaAsistencia({ busId, hoy, diasSinClases }: { busId: number; hoy: string; diasSinClases: DiaSinClases[] }) {
  const [tipo, setTipo] = useState("semana");
  const [fecha, setFecha] = useState(hoy);
  const [mes, setMes] = useState(hoy.slice(0, 7));
  const semana = semanaDeAsistencia(esFechaIso(fecha) ? fecha : hoy);
  const periodo = aPeriodo(mes);
  const rango = tipo === "semana" ? semana : periodo ? { inicio: periodo, fin: finDeMes(periodo) } : null;
  const dias = rango ? diasHabiles(rango.inicio, rango.fin, diasSinClases) : [];
  const sinClases = dias.filter((d) => d.sinClases);
  const conClases = dias.length - sinClases.length;
  return (
    <form action={`/api/buses/${busId}/asistencia`} className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label>Lista por
          <select className="campo mt-1" name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="semana">Semana</option>
            <option value="mes">Mes completo</option>
          </select>
        </label>
        {tipo === "semana" ? <>
          <label>Fecha de la semana
            <input className="campo mt-1" type="date" name="fecha" value={fecha} onChange={(e) => setFecha(e.target.value)} required />
          </label>
          <button type="button" className="campo w-auto" onClick={() => setFecha(sumarDias(semana.inicio, -7))}>← Anterior</button>
          <button type="button" className="campo w-auto" onClick={() => setFecha(sumarDias(semana.inicio, 7))}>Siguiente →</button>
        </> : <label>Mes de asistencia
          <input className="campo mt-1" type="month" name="mes" value={mes} onChange={(e) => setMes(e.target.value)} required />
        </label>}
      </div>
      <div aria-live="polite" className="space-y-1 text-sm">
        {tipo === "semana" && esFechaIso(fecha) && <p className="text-base font-medium">
          Lunes {formatearFecha(semana.inicio)} al viernes {formatearFecha(semana.fin)}
        </p>}
        {rango && <p className="text-slate-600">{conClases} {conClases === 1 ? "día con clases" : "días con clases"}{sinClases.length ? ` · ${sinClases.length} sin clases` : ""}</p>}
        {sinClases.length > 0 && <ul className="space-y-0.5 text-slate-700">
          {sinClases.map((d) => <li key={d.fecha}><span className="font-semibold">{TIPO_DIA_SIN_CLASES[d.sinClases!.tipo]}</span> · {describirDiaSinClases(d)}</li>)}
        </ul>}
        {rango && conClases === 0 && <p className="font-semibold text-amber-800">No hay días con clases en este período: elige otra fecha.</p>}
      </div>
      <div className="flex flex-wrap gap-3">
        <button className="rounded-lg bg-marca-700 px-5 py-2.5 font-semibold text-white disabled:opacity-50" name="formato" value="pdf" disabled={!conClases}>Descargar PDF</button>
        <button className="campo w-auto font-semibold disabled:opacity-50" name="formato" value="xlsx" disabled={!conClases}>Descargar Excel</button>
      </div>
      <p className="text-xs text-slate-500">Los feriados y vacaciones salen en gris y sin casillas. Se ajustan en Configuración → Calendario escolar.</p>
    </form>
  );
}
