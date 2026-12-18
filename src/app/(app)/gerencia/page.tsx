import Link from "next/link";
import { sumarDias } from "@/lib/fechas";
import { randomUUID } from "node:crypto";
import { ArrowDownLeft, ArrowUpRight, BusFront, CalendarDays, ChevronRight, Plus, Wallet } from "lucide-react";
import { requerirUsuario } from "@/server/auth/sesion";
import { leerConfig } from "@/server/configuracion";
import { datosGerencia } from "@/server/modulos/gerencia";
import {
  formatearPesos as pesos,
  formatearPeriodo as periodo,
  formatearFecha as fecha,
  nombreCompleto,
} from "@/lib/formato";
import { Formulario, BotonEnviar } from "@/components/ui/formularios";
import { clasesBoton } from "@/components/ui/basicos";
import { anularGasto, guardarGasto } from "./acciones";
import { categorias } from "./categorias";
import { Asistente, Imprimir } from "./asistente";

type Filtros = { mes?: string; bus?: string; pagina?: string };

export default async function Gerencia({ searchParams }: { searchParams: Promise<Filtros> }) {
  await requerirUsuario(["admin"]);
  const q = await searchParams;
  const [d, empresa] = await Promise.all([datosGerencia(q.mes, Number(q.bus)), leerConfig("empresa.nombre")]);
  const mes = d.inicio.slice(0, 7);
  const url = (bus: number, pagina = 1) => `/gerencia?mes=${mes}&bus=${bus}&pagina=${pagina}`;
  const max = Math.max(1, ...d.tendencia.flatMap((t) => [t.ingreso, t.costo]));
  const paginas = Math.max(1, Math.ceil(d.detalle.length / 15));
  const pagina = Math.min(paginas, Math.max(1, Math.floor(Number(q.pagina) || 1)));
  const alertas = [
    ["Licencias vencidas", d.control.licencias, "/flota"],
    ["Pagos con fecha futura", d.control.futuras, "/pagos?verificacion=verificado&desde=" + sumarDias(d.corte, 1)],
    ["Por verificar", d.control.verificar, "/pagos?verificacion=por_verificar"],
    ["Por conciliar", d.control.conciliar, "/pagos?conciliacion=no_conciliado&hasta=" + d.corte],
    ["Devoluciones pendientes", d.control.devoluciones, "/devoluciones"],
  ] as const;
  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12 text-slate-900 print:space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-marca-700">{empresa}</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">Gerencia</h1>
          <p className="mt-1 text-sm text-slate-600">
            {periodo(d.inicio)} · {d.numero ? "Bus " + d.numero : "Toda la flota"} · Caja al {fecha(d.hasta)}
          </p>
        </div>
        <Link href="/direccion" prefetch={false} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white print:hidden">Ver panel ejecutivo →</Link>
        <form className="flex flex-wrap items-center gap-2 print:hidden">
          <input
            aria-label="Mes"
            className="campo w-auto"
            type="month"
            name="mes"
            min="2000-01"
            max={d.corte.slice(0, 7)}
            defaultValue={mes}
            required
          />
          <select aria-label="Bus" className="campo w-auto" name="bus" defaultValue={d.bus}>
            <option value="0">Toda la flota</option>
            {d.buses.map((b) => (
              <option key={b.id} value={b.id}>
                Bus {b.numero}
              </option>
            ))}
          </select>
          <button className={clasesBoton({})}>Consultar</button>
          <Imprimir />
        </form>
      </div>
      <section className="grid gap-3 sm:grid-cols-3">
        {[
          { titulo: "Saldo registrado", valor: d.saldo, icono: Wallet, nota: "Entradas menos salidas registradas" },
          {
            titulo: "Cobros verificados",
            valor: d.cobrado,
            icono: ArrowDownLeft,
            nota: "Incluye cobros sin conciliar",
          },
          {
            titulo: "Salidas registradas",
            valor: d.gasto,
            icono: ArrowUpRight,
            nota: pesos(d.mantenciones) + " en mantenciones",
          },
        ].map(({ titulo, valor, icono: Icono, nota }, i) => (
          <div
            key={titulo}
            className={
              i === 0
                ? "rounded-2xl bg-gradient-to-br from-slate-950 to-blue-900 p-5 text-white print:text-black"
                : "tarjeta p-5"
            }
          >
            <div className="flex items-center justify-between text-sm font-semibold">
              {titulo}
              <Icono className={"size-5 " + ["text-blue-200", "text-emerald-600", "text-orange-600"][i]} />
            </div>
            <p className="my-2 break-words text-3xl font-bold tracking-tight tabular-nums">{pesos(valor)}</p>
            <p className="text-xs opacity-80">{nota}</p>
          </div>
        ))}
      </section>
      <p className="text-xs leading-5 text-slate-600">
        La caja excluye pagos futuros, anulados y reservas en revisión. Considera los gastos ingresados, las
        mantenciones y las devoluciones realizadas ({pesos(d.devoluciones)}). La utilidad final depende de que se
        registren todos los costos.
      </p>
      <div className="grid gap-4 xl:grid-cols-[1.45fr_1fr]">
        <section className="tarjeta p-5">
          <div className="mb-5 flex flex-wrap justify-between gap-2">
            <h2 className="font-bold">Últimos seis meses</h2>
            <div className="flex gap-4 text-xs">
              <span className="text-blue-700">● Cobros</span>
              <span className="text-orange-700">● Salidas</span>
            </div>
          </div>
          <div className="space-y-3">
            {d.tendencia.map((t) => (
              <Link
                key={t.periodo}
                href={`/gerencia?mes=${t.periodo.slice(0, 7)}&bus=${d.bus}`}
                className="grid grid-cols-[4rem_1fr_auto] items-center gap-3 rounded text-xs hover:bg-blue-50"
              >
                <span className="font-semibold capitalize">
                  {periodo(t.periodo).slice(0, 3)} {t.periodo.slice(2, 4)}
                </span>
                <div className="space-y-1">
                  {[t.ingreso, t.costo].map((n, i) => (
                    <div key={i} className="h-2 rounded bg-slate-100">
                      <div
                        className={"h-full rounded " + (i ? "bg-orange-400" : "bg-blue-600")}
                        style={{ width: (100 * n) / max + "%" }}
                      />
                    </div>
                  ))}
                </div>
                <span className="min-w-20 text-right tabular-nums">
                  <b className="block text-blue-800">{pesos(t.ingreso)}</b>
                  <span className="text-orange-800">{pesos(t.costo)}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
        <section className="tarjeta p-5">
          <h2 className="flex items-center gap-2 font-bold">
            <CalendarDays className="size-4 text-blue-700" />
            Reservas de marzo {d.temporada}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Temporada completa al {fecha(d.corte)} · Incluidas en su mes de cobro
          </p>
          <p className="mt-5 text-3xl font-bold text-emerald-700">{pesos(d.reservado)}</p>
          <p className="mb-4 text-sm">
            {d.confirmadas} {d.confirmadas === 1 ? "reserva confirmada" : "reservas confirmadas"}
          </p>
          <p className="flex justify-between border-t border-slate-100 py-3 text-sm">
            <span>
              {d.acuerdos.length} {d.acuerdos.length === 1 ? "acuerdo" : "acuerdos"} por cobrar
            </span>
            <b>{pesos(d.comprometido)}</b>
          </p>
          <details className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
            <summary className="cursor-pointer font-semibold">
              {d.revisar.length} {d.revisar.length === 1 ? "reserva" : "reservas"} por revisar
            </summary>
            <div className="max-h-48 overflow-auto">
              {d.revisar.map((r) => (
                <Link key={r.id} className="block py-2 underline" href={`/alumnos/${r.id}`}>
                  {nombreCompleto(r)} · {r.fecha && r.fecha > d.corte ? "Fecha futura" : "Ver nota"}
                </Link>
              ))}
            </div>
          </details>
          <Link href={`/informes/reservas?anio=${d.temporada}&bus=${encodeURIComponent(d.numero??"")}`} className="enlace mt-4 inline-block text-sm">
            {d.numero?`Imprimir reservas del bus ${d.numero} →`:"Ver reservas de toda la flota →"}
          </Link>
        </section>
      </div>
      <section className="tarjeta overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 className="flex items-center gap-2 font-bold">
            <BusFront className="size-5 text-blue-700" />
            Resultado por bus
          </h2>
          <a href="#gastos" className={clasesBoton({ variante: "exito" }) + " print:hidden"}>
            <Plus className="size-4" />
            Registrar gasto
          </a>
        </div>
        <div className="overflow-x-auto">
          <table className="tabla whitespace-nowrap tabular-nums">
            <thead>
              <tr>
                {["Bus", "Alumnos hoy", "Asientos", `Reservas ${d.temporada}`, "Monto reservado", "Cobros", "Salidas", "Saldo"].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.filas.map((b) => (
                <tr key={b.id}>
                  <td>
                    {b.id ? (
                      <Link href={url(b.id)} className="enlace">
                        Bus {b.numero}
                      </Link>
                    ) : (
                      b.numero
                    )}
                  </td>
                  <td>
                    {b.id ? (
                      <Link className="enlace" href={`/alumnos?bus=${b.id}`}>
                        {b.n}
                      </Link>
                    ) : (
                      b.n
                    )}
                  </td>
                  <td>
                    {b.capacidad ?? "—"}{" "}
                    {b.capacidad && b.n > b.capacidad ? (
                      <span className="rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">Revisar turnos</span>
                    ) : null}
                  </td>
                  <td>
                    {b.id ? <Link className="enlace" href={`/informes/reservas?anio=${d.temporada}&bus=${encodeURIComponent(b.numero)}`}>{b.reservas}</Link> : b.reservas}
                    {b.capacidad && b.reservas >= b.capacidad ? <b className="ml-2 text-red-700">Sin cupos</b> : null}
                  </td>
                  <td>{pesos(b.reservado)}</td>
                  <td>{pesos(b.ingreso)}</td>
                  <td>{pesos(b.costo)}</td>
                  <td className={b.saldo < 0 ? "font-bold text-red-700" : "font-bold text-emerald-700"}>
                    {pesos(b.saldo)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="p-4 text-xs text-slate-500">
          Las reservas corresponden a toda la temporada y pueden estar incluidas en los cobros del mes. Los pagos antiguos se agrupan según el bus actual del alumno. Los nuevos conservan el bus del registro. Revisa
          los turnos antes de comparar alumnos con asientos.
        </p>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="tarjeta p-5">
          <h2 className="mb-2 font-bold">Pendientes de la empresa hoy</h2>
          {alertas.map(([texto, n, href]) => (
            <Link
              key={texto}
              href={href}
              className="flex items-center gap-3 border-b border-slate-100 py-2 text-sm hover:text-blue-700"
            >
              <span className="grow">{texto}</span>
              <b className={n ? "text-amber-800" : "text-slate-500"}>{n}</b>
              <ChevronRight className="size-4" />
            </Link>
          ))}
        </section>
        <section className="tarjeta p-5">
          <h2 className="mb-3 font-bold">Matrícula actual · {d.alumnos} alumnos</h2>
          {(
            [
              ["Sin tarifa positiva", d.sinTarifa],
              ["Sin apoderado", d.sinResponsable],
            ] as const
          ).map(([titulo, lista]) => (
            <details key={titulo} className="mb-2 rounded-lg bg-slate-50 p-3 text-sm">
              <summary className="cursor-pointer">
                {titulo} · {lista.length}
              </summary>
              <div className="mt-2 flex max-h-32 flex-wrap gap-3 overflow-auto">
                {lista.map((a) => (
                  <Link className="enlace" key={a.id} href={`/alumnos/${a.id}`}>
                    {nombreCompleto(a)}
                  </Link>
                ))}
              </div>
            </details>
          ))}
          <Link className="enlace text-sm" href="/pagos/comprobantes">
            Analizar comprobantes →
          </Link>
        </section>
      </div>
      <Asistente key={url(d.bus)} mes={mes} bus={d.bus} />
      <section id="gastos" className="tarjeta scroll-mt-24 p-5 print:hidden">
        <h2 className="font-bold">Registrar gasto</h2>
        <p className="my-2 text-sm text-slate-600">
          Las mantenciones de Control de flota ya se descuentan automáticamente.
        </p>
        <Formulario accion={guardarGasto} reiniciar>
          <input type="hidden" name="solicitud" value={randomUUID()} />
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label>
              Bus
              <select className="campo" name="busId" defaultValue={d.bus || ""} required>
                <option value="">Elegir bus</option>
                {d.buses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.numero}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Fecha
              <input
                className="campo"
                name="fecha"
                type="date"
                defaultValue={d.hasta}
                max={d.corte}
                min="2000-01-01"
                required
              />
            </label>
            <label>
              Categoría
              <select className="campo" name="categoria">
                {categorias.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Monto en pesos
              <input className="campo" name="monto" type="number" min="1" max="2147483647" required />
            </label>
            <label className="sm:col-span-2">
              Detalle
              <input
                className="campo"
                name="detalle"
                minLength={2}
                maxLength={200}
                placeholder="Ej. Carga de diésel, boleta 126"
                required
              />
            </label>
            <label>
              Motivo si el mes está cerrado
              <input className="campo" name="motivo" maxLength={300} />
            </label>
            <BotonEnviar className="self-end">Guardar gasto</BotonEnviar>
          </div>
        </Formulario>
      </section>
      <section className="tarjeta p-5 print:hidden">
        <h2 className="font-bold">
          Salidas de {periodo(d.inicio)} · {d.detalle.length}
        </h2>
        {d.detalle.length === 0 && (
          <p className="mt-2 text-sm text-slate-500">Sin salidas registradas para este filtro.</p>
        )}
        {d.detalle.slice((pagina - 1) * 15, pagina * 15).map((f) => (
          <div key={f.tipo + f.id} className="flex flex-wrap items-center gap-3 border-b border-slate-100 py-3 text-sm">
            <span>
              {fecha(f.fecha)} · Bus {d.buses.find((b) => b.id === f.bus)?.numero ?? "—"}
            </span>
            <span className="grow break-all">
              {f.categoria} · {f.detalle}
            </span>
            <b>{pesos(f.monto)}</b>
            {f.tipo === "gasto" ? (
              <details>
                <summary className="cursor-pointer text-red-700">Anular</summary>
                <Formulario accion={anularGasto}>
                  <input type="hidden" name="id" value={f.id} />
                  <input
                    className="campo"
                    name="motivo"
                    aria-label="Motivo de anulación"
                    placeholder="Motivo obligatorio"
                    minLength={5}
                    maxLength={300}
                    required
                  />
                  <BotonEnviar variante="peligro" tamano="sm">
                    Confirmar anulación
                  </BotonEnviar>
                </Formulario>
              </details>
            ) : (
              <Link className="enlace" href={f.tipo === "mantencion" ? "/flota" : "/devoluciones"}>
                Origen
              </Link>
            )}
          </div>
        ))}
        {paginas > 1 && (
          <div className="flex gap-3 pt-4">
            {pagina > 1 && <Link href={url(d.bus, pagina - 1)}>Anterior</Link>}
            {pagina} de {paginas}
            {pagina < paginas && <Link href={url(d.bus, pagina + 1)}>Siguiente</Link>}
          </div>
        )}
      </section>
    </div>
  );
}
