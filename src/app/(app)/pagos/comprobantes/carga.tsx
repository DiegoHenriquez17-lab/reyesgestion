"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Files, Upload } from "lucide-react";
import { Aviso, clasesBoton } from "@/components/ui/basicos";
import { prepararComprobante } from "./acciones";

const LIMITE = 12;

type Entrada = { id: number; archivo: File; importacion?: number; error?: string };

export function CargaComprobantes() {
  const [lista, cambiar] = useState<Entrada[]>([]);
  const [ocupado, ocupar] = useState(false);
  const [alerta, avisar] = useState("");
  const [procesado, mostrar] = useState<number | null>(null);
  const [auto, activar] = useState(false);
  const siguiente = useRef(0);

  function agregar(archivos: File[]) {
    if (ocupado) return;
    const aceptados = archivos.filter((f) => f.size > 0 && (/\.(?:pdf|png|jpe?g|webp|hei[cf])$/i.test(f.name) || /^(?:application\/pdf|image\/)/.test(f.type)));
    const entradas = aceptados.map((archivo) => ({ id: ++siguiente.current, archivo }));
    const disponible = Math.max(0, LIMITE - lista.length);
    avisar(aceptados.length < archivos.length ? "Los comprobantes deben ser fotos o PDF."
      : aceptados.length > disponible ? `Puedes analizar hasta ${LIMITE} archivos por tanda.` : "");
    const nuevas = entradas.slice(0, disponible);
    cambiar((actual) => [...actual, ...nuevas]);
    if (auto && nuevas.length) void analizar(nuevas);
  }

  async function analizar(tanda: Entrada[]) {
    ocupar(true);
    if (tanda === lista) avisar("");
    try {
      for (const fila of tanda.filter((f) => !f.importacion)) {
        mostrar(fila.id);
        const datos = new FormData();
        datos.set("archivo", fila.archivo);
        let resultado: { importacion?: number; error?: string };
        try {
          const r = await prepararComprobante(datos);
          resultado = r.ok && r.datos ? { importacion: r.datos.id, error: undefined }
            : { error: r.ok ? "La revisión quedó en Importaciones." : r.error };
        } catch {
          resultado = { error: "Se interrumpió la lectura. Revisa Importaciones antes de reintentar." };
        }
        cambiar((actual) => actual.map((f) => f.id === fila.id ? { ...f, ...resultado } : f));
      }
    } finally {
      mostrar(null);
      ocupar(false);
    }
  }

  return <div className="space-y-4">
    <label className="flex items-center gap-2 text-sm font-medium">
      <input type="checkbox" checked={auto} disabled={ocupado} onChange={e=>activar(e.target.checked)} />
      Analizar con IA al agregar archivos. Cada pago requiere tu confirmación.
    </label>
    <label className="tarjeta flex min-h-36 cursor-pointer flex-col items-center justify-center gap-2 border-2 border-dashed p-5 text-center focus-within:border-marca-500"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); agregar(Array.from(e.dataTransfer.files)); }}
      onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); agregar(Array.from(e.clipboardData.files)); } }}>
      <Upload aria-hidden="true" className="size-6 text-marca-700" />
      <span className="font-semibold">Elegir, arrastrar o pegar comprobantes</span>
      <span className="text-sm text-slate-600">Fotos o PDF, hasta 12 juntos</span>
      <input className="sr-only" type="file" multiple accept="image/*,application/pdf" disabled={ocupado}
        onChange={(e) => { agregar(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
    </label>
    {alerta && <Aviso tipo="advertencia">{alerta}</Aviso>}
    {lista.length > 0 && <ul className="tarjeta divide-y px-4">
      {lista.map((f) => <li key={f.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
        <Files aria-hidden className="size-4 text-marca-700" />
        <span className="min-w-0 flex-1 break-all">{f.archivo.name}</span>
        {f.importacion && <Link href={`/importar/${f.importacion}`} className="enlace" prefetch={false}>Revisar datos detectados</Link>}
        {procesado === f.id && <span role="status">Leyendo…</span>}
        {f.error && <span className="text-red-700">{f.error}</span>}
        {!ocupado && <button type="button" onClick={() => cambiar((actual) => actual.filter((a) => a.id !== f.id))}
          className="text-slate-600 underline" aria-label={`Quitar ${f.archivo.name} de esta lista`}>Quitar</button>}
      </li>)}
    </ul>}
    <button type="button" className={clasesBoton({ variante: "primario" })} disabled={ocupado || !lista.some((f) => !f.importacion)}
      onClick={() => analizar(lista)}>{ocupado ? "Analizando comprobantes…" : "Analizar comprobantes"}</button>
  </div>;
}
