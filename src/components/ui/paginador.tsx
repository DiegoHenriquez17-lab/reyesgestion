import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { enlacePagina, type FiltrosPagina, type RangoPagina } from "@/lib/paginacion";

const clase = "inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold text-slate-700 hover:border-marca-400 hover:text-marca-800 focus-visible:outline-2 focus-visible:outline-marca-700";
const vigente = "inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg bg-marca-700 px-2 text-sm font-semibold text-white";

export function Paginador({ rango, etiqueta, ...navegacion }: {
  rango: RangoPagina;
  etiqueta: string;
} & ({ ruta: string; filtros?: FiltrosPagina; parametro?: string; ancla?: string } | { cambiarPagina: (pagina: number) => void })) {
  const { pagina, paginas, desde, hasta, total } = rango;
  if (paginas < 2) return null;
  const indices = paginas <= 9
    ? Array.from({ length: paginas }, (_, i) => i + 1)
    : [...new Set([1, pagina - 1, pagina, pagina + 1, paginas].filter((n) => n >= 1 && n <= paginas))];

  function control(n: number, nombre: string, contenido: React.ReactNode) {
    if ("cambiarPagina" in navegacion) {
      return <button type="button" className={clase} aria-label={nombre} onClick={() => navegacion.cambiarPagina(n)}>{contenido}</button>;
    }
    return <Link href={enlacePagina(navegacion.ruta, navegacion.filtros ?? {}, n, navegacion.parametro, navegacion.ancla)}
      prefetch={false} scroll={!!navegacion.ancla} className={clase} aria-label={nombre}>
      {contenido}
    </Link>;
  }

  return (
    <nav aria-label={etiqueta} className="my-3 flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-slate-600" role="status">{desde + 1}–{hasta} de {total} registros</p>
      <ul className="flex flex-wrap items-center gap-1">
        {pagina > 1 && <li>{control(pagina - 1, "Página anterior", <ChevronLeft className="size-4" aria-hidden />)}</li>}
        {indices.map((n, i) => (
          <li key={n} className="flex items-center gap-1">
            {i > 0 && n - indices[i - 1] > 1 && <span aria-hidden className="px-1 text-slate-500">…</span>}
            {n === pagina ? <span className={vigente} aria-current="page" aria-label={`Página ${n}`}>{n}</span> : control(n, `Página ${n}`, n)}
          </li>
        ))}
        {pagina < paginas && <li>{control(pagina + 1, "Página siguiente", <ChevronRight className="size-4" aria-hidden />)}</li>}
      </ul>
    </nav>
  );
}
