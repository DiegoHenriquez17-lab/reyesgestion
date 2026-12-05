export const REGISTROS_POR_PAGINA = 30;

export type FiltrosPagina = Record<string, string | string[] | undefined>;

export function rangoPagina(total: number, solicitada: FiltrosPagina[string]) {
  const paginas = Math.max(1, Math.ceil(total / REGISTROS_POR_PAGINA));
  const numero = typeof solicitada === "string" && /^\d+$/.test(solicitada) ? Number(solicitada) : 1;
  const pagina = Math.min(paginas, Math.max(1, numero));
  const desde = (pagina - 1) * REGISTROS_POR_PAGINA;
  return { pagina, paginas, desde, hasta: Math.min(total, desde + REGISTROS_POR_PAGINA), total };
}

export type RangoPagina = ReturnType<typeof rangoPagina>;

export function cortarPagina<T>(filas: readonly T[], solicitada: FiltrosPagina[string]) {
  const rango = rangoPagina(filas.length, solicitada);
  return { filas: filas.slice(rango.desde, rango.hasta), rango };
}

export function enlacePagina(ruta: string, filtros: FiltrosPagina, pagina: number, parametro = "pagina", ancla?: string) {
  const query = new URLSearchParams();
  for (const [clave, valor] of Object.entries(filtros)) {
    if (clave === parametro || valor === undefined) continue;
    for (const entrada of typeof valor === "string" ? [valor] : valor) query.append(clave, entrada);
  }
  if (pagina > 1) query.set(parametro, String(pagina));
  return ruta + (query.size ? "?" + query : "") + (ancla ? "#" + ancla : "");
}
