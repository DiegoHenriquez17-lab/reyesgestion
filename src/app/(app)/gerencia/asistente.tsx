"use client";
import { useState, useTransition } from "react";
import { Printer, Sparkles } from "lucide-react";
import { clasesBoton } from "@/components/ui/basicos";
import { consultarPrioridades } from "./acciones";

export function Imprimir() {
  return (
    <button type="button" className={clasesBoton({ variante: "secundario" })} onClick={() => window.print()}>
      <Printer className="size-4" />
      Imprimir
    </button>
  );
}

export function Asistente({ mes, bus }: { mes: string; bus: number }) {
  const [respuesta, mostrar] = useState<Awaited<ReturnType<typeof consultarPrioridades>>>();
  const [ocupado, iniciar] = useTransition();
  return (
    <section className="rounded-xl border border-blue-200 bg-blue-50 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-bold">
            <Sparkles className="size-4 text-blue-700" />
            ¿Qué conviene revisar primero?
          </h2>
          <p className="mt-1 text-xs text-slate-600 print:hidden">
            Comparte solo categorías y cantidades con la IA configurada. También funciona con reglas locales.
          </p>
        </div>
        <button
          type="button"
          disabled={ocupado}
          className={clasesBoton() + " print:hidden"}
          onClick={() => iniciar(async () => mostrar(await consultarPrioridades(mes, bus)))}
        >
          {ocupado ? "Consultando…" : "Ordenar prioridades"}
        </button>
      </div>
      <div aria-live="polite">
        {respuesta &&
          (respuesta.ok && respuesta.datos ? (
            <>
              <p className="my-2 text-xs font-bold text-blue-800">{respuesta.datos.fuente}</p>
              <ol className="ml-5 list-decimal space-y-2 text-sm">
                {respuesta.datos.tareas.map((t) => (
                  <li key={t.clave}>
                    <a className="hover:underline" href={t.href}>
                      {t.texto} →
                    </a>
                  </li>
                ))}
              </ol>
              {!respuesta.datos.tareas.length && <p>Sin prioridades detectadas en estas categorías.</p>}
            </>
          ) : (
            <p>{!respuesta.ok && respuesta.error}</p>
          ))}
      </div>
    </section>
  );
}
