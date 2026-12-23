import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/server/db";
import { hoy, periodoActual } from "@/server/fechas";
import { esFechaIso, finDeMes, sumarMeses } from "@/lib/fechas";
import { MEDIOS_PAGO, MEDIO_PAGO_ETIQUETA } from "@/lib/constantes";
import { periodoDeReserva } from "@/lib/reservas";
import { listarReservasYObservaciones } from "@/server/informes/escolares";
import { estadoAlumnoEn } from "./alumnos";
import { entradasCaja } from "./caja";
import { resumenCupos } from "@/lib/cupos";

type Bus = { id: number; numero: string; capacidad: number | null; activo: boolean };
type Salida = {
  bus: number | null;
  id: number;
  fecha: string;
  monto: number;
  categoria: string;
  detalle: string;
  tipo: "gasto" | "mantencion" | "devolucion";
};

export async function datosGerencia(mes?: string, filtro?: number) {
  const corte = hoy();
  const inicio =
    mes && /^20\d{2}-\d{2}$/.test(mes) && esFechaIso(mes + "-01") && mes + "-01" <= corte
      ? mes + "-01"
      : periodoActual();
  const desde = sumarMeses(inicio, -5);
  const hasta = finDeMes(inicio) > corte ? corte : finDeMes(inicio);
  const temporada = Number(periodoDeReserva(corte).slice(0, 4));
  const [buses, alumnos, entradas, salidas, lista, [control]] = await Promise.all([
    db.execute<Bus>(
      sql`select id, numero, capacidad, activo from buses where eliminado_en is null order by length(numero), numero`,
    ),
    db.execute<{
      id: number;
      nombres: string;
      apellidos: string | null;
      bus: number | null;
      tarifa: number | null;
      responsable: boolean;
    }>(sql`
      select alumnos.id, p.nombres, p.apellidos, alumnos.bus_id bus, alumnos.tarifa_mensual tarifa, exists(
        select 1 from alumno_responsables r join personas p on p.id=r.persona_id and p.eliminado_en is null where r.alumno_id=alumnos.id
      ) responsable from alumnos join personas p on p.id=alumnos.persona_id
      where alumnos.eliminado_en is null and p.eliminado_en is null and ${estadoAlumnoEn(corte)}='activo'`),
    entradasCaja(desde, hasta),
    db.execute<Salida>(sql`
      select bus_id bus,id,fecha,monto,categoria,detalle,'gasto' tipo from gastos_bus where eliminado_en is null and fecha between ${desde} and ${hasta}
      union all select bus_id,id,fecha,costo,'Mantención',tarea,'mantencion' from mantenciones where fecha between ${desde} and ${hasta}
      union all select coalesce(p.bus_registro_id,a.bus_id),d.id,d.fecha_realizada,d.monto,'Devolución','Devolución realizada','devolucion'
        from devoluciones d left join pagos p on p.id=d.pago_id left join alumnos a on a.id=coalesce(d.alumno_id,p.alumno_id)
        where d.estado='realizada' and d.fecha_realizada between ${desde} and ${hasta} order by fecha desc, id desc`),
    listarReservasYObservaciones(temporada),
    db.execute<{ verificar: number; conciliar: number; futuras: number; devoluciones: number; licencias: number }>(sql`
      select count(*) filter (where estado_verificacion='por_verificar')::int verificar,
      count(*) filter (where estado_verificacion='verificado' and estado_conciliacion<>'conciliado' and fecha_pago<=${corte})::int conciliar,
      count(*) filter (where estado_verificacion='verificado' and fecha_pago>${corte})::int futuras,
      (select count(*)::int from devoluciones where estado='pendiente') devoluciones,
      (select count(*)::int from (select d.conductor_id from documentos_control d join conductores c on c.id=d.conductor_id
        where d.tipo='Licencia' and d.eliminado_en is null and c.activo group by d.conductor_id having max(d.fecha_vencimiento)<${corte}) l) licencias
      from pagos where anulado_en is null`),
  ]);
  const ids = new Set(buses.map((b) => b.id));
  const bus = filtro && ids.has(filtro) ? filtro : 0;
  const numero = buses.find((b) => b.id === bus)?.numero;
  const seleccion = ({ bus: id }: { bus: number | null }) => !bus || id === bus;
  const activos = alumnos.filter(seleccion);
  const enMes = ({ fecha }: { fecha: string }) => fecha >= inicio;
  const suma = (filas: { monto: number }[]) => filas.reduce((s, f) => s + f.monto, 0);
  const recibidos = entradas.filter(enMes);
  const egresos = salidas.filter(enMes);
  const detalle = egresos.filter(seleccion);
  const caja = recibidos.filter(seleccion);
  const cobrado = suma(caja);
  const medios = MEDIOS_PAGO.map(m => {
    const grupo = caja.filter(e => e.medio === m);
    return { medio: m, nombre: MEDIO_PAGO_ETIQUETA[m], n: grupo.length, monto: suma(grupo) };
  }).filter(m => m.n);
  const gasto = suma(detalle);
  const confirmadas = lista.filter((r) => r.reservaId && !r.observacionPendiente);
  const filas = [...buses, { id: 0, numero: "Sin asignar", activo: false, capacidad: null }]
    .map((b) => {
      const coincide = (f: { bus: number | null }) => (b.id ? f.bus === b.id : !f.bus || !ids.has(f.bus));
      const ingreso = suma(recibidos.filter(coincide));
      const costo = suma(egresos.filter(coincide));
      const n = alumnos.filter(coincide).length;
      const abonos = confirmadas.filter(r => coincide({bus: r.busId}));
      const cupos = resumenCupos(lista.filter(r => r.busId === b.id));
      return { ...b, ...cupos, n, ingreso, costo, saldo: ingreso - costo, reservas: abonos.length, reservado: abonos.reduce((s, r) => s + (r.pago ?? 0), 0) };
    })
    .filter((b) => (bus ? b.id === bus : b.activo || b.n || b.reservas || b.ingreso || b.costo))
    .sort((a, b) => b.saldo - a.saldo);
  const tendencia = Array.from({ length: 6 }, (_, i) => {
    const periodo = sumarMeses(desde, i);
    const coincide = (f: { fecha: string; bus: number | null }) =>
      seleccion(f) && f.fecha.slice(0, 7) === periodo.slice(0, 7);
    return { periodo, ingreso: suma(entradas.filter(coincide)), costo: suma(salidas.filter(coincide)) };
  });
  const reservas = lista.filter((r) => !bus || r.bus === numero);
  const delFiltro = confirmadas.filter(r => !bus || r.busId === bus);
  const revisar = reservas.filter((r) => !r.programada && r.observacionPendiente);
  const acuerdos = reservas.filter((r) => r.programada);
  return {
    inicio,
    hasta,
    corte,
    temporada,
    bus,
    numero,
    buses,
    filas,
    tendencia,
    detalle,
    cobrado,
    medios,
    gasto,
    saldo: cobrado - gasto,
    control,
    alumnos: activos.length,
    sinTarifa: activos.filter((a) => !a.tarifa),
    sinResponsable: activos.filter((a) => !a.responsable),
    confirmadas: delFiltro.length,
    reservado: delFiltro.reduce((s, r) => s + (r.pago ?? 0), 0),
    revisar,
    acuerdos,
    comprometido: acuerdos.reduce((s, r) => s + (r.montoAcuerdo ?? 0), 0),
    devoluciones: suma(detalle.filter((f) => f.tipo === "devolucion")),
    mantenciones: suma(detalle.filter((f) => f.tipo === "mantencion")),
  };
}
export type Gerencia = Awaited<ReturnType<typeof datosGerencia>>;
