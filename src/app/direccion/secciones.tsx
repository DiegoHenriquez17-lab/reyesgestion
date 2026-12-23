import { Download, BusFront, FileText } from "lucide-react";
import { disponibilidad } from "@/lib/cupos";
import Link from "next/link";
import {
  choferes,
  vouchersDireccion,
  documentosDireccion,
  alumnosDireccion,
  flotaDireccion,
} from "@/server/modulos/direccion";
import type { Gerencia } from "@/server/modulos/gerencia";
import { CATALOGO_INFORMES } from "@/lib/informe";
import { CON_RENDICION } from "@/lib/rendicion";
import { MEDIOS_PAGO, MEDIO_PAGO_ETIQUETA } from "@/lib/constantes";
import { formatearPesos as pesos, formatearFecha as fecha } from "@/lib/formato";
import { periodoDeReserva } from "@/lib/reservas";
import { sumarDias } from "@/lib/fechas";
import { hoy } from "@/server/fechas";

type Docs = Awaited<ReturnType<typeof documentosDireccion>>[number][];
function Estado({ vence }: { vence: string | null }) {
  const actual = hoy();
  return (
    <span className={!vence || vence < actual ? "rgd-bad" : vence <= sumarDias(actual, 30) ? "rgd-warn" : "rgd-ok"}>
      {!vence ? "Sin fecha" : (vence < actual ? "Venció " : "Vence ") + fecha(vence)}
    </span>
  );
}
function Archivos({ docs }: { docs: Docs }) {
  return (
    <div>
      {docs.map((d) => (
        <div key={d.id} className="rgd-row">
          <div>
            <b>{d.tipo}</b>
            <br />
            <Estado vence={d.vence} />
          </div>
          {d.archivo ? (
            <a href={"/api/documentos/" + d.archivo + "?descargar=1"}>
              <Download size={15} />
              Archivo
            </a>
          ) : (
            <small>Sin adjunto</small>
          )}
        </div>
      ))}
    </div>
  );
}
function Exportar({ url }: { url: string }) {
  return (
    <div className="rgd-actions">
      <a href={url + "&formato=pdf"}>
        <Download size={15} /> PDF
      </a>
      <a href={url + "&formato=xlsx"}>Excel</a>
    </div>
  );
}
export async function Flota({ d, mes }: { d: Gerencia; mes: string }) {
  const [docs, buses, vouchers] = await Promise.all([
    documentosDireccion("bus", d.bus),
    flotaDireccion(),
    vouchersDireccion(d.bus, mes),
  ]);
  const adjuntos = docs.filter((x) => x.archivo).length;
  return (
    <>
      <section className="rgd-download">
        <div>
          <h2>{adjuntos} archivos adjuntos</h2>
          <p>
            Documentos de control sin archivar, incluidos los vencidos. El ZIP contiene un índice con el resultado de la
            descarga.
          </p>
        </div>
        {adjuntos > 0 && (
          <a className="rgd-primary" href={"/api/direccion/documentos?bus=" + d.bus}>
            <Download size={16} /> ZIP · {d.bus ? "Bus " + d.numero : "Toda la flota"}
          </a>
        )}
      </section>
      <section className="rgd-download">
        <div>
          <h2>{vouchers.length} vouchers del mes</h2>
          <p>Adjuntos de pagos sin anular, incluidos los que requieren revisión. Se agrupan por bus.</p>
        </div>
        {vouchers.length > 0 && (
          <a className="rgd-primary" href={`/api/direccion/vouchers?bus=${d.bus}&mes=${mes}`}>
            <Download size={16} />
            ZIP de vouchers
          </a>
        )}
      </section>
      <div className="rgd-cards">
        {buses
          .filter((b) => !d.bus || b.id === d.bus)
          .map((b) => {
            const files = docs.filter((x) => x.titular === b.id);
            const fila = d.filas.find((x) => x.id === b.id);
            return (
              <article key={b.id} className="rgd-panel">
                <div className="rgd-title">
                  <h2>
                    <BusFront size={20} /> Bus {b.numero}
                  </h2>
                  <span>{b.activo ? b.patente || "Activo" : "Inactivo"}</span>
                </div>
                <p>{b.conductor || "Sin conductor en la nómina"}</p>
                <div className="rgd-stats">
                  <div>
                    Alumnos<b>{fila?.n ?? 0}</b>
                  </div>
                  <div>
                    Reservas pagadas
                    <b>{fila?.reservas ?? 0}</b>
                  </div>
                  <div>
                    Saldo del mes<b>{pesos(fila?.saldo ?? 0)}</b>
                  </div>
                </div>
                <p><strong>Marzo {d.temporada} · {disponibilidad(fila?.ocupados ?? 0, b.capacidad)}</strong></p>
                <p>{fila?.acuerdos ?? 0} con fecha de pago · {fila?.revisar ?? 0} por revisar · {fila?.sinRegistro ?? 0} sin registro</p>
                <div className="rgd-links">
                  <Link prefetch={false} href={`/direccion?vista=resumen&bus=${b.id}&mes=${mes}`}>
                    Ver cifras
                  </Link>
                  <Link prefetch={false} href={`/direccion?vista=alumnos&bus=${b.id}&mes=${mes}`}>
                    Alumnos
                  </Link>
                  <a
                    href={`/api/informes/reservas?bus=${encodeURIComponent(b.numero)}&anio=${d.temporada}&formato=pdf`}
                  >
                    Reservas PDF
                  </a>
                  <a href={`/api/buses/${b.id}/asistencia?mes=${mes}&tipo=mes&formato=pdf`}>Asistencia mensual</a>
                  <a href={`/api/buses/${b.id}/asistencia?tipo=semana&formato=pdf`}>Esta semana</a>
                  {vouchers.some((v) => v.bus === b.id) && (
                    <a href={`/api/direccion/vouchers?bus=${b.id}&mes=${mes}`}>Vouchers del mes</a>
                  )}
                  {files.some((f) => f.archivo) && <a href={"/api/direccion/documentos?bus=" + b.id}>ZIP del bus</a>}
                </div>
                {files.length ? (
                  <details open={!!d.bus}>
                    <summary>Documentos ({files.length})</summary>
                    <Archivos docs={files} />
                  </details>
                ) : (
                  <p>Sin documentos de control.</p>
                )}
              </article>
            );
          })}
      </div>
    </>
  );
}
export async function Conductores() {
  const [lista, docs] = await Promise.all([choferes(), documentosDireccion("conductor")]);
  return (
    <>
      <section className="rgd-download">
        <h2>{lista.filter((c) => c.activo).length} conductores activos</h2>
        <Exportar url="/api/informes/conductores?directorio=1" />
      </section>
      <div className="rgd-cards">
        {lista.map((c) => {
          const archivos = docs.filter((d) => d.titular === c.id);
          return (
            <article className="rgd-panel" key={c.id}>
              <div className="rgd-title">
                <h2>{c.nombre}</h2>
                <span>{c.activo ? "Activo" : "Inactivo"}</span>
              </div>
              <p>Licencia {c.clase ?? "sin clase registrada"}</p>
              <Estado vence={c.licencia} />
              {!!archivos.length && (
                <details>
                  <summary>Documentos ({archivos.length})</summary>
                  <Archivos docs={archivos} />
                </details>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
export async function Alumnos({
  bus,
  periodo,
  q,
  pagina,
}: {
  bus: number;
  periodo: string;
  q: string;
  pagina: number;
}) {
  const lista = await alumnosDireccion(bus, q);
  const paginas = Math.max(1, Math.ceil(lista.length / 30));
  const n = Number.isInteger(pagina) ? Math.min(paginas, Math.max(1, pagina)) : 1;
  const qs = periodo + "&q=" + encodeURIComponent(q);
  const link = "/direccion?vista=alumnos&" + qs + "&pagina=";
  return (
    <article className="rgd-panel">
      <div className="rgd-title">
        <h2>{lista.length} alumnos</h2>
        <Exportar url={"/api/direccion/nomina?" + qs} />
      </div>
      <form className="rgd-search">
        <input type="hidden" name="vista" value="alumnos" />
        <input type="hidden" name="bus" value={bus} />
        <input type="hidden" name="mes" value={periodo.slice(4, 11)} />
        <input
          aria-label="Nombre"
          placeholder="Buscar por nombre o apellido"
          name="q"
          maxLength={80}
          defaultValue={q}
        />
        <button className="rgd-primary">Buscar</button>
      </form>
      {lista.slice((n - 1) * 30, n * 30).map((a) => (
        <div className="rgd-row" key={a.id}>
          <div>
            <b>{a.alumno}</b>
            <p>{[a.bus ? "Bus " + a.bus : "Sin bus", a.curso, a.colegio].filter(Boolean).join(" · ")}</p>
          </div>
          <span>{pesos(a.tarifa)}</span>
          <a href={`/api/alumnos/${a.id}/ficha`} target="_blank" rel="noreferrer">
            <FileText size={15} />
            Ficha
          </a>
        </div>
      ))}
      {!lista.length && <p>Sin alumnos para esta búsqueda.</p>}
      {paginas > 1 && (
        <div className="rgd-row">
          {n > 1 && <Link href={link + (n - 1)}>Anterior</Link>}Página {n} de {paginas}
          {n < paginas && <Link href={link + (n + 1)}>Siguiente</Link>}
        </div>
      )}
    </article>
  );
}
export function Informes({ bus, numero, mes }: { bus: number; numero?: string; mes: string }) {
  const anio = mes.slice(0, 4);
  const temporada = periodoDeReserva(hoy()).slice(0, 4);
  return (
    <>
      <section className="rgd-download">
        <div>
          <h2>Resumen ejecutivo</h2>
          <p>Flujo de caja y reservas · {numero ? "Bus " + numero : "Toda la flota"}</p>
        </div>
        <Exportar url={`/api/direccion/resumen?mes=${mes}&bus=${bus}`} />
      </section>
      <div className="rgd-cards">
        {CATALOGO_INFORMES.map((r) => {
          const cobra = CON_RENDICION.includes(r.codigo);
          const filtrable = cobra || r.codigo === "morosidad" || r.codigo === "recaudacion";
          return (
            <article key={r.codigo} className="rgd-panel">
              <div className="rgd-title">
                <h2>{r.nombre}</h2>
                <span>{filtrable && numero ? "Bus " + numero : "Empresa"}</span>
              </div>
              <p>{r.descripcion}</p>
              <form action={"/api/informes/" + r.codigo} className="rgd-report">
                {filtrable && numero && <input type="hidden" name="bus" value={numero} />}
                {r.parametro === "anio" && (
                  <label>
                    Año
                    <input
                      type="number"
                      min="2000"
                      max="2100"
                      name="anio"
                      required
                      defaultValue={r.codigo === "reservas" ? temporada : anio}
                    />
                  </label>
                )}
                {r.parametro === "periodo" && (
                  <label>
                    Mes
                    <input type="month" name="periodo" required defaultValue={mes} />
                  </label>
                )}
                {cobra && (
                  <label>
                    Medio
                    <select name="medio">
                      <option value="">Todos</option>
                      {MEDIOS_PAGO.map((m) => (
                        <option key={m} value={m}>
                          {MEDIO_PAGO_ETIQUETA[m]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {cobra && r.codigo !== "por_verificar" && (
                  <label>
                    Estado
                    <select name="estado">
                      <option value="">Todos</option>
                      <option value="confirmado">Confirmados</option>
                      <option value="pendiente">Por revisar</option>
                      {r.codigo === "reservas" && <option value="sin_registro">Sin reserva</option>}
                    </select>
                  </label>
                )}
                <div className="rgd-actions">
                  <button name="formato" value="pdf">
                    <Download size={15} />
                    PDF
                  </button>
                  <button name="formato" value="xlsx">
                    Excel
                  </button>
                </div>
              </form>
            </article>
          );
        })}
      </div>
    </>
  );
}
