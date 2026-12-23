import { cambiarClave } from "./acciones";
import { disponibilidad } from "@/lib/cupos";
import { BotonEnviar, Campo, Formulario } from "@/components/ui/formularios";
import Link from "next/link";
import {
  BarChart3,
  BusFront,
  LogOut,
  UserRoundCheck,
  GraduationCap,
  Files,
  ArrowLeft,
  ChevronRight,
  ArrowUpRight,
  Wallet,
  Banknote,
  ReceiptText,
  CalendarDays,
  Download,
  AlertTriangle,
  ShieldCheck,
} from "lucide-react";
import { requerirUsuario } from "@/server/auth/sesion";
import { accionCerrarSesion } from "../(auth)/acciones";
import { leerConfig } from "@/server/configuracion";
import { datosGerencia, type Gerencia } from "@/server/modulos/gerencia";
import { controlDireccion, flotaDireccion } from "@/server/modulos/direccion";
import { hoy } from "@/server/fechas";
import { esFechaIso } from "@/lib/fechas";
import { formatearPesos as pesos, formatearFecha as fecha, formatearPeriodo } from "@/lib/formato";
import { Alumnos, Conductores, Flota, Informes } from "./secciones";
import "./panel.css";
export const metadata = { title: "Panel ejecutivo" };
const menu = [
  ["resumen", "Resumen", BarChart3],
  ["flota", "Flota", BusFront],
  ["alumnos", "Alumnos", GraduationCap],
  ["conductores", "Choferes", UserRoundCheck],
  ["informes", "Informes", Files],
] as const;
type Params = { vista?: string; bus?: string; mes?: string; q?: string; pagina?: string };

export default async function Direccion({ searchParams }: { searchParams: Promise<Params> }) {
  const u = await requerirUsuario(["gerencia", "admin"]);
  const [sp, empresa] = await Promise.all([searchParams, leerConfig("empresa.nombre")]);
  const vista = menu.find(([v]) => v === sp.vista)?.[0] ?? "resumen";
  const corte = hoy();
  const mes =
    sp.mes && /^20\d\d-\d\d$/.test(sp.mes) && esFechaIso(sp.mes + "-01") && sp.mes <= corte.slice(0, 7)
      ? sp.mes
      : corte.slice(0, 7);
  const filtro = Number(sp.bus);
  const [d, c, flota] = await Promise.all([
    vista === "resumen" || vista === "flota" ? datosGerencia(mes, filtro) : null,
    vista === "resumen" ? controlDireccion() : null,
    vista === "resumen" || vista === "flota" || vista === "conductores" ? null : flotaDireccion(),
  ]);
  const buses = d?.buses ?? flota ?? [];
  const bus = buses.find((b) => b.id === filtro);
  const id = bus?.id ?? 0;
  const periodo = `mes=${mes}&bus=${id}`;
  return (
    <div className="rgd-shell">
      <header className="rgd-top">
        <div className="rgd-head">
          <Link className="rgd-brand" href="/direccion" prefetch={false}>
            <span>
              <BusFront size={23} />
            </span>
            <div>
              Reyes <b>Gestión</b>
              <small>Dirección</small>
            </div>
          </Link>
          <nav>
            {menu.map(([v, t, I]) => (
              <Link
                key={v}
                prefetch={false}
                href={`/direccion?vista=${v}&${periodo}`}
                aria-current={vista === v ? "page" : undefined}
              >
                <I size={17} />
                {t}
              </Link>
            ))}
          </nav>
          <div className="rgd-user">
            {u.rol === "admin" ? (
              <Link href="/gerencia">
                <ArrowLeft size={16} /> Volver
              </Link>
            ) : (
              <span>{u.nombre}</span>
            )}
            <form action={accionCerrarSesion}>
              <button aria-label="Cerrar sesión" title="Cerrar sesión">
                <LogOut size={19} />
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="rgd-main">
        <section className="rgd-tools">
          <div>
            <div className="rgd-over">{String(empresa)}</div>
            <h1>
              {
                {
                  resumen: "Resumen ejecutivo",
                  flota: "Flota y documentos",
                  alumnos: "Alumnos activos",
                  conductores: "Conductores",
                  informes: "Centro de informes",
                }[vista]
              }
            </h1>
            <p>
              {vista === "conductores" ? "Toda la empresa" : bus ? "Bus " + bus.numero : "Toda la flota"} ·{" "}
              {vista === "resumen" ? "Caja al " + fecha(d!.hasta) : "Consulta al " + fecha(corte)}
            </p>
          </div>
          {vista !== "conductores" && (
            <form key={periodo + vista}>
              <input type="hidden" name="vista" value={vista} />
              {vista === "alumnos" ? (
                <input type="hidden" name="mes" value={mes} />
              ) : (
                <label>
                  Mes
                  <input type="month" required name="mes" defaultValue={mes} min="2000-01" max={corte.slice(0, 7)} />
                </label>
              )}
              <label>
                Bus
                <select name="bus" defaultValue={id}>
                  <option value="0">Toda la flota</option>
                  {buses.map((b) => (
                    <option key={b.id} value={b.id}>
                      Bus {b.numero}
                    </option>
                  ))}
                </select>
              </label>
              <button className="rgd-primary">Aplicar</button>
            </form>
          )}
        </section>
        {vista === "resumen" && d && c && <Resumen d={d} c={c} periodo={periodo} />}
        {vista === "flota" && d && <Flota d={d} mes={mes} />}
        {vista === "alumnos" && (
          <Alumnos
            bus={id}
            periodo={periodo}
            q={String(sp.q ?? "")
              .trim()
              .slice(0, 80)}
            pagina={Number(sp.pagina)}
          />
        )}
        {vista === "conductores" && <Conductores />}
        {vista === "informes" && <Informes bus={id} numero={bus?.numero} mes={mes} />}
        {u.rol === "gerencia" && (
          <details className="rgd-panel">
            <summary>Cambiar mi contraseña</summary>
            <Formulario accion={cambiarClave}>
              <Campo
                etiqueta="Contraseña actual"
                nombre="actual"
                type="password"
                required
                autoComplete="current-password"
              />
              <Campo
                etiqueta="Nueva contraseña"
                nombre="nueva"
                type="password"
                minLength={10}
                maxLength={128}
                required
                autoComplete="new-password"
              />
              <Campo
                etiqueta="Repetir contraseña nueva"
                nombre="repite"
                type="password"
                required
                autoComplete="new-password"
              />
              <BotonEnviar>Guardar y volver a ingresar</BotonEnviar>
            </Formulario>
          </details>
        )}
        <footer>
          <ShieldCheck size={15} />
          Panel de consulta · Pesos chilenos · Hora de Chile
        </footer>
      </main>
    </div>
  );
}

function Resumen({ d, c, periodo }: { d: Gerencia; c: Awaited<ReturnType<typeof controlDireccion>>; periodo: string }) {
  const prev = d.tendencia.at(-2)!.ingreso;
  const rango = Math.max(...d.tendencia.flatMap((t) => [t.ingreso, t.costo]), 1);
  const colores = ["#285ad7", "#0d9f88", "#f1ae45", "#8655d7", "#dc5965", "#658395"];

  const arco = d.medios
    .map((m, i) => {
      const a = (d.medios.slice(0, i).reduce((s, g) => s + g.monto, 0) * 100) / d.cobrado;
      const base = a + (m.monto * 100) / d.cobrado;
      return `${colores[i]} ${a}% ${base}%`;
    })
    .join(",");
  const url = (vista: string) => `/direccion?vista=${vista}&${periodo}`;
  const download = `/api/direccion/resumen?${periodo}`;
  const info = [
    [
      "Cobros del mes",
      pesos(d.cobrado),
      prev ? "Mes anterior completo · " + pesos(prev) : "Dinero confirmado",
      Banknote,
    ],
    ["Salidas del mes", pesos(d.gasto), "Gastos y devoluciones", ReceiptText],
    ["Saldo de caja", pesos(d.saldo), "Cobros menos salidas", Wallet],
    [
      "Reservas · Marzo " + d.temporada,
      pesos(d.reservado),
      d.confirmadas + (d.confirmadas === 1 ? " reserva pagada" : " reservas pagadas"),
      CalendarDays,
    ],
  ] as const;
  const urgencias = [
    ["Documentos vencidos", c.vencidos, "documentos_vencidos"],
    ["Vencen en 60 días", c.proximos, "documentos_por_vencer"],
    ["Pagos por verificar", d.control.verificar, "por_verificar"],
    ["Pagos por conciliar", d.control.conciliar, "por_conciliar"],
  ] as const;
  return (
    <>
      <div className="rgd-metrics">
        {info.map(([titulo, valor, nota, I]) => (
          <article key={titulo}>
            <header>
              {titulo}
              <I size={19} />
            </header>
            <strong>{valor}</strong>
            <small>{nota}</small>
          </article>
        ))}
      </div>
      <section className="rgd-charts">
        <article className="rgd-panel">
          <div className="rgd-title">
            <h2>Movimiento de caja</h2>
            <span>6 meses</span>
          </div>
          <div className="rgd-legend">
            <i />
            Cobros
            <i style={{ background: "#e99451" }} />
            Salidas
          </div>
          <div className="rgd-graph">
            {d.tendencia.map((t) => (
              <div
                key={t.periodo}
                className="rgd-column"
                title={formatearPeriodo(t.periodo) + " · Cobros " + pesos(t.ingreso) + " · Salidas " + pesos(t.costo)}
              >
                <div>
                  <i style={{ height: (100 * t.ingreso) / rango + "%" }} />
                  <i style={{ height: (100 * t.costo) / rango + "%" }} />
                </div>
                <span>{formatearPeriodo(t.periodo).slice(0, 3)}</span>
              </div>
            ))}
          </div>
          <details>
            <summary>Ver montos por mes</summary>
            {d.tendencia.map((t) => (
              <div className="rgd-row" key={t.periodo}>
                <span>{formatearPeriodo(t.periodo)}</span>
                <b>
                  {pesos(t.ingreso)} / {pesos(t.costo)}
                </b>
              </div>
            ))}
          </details>
        </article>
        <article className="rgd-panel">
          <div className="rgd-title">
            <h2>Medios de pago</h2>
            <span>{formatearPeriodo(d.inicio)}</span>
          </div>
          <div className="rgd-distribution">
            <div className="rgd-ring" style={{ background: arco ? "conic-gradient(" + arco + ")" : "#e7edf5" }}>
              <div>
                <b>{d.medios.reduce((s, m) => s + m.n, 0)}</b>pagos
              </div>
            </div>
            <div>
              {!d.medios.length && <p>Sin cobros confirmados.</p>}
              {d.medios.map((m, i) => (
                <div className="rgd-method" key={m.medio}>
                  <i style={{ background: colores[i] }} />
                  <div>
                    {m.nombre}
                    <b>{pesos(m.monto)}</b>
                  </div>
                  <span>{Math.round((100 * m.monto) / d.cobrado)}%</span>
                </div>
              ))}
            </div>
          </div>
          <Link href={url("informes")} prefetch={false}>
            Descargar rendición <ArrowUpRight size={16} />
          </Link>
        </article>
      </section>
      <div className="rgd-quick">
        {(
          [
            ["Alumnos activos", d.alumnos, "alumnos"],
            ["Buses activos", d.buses.filter((b) => b.activo).length, "flota"],
            ["Choferes activos", c.conductores, "conductores"],
            ["Viajes programados", c.viajes, "informes"],
          ] as const
        ).map(([titulo, n, v], i) => (
          <Link
            key={titulo}
            href={i === 1 || i === 2 ? "/direccion?vista=" + v + "&mes=" + d.inicio.slice(0, 7) : url(v)}
            prefetch={false}
          >
            <b>{n}</b>
            {titulo}
            {i > 0 && d.bus ? " · Empresa" : ""}
            <ChevronRight size={17} />
          </Link>
        ))}
      </div>
      <section className="rgd-lower">
        <article className="rgd-panel">
          <div className="rgd-title">
            <h2>Cupos y reservas por bus</h2>
            <Link href={url("flota")} prefetch={false}>
              Ver flota →
            </Link>
          </div>
          <p>
            Marzo {d.temporada} · {d.acuerdos.length}{" "}
            {d.acuerdos.length === 1 ? "acuerdo pendiente" : "acuerdos pendientes"} ({pesos(d.comprometido)}) ·{" "}
            {d.revisar.length} por revisar
          </p>
          {d.filas
            .filter((b) => b.id || b.reservas)
            .sort((a, b) => b.ocupados - a.ocupados)
            .map((b) => (
              <div key={b.id} className="rgd-occupancy">
                {b.id ? (
                  <Link prefetch={false} href={`/direccion?vista=flota&bus=${b.id}&mes=${d.inicio.slice(0, 7)}`}>
                    Bus {b.numero}
                  </Link>
                ) : (
                  <span>{b.numero}</span>
                )}
                <div>
                  <div className="rgd-track">
                    <i
                      style={{
                        width: (b.capacidad ? Math.min(100, (100 * b.ocupados) / b.capacidad) : 0) + "%",
                        background: b.capacidad && b.ocupados >= b.capacidad ? "#d97706" : undefined,
                      }}
                    />
                  </div>
                  <small>
                    {b.id ? disponibilidad(b.ocupados, b.capacidad) : "Sin bus asignado"}
                    <br />{b.reservas} pagadas · {b.acuerdos} con fecha de pago
                  </small>
                </div>
                <b>{pesos(b.reservado)}</b>
              </div>
            ))}
          <p>Cada alumno asignado ocupa un cupo aunque pague después. Los montos incluyen solo reservas pagadas.</p>
        </article>
        <article className="rgd-panel">
          <div className="rgd-title">
            <h2>Por atender</h2>
            <AlertTriangle size={18} color="#bb6512" />
          </div>
          <p>Toda la empresa · Hoy</p>
          {urgencias.map(([t, n, k]) => (
            <a key={k} className="rgd-row" href={`/api/informes/${k}?formato=pdf`}>
              {t}
              <strong>{n}</strong>
              <Download size={15} />
            </a>
          ))}
          <div className="rgd-row">
            Cotizaciones pendientes<b>{c.cotizaciones}</b>
          </div>
          <div className="rgd-row">
            Contratos que vencen en 30 días<b>{c.contratos}</b>
          </div>
        </article>
      </section>
      <details className="rgd-panel">
        <summary>Desglose de salidas · {pesos(d.gasto)}</summary>
        <div className="rgd-row">
          Gastos operativos<b>{pesos(d.gasto - d.mantenciones - d.devoluciones)}</b>
        </div>
        <div className="rgd-row">
          Mantenciones<b>{pesos(d.mantenciones)}</b>
        </div>
        <div className="rgd-row">
          Devoluciones realizadas<b>{pesos(d.devoluciones)}</b>
        </div>
        <p>El saldo de caja depende de que se registren todos los gastos. Puede diferir de la utilidad contable.</p>
      </details>
      <section className="rgd-download">
        <div>
          <h2>Resumen ejecutivo</h2>
          <p>Saldo por bus, medios de pago y reservas. El saldo refleja los movimientos registrados.</p>
        </div>
        <div className="rgd-actions">
          <a href={download}>
            <Download size={16} /> PDF
          </a>
          <a href={download + "&formato=xlsx"}>Excel</a>
        </div>
      </section>
    </>
  );
}
