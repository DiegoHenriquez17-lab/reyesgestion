import { notFound } from "next/navigation";
import { requerirUsuario } from "@/server/auth/sesion";
import { generarInforme } from "@/server/informes";
import { BotonEnlace, EncabezadoPagina } from "@/components/ui/basicos";
import { VistaInforme } from "@/components/informe-vista";
import { CATALOGO_INFORMES, type CodigoInforme } from "@/lib/informe";
import { listarBuses } from "@/server/modulos/catalogos";
import { hoy } from "@/server/fechas";
import { periodoDeReserva } from "@/lib/reservas";
import { CON_RENDICION, estadosRendicion, type FiltrosRendicion } from "@/lib/rendicion";
import { MEDIOS_PAGO, MEDIO_PAGO_ETIQUETA } from "@/lib/constantes";
import { aPeriodo } from "@/lib/fechas";

export default async function PaginaInforme({
  params,
  searchParams,
}: {
  params: Promise<{ codigo: string }>;
  searchParams: Promise<FiltrosRendicion & { periodo?: string; anio?: string; cierre?: string; pagina?: string }>;
}) {
  await requerirUsuario();
  const { codigo } = await params;
  const sp = await searchParams;
  const def = CATALOGO_INFORMES.find((i) => i.codigo === codigo);
  if (!def) notFound();
  const periodo = aPeriodo(sp.periodo) ?? hoy().slice(0, 7) + "-01";
  const anio = Number(sp.anio) || Number((codigo === "reservas" ? periodoDeReserva(hoy()) : hoy()).slice(0, 4));
  const soloBus = (codigo === "recaudacion" && sp.cierre !== "1") || codigo === "morosidad";
  const filtrar = soloBus || CON_RENDICION.includes(codigo);
  const [informe, flota] = await Promise.all([
    generarInforme(codigo as CodigoInforme, {
      periodo,
      anio,
      cierre: sp.cierre === "1",
      bus: sp.bus,
      medio: sp.medio,
      estado: sp.estado,
    }),
    filtrar ? listarBuses() : [],
  ]);
  const query = new URLSearchParams();
  if (def.parametro === "periodo") query.set("periodo", periodo.slice(0, 7));
  if (def.parametro === "anio") query.set("anio", String(anio));
  if (filtrar) for (const campo of ["bus", "medio", "estado"] as const) if (sp[campo]) query.set(campo, sp[campo]);
  if (sp.cierre === "1") query.set("cierre", "1");

  return (
    <>
      <EncabezadoPagina
        volver={{ href: "/informes", texto: "Informes" }}
        titulo={informe.titulo}
        descripcion={`${informe.subtitulo ? `${informe.subtitulo} · ` : ""}Generado ${informe.generadoEn}`}
        acciones={
          <>
            {!filtrar && def.parametro === "periodo" && (
              <form className="flex gap-2">
                <input type="month" name="periodo" defaultValue={(periodo ?? "").slice(0, 7)} className="campo" />
                <button className="rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold">Ver</button>
              </form>
            )}
            {!filtrar && def.parametro === "anio" && (
              <form className="flex gap-2">
                <input type="number" name="anio" defaultValue={anio ?? ""} placeholder="Año" className="campo w-24" />
                <button className="rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold">Ver</button>
              </form>
            )}
            <BotonEnlace
              href={`/api/informes/${codigo}?${query}&formato=pdf&ver=1`}
              variante="secundario"
              prefetch={false}
              target="_blank"
            >
              Ver PDF
            </BotonEnlace>
            <BotonEnlace href={`/api/informes/${codigo}?${query}&formato=pdf`} variante="secundario" prefetch={false}>
              Descargar PDF
            </BotonEnlace>
            <BotonEnlace href={`/api/informes/${codigo}?${query}&formato=xlsx`} variante="secundario" prefetch={false}>
              Descargar Excel
            </BotonEnlace>
          </>
        }
      />
      {filtrar && (
        <form key={query.toString()} className="tarjeta mb-5 flex flex-wrap items-end gap-3 p-4 print:hidden">
          {def.parametro === "anio" && (
            <label>
              <span className="etiqueta">Marzo de</span>
              <input
                className="campo w-28"
                type="number"
                name="anio"
                min={2000}
                max={2100}
                required
                defaultValue={anio}
              />
            </label>
          )}
          {def.parametro === "periodo" && (
            <label>
              <span className="etiqueta">
                {codigo === "comprobantes" ? "Mes de emisión" : soloBus ? "Mes de la cuota" : "Mes de pago"}
              </span>
              <input className="campo" type="month" name="periodo" required defaultValue={periodo.slice(0, 7)} />
            </label>
          )}
          <label>
            <span className="etiqueta">Bus</span>
            <select className="campo" name="bus" defaultValue={sp.bus || ""}>
              <option value="">Todos los buses</option>
              {flota.map(({ bus: b }) => (
                <option key={b.id} value={b.numero}>
                  Bus {b.numero}
                </option>
              ))}
            </select>
          </label>
          {!soloBus && (
            <label>
              <span className="etiqueta">Medio de pago</span>
              <select className="campo" name="medio" defaultValue={sp.medio || ""}>
                <option value="">Todos los medios</option>
                {MEDIOS_PAGO.map((m) => (
                  <option key={m} value={m}>
                    {MEDIO_PAGO_ETIQUETA[m]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!soloBus && codigo !== "por_verificar" && (
            <label>
              <span className="etiqueta">Estado</span>
              <select className="campo" name="estado" defaultValue={sp.estado || ""}>
                <option value="">Todos los estados</option>
                {Object.entries(estadosRendicion)
                  .filter(([k]) =>
                    k === "sin_registro"
                      ? codigo === "reservas"
                      : k !== "excluido" || !["reservas", "por_conciliar"].includes(codigo),
                  )
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <button className="rounded-lg bg-marca-700 px-5 py-2 font-semibold text-white">Ver informe</button>
          <p className="basis-full text-xs text-slate-600">
            {!soloBus && codigo !== "por_verificar" && "Para rendir efectivo, elige Efectivo y Confirmados. "}
            Pulsa Ver informe y luego Ver PDF para imprimir.
          </p>
        </form>
      )}
      <VistaInforme informe={informe} ruta={`/informes/${codigo}`} filtros={sp} />
    </>
  );
}
