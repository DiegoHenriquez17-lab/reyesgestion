"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { cortarPagina, REGISTROS_POR_PAGINA } from "@/lib/paginacion";
import { Paginador } from "./paginador";

function suscribirAncla(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Para secciones independientes con formularios o enlaces directos a un registro. */
export function FilasPaginadas({ filas, etiqueta, claseLista, anclas }: {
  filas: ReactNode[];
  etiqueta: string;
  claseLista?: string;
  anclas?: string[];
}) {
  const ancla = useSyncExternalStore(suscribirAncla, () => window.location.hash.slice(1), () => "");
  const [eleccion, setEleccion] = useState({ ancla: "", pagina: 1 });
  const indice = anclas?.indexOf(ancla) ?? -1;
  const paginaAnclada = indice < 0 ? 1 : Math.floor(indice / REGISTROS_POR_PAGINA) + 1;
  const pagina = eleccion.ancla === ancla ? eleccion.pagina : paginaAnclada;
  const { filas: visibles, rango } = cortarPagina(filas, String(pagina));

  useEffect(() => {
    if (indice >= 0 && pagina === paginaAnclada) document.getElementById(ancla)?.scrollIntoView();
  }, [ancla, indice, pagina, paginaAnclada]);

  return (
    <>
      <Paginador rango={rango} etiqueta={etiqueta} cambiarPagina={(n) => setEleccion({ ancla, pagina: n })} />
      <ul className={claseLista}>{visibles}</ul>
    </>
  );
}
