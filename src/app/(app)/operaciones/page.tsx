import { FilasPaginadas } from "@/components/ui/filas-paginadas";
import Link from "next/link";
import { asc, isNull } from "drizzle-orm";
import { AccionConMotivo, BotonAccion } from "@/components/ui/acciones";
import { EncabezadoPagina, Insignia, Tarjeta } from "@/components/ui/basicos";
import { AreaTexto, BotonEnviar, Campo, Casilla, Formulario, Selector } from "@/components/ui/formularios";
import { LecturaAdjunto } from "@/components/ui/lectura-adjunto";
import { formatearFecha, formatearPesos, nombreCompleto } from "@/lib/formato";
import { CAMPOS_COMUNES_PLANTILLA, CAMPOS_COTIZACION, ESTADO_OPERACION_ETIQUETA, ESTADOS_COTIZACION, ESTADOS_VIAJE, PLANTILLAS_OPERACION, type TipoPlantillaOperacion } from "@/lib/operaciones";
import { requerirUsuario } from "@/server/auth/sesion";
import { db } from "@/server/db";
import { personas } from "@/server/db/schema";
import { hoy } from "@/server/fechas";
import { iaHabilitada } from "@/server/entorno";
import { listarBuses, listarServicios } from "@/server/modulos/catalogos";
import { listarConductores } from "@/server/modulos/flota";
import { listarContratos, listarCotizaciones, listarViajes } from "@/server/modulos/operaciones";
import { listarAdjuntosOperacion, listarPlantillasOperacion } from "@/server/modulos/plantillas-operacion";
import { correoHabilitado } from "@/server/correo";
import { randomUUID } from "node:crypto";
import { accionAdjuntoOperacion, accionContrato, accionCotizacion, accionEnviarOperacion, accionLeerContrato, accionPlantillaOperacion, accionProgramarCotizacion, accionViaje } from "./acciones";

export const metadata = { title: "Operaciones" };

type Opcion = { valor: number; texto: string; activo?: boolean };
type Opciones = { clientes: Opcion[]; servicios: Opcion[]; buses: Opcion[]; conductores: Opcion[] };
type Cotizacion = Awaited<ReturnType<typeof listarCotizaciones>>[number]["cotizacion"];
type Viaje = Awaited<ReturnType<typeof listarViajes>>[number]["viaje"];
type Contrato = Awaited<ReturnType<typeof listarContratos>>[number]["contrato"];
const rejilla = "grid gap-3 sm:grid-cols-2";
const estados = (valores: readonly (keyof typeof ESTADO_OPERACION_ETIQUETA)[]) => valores.map((valor) => ({ valor, texto: ESTADO_OPERACION_ETIQUETA[valor] }));
const seleccionables = (opciones: Opcion[], actual?: number | null) => opciones.filter((o) => o.activo !== false || o.valor === actual);

function CamposBase({ opciones, anterior, detalle }: { opciones: Opciones; anterior?: Cotizacion | Viaje | Contrato; detalle: string }) {
  const vinculado = anterior && "cotizacionId" in anterior && anterior.cotizacionId;
  return <>
    {vinculado ? <><input type="hidden" name="clienteId" value={anterior.clienteId} /><input type="hidden" name="servicioId" value={anterior.servicioId} /></> : <div className={rejilla}>
      <Selector etiqueta="Cliente" nombre="clienteId" opciones={opciones.clientes} defaultValue={anterior?.clienteId ?? ""} vacio="Selecciona" required />
      <Selector etiqueta="Servicio" nombre="servicioId" opciones={seleccionables(opciones.servicios, anterior?.servicioId)} defaultValue={anterior?.servicioId ?? ""} vacio="Selecciona" required />
    </div>}
    <AreaTexto etiqueta={detalle} nombre="detalle" defaultValue={anterior?.detalle ?? ""} maxLength={6000} required />
    <Campo etiqueta="Monto (CLP)" nombre="monto" type="number" min={0} defaultValue={anterior?.monto ?? ""} required />
    {anterior && <Campo etiqueta="Motivo del cambio" nombre="motivo" required />}
  </>;
}

function FormularioCotizacion({ opciones, cotizacion, hoyLocal }: { opciones: Opciones; cotizacion?: Cotizacion; hoyLocal: string }) {
  return <Formulario accion={accionCotizacion.bind(null, cotizacion?.id ?? null)}>
    <CamposBase opciones={opciones} anterior={cotizacion} detalle="Descripción y condiciones" />
    <div className={rejilla}>
      <Campo etiqueta="Fecha de solicitud" nombre="fechaSolicitud" type="date" defaultValue={cotizacion?.fechaSolicitud ?? hoyLocal} required />
      <Campo etiqueta="Fecha del servicio" nombre="fechaServicio" type="date" defaultValue={cotizacion?.fechaServicio ?? ""} required />
    </div>
    <details className="rounded-lg border border-slate-200 p-3" open={cotizacion?.datosDocumento ? true : undefined}>
      <summary className="cursor-pointer text-sm font-semibold">Datos para la cotización imprimible</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {CAMPOS_COTIZACION.map(([clave, etiqueta]) => clave === "incluye" || clave === "observaciones"
          ? <AreaTexto key={clave} etiqueta={etiqueta} nombre={clave} defaultValue={cotizacion?.datosDocumento?.[clave] ?? ""} maxLength={800} />
          : <Campo key={clave} etiqueta={etiqueta} nombre={clave} defaultValue={cotizacion?.datosDocumento?.[clave] ?? ""} maxLength={800} />)}
      </div>
    </details>
    <Selector etiqueta="Estado" nombre="estado" opciones={estados(ESTADOS_COTIZACION)} defaultValue={cotizacion?.estado ?? "pendiente"} />
    <BotonEnviar>Guardar cotización</BotonEnviar>
  </Formulario>;
}

function FormularioViaje({ opciones, viaje }: { opciones: Opciones; viaje?: Viaje }) {
  return <Formulario accion={accionViaje.bind(null, viaje?.id ?? null)}>
    <CamposBase opciones={opciones} anterior={viaje} detalle="Recorrido y detalles" />
    <div className={rejilla}>
      <Campo etiqueta="Fecha del viaje" nombre="fecha" type="date" defaultValue={viaje?.fecha ?? ""} required />
      <Selector etiqueta="Estado" nombre="estado" opciones={estados(ESTADOS_VIAJE)} defaultValue={viaje?.estado ?? "programado"} />
      <Selector etiqueta="Bus" nombre="busId" opciones={seleccionables(opciones.buses, viaje?.busId)} defaultValue={viaje?.busId ?? ""} vacio="Por asignar" />
      <Selector etiqueta="Conductor" nombre="conductorId" opciones={seleccionables(opciones.conductores, viaje?.conductorId)} defaultValue={viaje?.conductorId ?? ""} vacio="Por asignar" />
    </div>
    <Casilla etiqueta="Documentación lista" nombre="documentacionLista" defaultChecked={viaje?.documentacionLista ?? false} />
    <BotonEnviar>Guardar viaje</BotonEnviar>
  </Formulario>;
}

function FormularioContrato({ opciones, contrato }: { opciones: Opciones; contrato?: Contrato }) {
  return <Formulario accion={accionContrato.bind(null, contrato?.id ?? null)}>
    <Campo etiqueta="Título" nombre="titulo" defaultValue={contrato?.titulo ?? ""} required />
    <CamposBase opciones={opciones} anterior={contrato} detalle="Condiciones y alcance" />
    <div className={rejilla}>
      <Campo etiqueta="Inicio" nombre="fechaInicio" type="date" defaultValue={contrato?.fechaInicio ?? ""} required />
      <Campo etiqueta="Vencimiento" nombre="fechaVencimiento" type="date" defaultValue={contrato?.fechaVencimiento ?? ""} required />
    </div>
    <LecturaAdjunto accion={iaHabilitada() ? accionLeerContrato : undefined} campos={[{ clave: "titulo", etiqueta: "Título" }, { clave: "cliente", etiqueta: "Cliente" },
      { clave: "fecha_inicio", etiqueta: "Inicio" }, { clave: "fecha_vencimiento", etiqueta: "Vencimiento" }, { clave: "monto", etiqueta: "Monto" }]} />
    <Casilla etiqueta="Contrato activo" nombre="activo" defaultChecked={contrato?.activo ?? true} />
    <BotonEnviar>Guardar contrato</BotonEnviar>
  </Formulario>;
}

function Edicion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return <details className="mt-2 rounded-lg border border-slate-200 p-3">
    <summary className="cursor-pointer text-sm font-semibold">{titulo}</summary>
    <div className="mt-3">{children}</div>
  </details>;
}

function EnlacesDocumento({ tipo, id, word }: { tipo: TipoPlantillaOperacion; id: number; word: boolean }) {
  const ruta = `/api/operaciones/${tipo}/${id}`;
  return <>
    <a href={`${ruta}?ver=1`} className="enlace" target="_blank" rel="noreferrer">Generar {PLANTILLAS_OPERACION[tipo].nombre.toLowerCase()} PDF</a>
    {word && <a href={`${ruta}?formato=docx`} className="enlace">Generar {PLANTILLAS_OPERACION[tipo].nombre.toLowerCase()} Word</a>}
    {tipo === "viaje" && <a href={`${ruta}?formato=xlsx`} className="enlace">Planilla Excel</a>}
  </>;
}

function EnviarDocumento({ tipo, id, email }: { tipo: "cotizacion" | "contrato"; id: number; email: string | null }) {
  return <AccionConMotivo accion={accionEnviarOperacion.bind(null, tipo, id, randomUUID())}
    texto="Enviar por correo" titulo={tipo === "cotizacion" ? "Enviar cotización PDF" : "Enviar borrador de contrato PDF"}
    textoConfirmar="Enviar PDF" requiereMotivo={false}>
    <Campo etiqueta="Correo del destinatario" nombre="destino" type="email" defaultValue={email ?? ""} maxLength={254} required />
  </AccionConMotivo>;
}

type Adjunto = Awaited<ReturnType<typeof listarAdjuntosOperacion>>[number];

function Adjuntos({ envios, editable, tipo, id }: { envios: Adjunto[]; editable: boolean; tipo: "cotizacion" | "viaje" | "contrato"; id: number }) {
  if (!editable && !envios.length) return null;
  return <Edicion titulo={`Archivos adjuntos${envios.length ? ` (${envios.length})` : ""}`}>
    <FilasPaginadas etiqueta="Páginas de archivos adjuntos" claseLista="space-y-2 pb-3" filas={envios.map((a) =>
      <li key={a.id}><a href={`/api/documentos/${a.id}`} className="enlace" target="_blank" rel="noreferrer">{a.nombre}</a></li>)} />
    {editable && <Formulario accion={accionAdjuntoOperacion.bind(null, tipo, id)}>
      <Campo etiqueta="Adjuntar Word, PDF, Excel o foto" nombre="archivo" type="file" accept=".docx,.pdf,.xlsx,.xlsm,.csv,image/*" required />
      <BotonEnviar tamano="sm" variante="secundario">Guardar adjunto</BotonEnviar>
    </Formulario>}
  </Edicion>;
}

export default async function PaginaOperaciones() {
  const usuario = await requerirUsuario();
  const editable = usuario.rol !== "consulta";
  const puedeEnviar = editable && correoHabilitado();
  const [cs, vs, contratos, clientes, servicios, buses, conductores, plantillas, adjuntos] = await Promise.all([
    listarCotizaciones(), listarViajes(), listarContratos(),
    editable ? db.select({ id: personas.id, nombres: personas.nombres, apellidos: personas.apellidos, rut: personas.rut }).from(personas)
      .where(isNull(personas.eliminadoEn)).orderBy(asc(personas.apellidos), asc(personas.nombres)) : [],
    listarServicios(), listarBuses(), listarConductores(), listarPlantillasOperacion(), listarAdjuntosOperacion(),
  ]);
  const word = new Set(plantillas.filter((p) => p.archivo).map((p) => p.tipo));
  const porOperacion = new Map<string, Adjunto[]>();
  for (const adjunto of adjuntos) {
    const clave = `${adjunto.entidadTipo}-${adjunto.entidadId}`;
    const grupo = porOperacion.get(clave);
    if (grupo) grupo.push(adjunto);
    else porOperacion.set(clave, [adjunto]);
  }
  const opciones = {
    clientes: clientes.map((p) => ({ valor: p.id, texto: `${nombreCompleto(p)}${p.rut ? ` · ${p.rut}` : ""}` })),
    servicios: servicios.map((s) => ({ valor: s.id, texto: s.nombre, activo: s.activo })),
    conductores: conductores.map(({ conductor: c, persona }) => ({ valor: c.id, texto: nombreCompleto(persona), activo: c.activo })),
    buses: buses.map(({ bus }) => ({ valor: bus.id, texto: `Bus ${bus.numero}`, activo: bus.activo })),
  };
  const hoyLocal = hoy();
  const puedeCrear = editable && opciones.clientes.length > 0 && opciones.servicios.some((s) => s.activo);
  return <div className="space-y-5">
    <EncabezadoPagina titulo="Operaciones" descripcion="Cotizaciones, viajes y contratos vinculados a clientes y servicios." />
    {usuario.rol === "admin" && !puedeEnviar && <p className="text-sm text-slate-600">Configura Brevo en Render para enviar cotizaciones y contratos por correo.</p>}
    <nav aria-label="Secciones de operaciones" className="flex flex-wrap gap-4 text-sm">
      <a href="#cotizaciones" className="enlace">Cotizaciones</a><a href="#viajes" className="enlace">Viajes</a><a href="#contratos" className="enlace">Contratos</a>
      {usuario.rol === "admin" && <a href="#plantillas" className="enlace">Plantillas</a>}
    </nav>
    {editable && !puedeCrear && <p className="text-sm text-slate-600">Para registrar una operación, crea el cliente en <Link href="/personas" className="enlace">Personas</Link> y un servicio activo en <Link href="/servicios" className="enlace">Servicios</Link>.</p>}
    <section id="cotizaciones" className="scroll-mt-20"><Tarjeta titulo="Cotizaciones">
      {puedeCrear && <Edicion titulo="Nueva cotización"><FormularioCotizacion opciones={opciones} hoyLocal={hoyLocal} /></Edicion>}
      {!cs.length && <p className="py-2 text-sm text-slate-600">Sin cotizaciones.</p>}
      <FilasPaginadas etiqueta="Páginas de cotizaciones" claseLista="divide-y divide-slate-100" anclas={cs.map(({ cotizacion }) => `cotizacion-${cotizacion.id}`)} filas={cs.map(({ cotizacion: c, cliente, servicio, viajeId }) => <li key={c.id} id={`cotizacion-${c.id}`} className="scroll-mt-20 space-y-2 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-2"><strong>#{c.id} · {servicio}</strong><span>{nombreCompleto(cliente)} · {formatearFecha(c.fechaServicio)} · {formatearPesos(c.monto)}</span><Insignia>{ESTADO_OPERACION_ETIQUETA[c.estado]}</Insignia></div>
        <p className="whitespace-pre-wrap">{c.detalle}</p>
        <div className="flex flex-wrap items-center gap-3"><EnlacesDocumento tipo="cotizacion" id={c.id} word={word.has("cotizacion")} />
          {viajeId && <a href={`#viaje-${viajeId}`} className="enlace">Ver viaje</a>}
          {!viajeId && editable && c.estado === "aceptada" && <BotonAccion accion={accionProgramarCotizacion.bind(null, c.id)} variante="secundario">Programar viaje</BotonAccion>}
        </div>
        {puedeEnviar && <EnviarDocumento tipo="cotizacion" id={c.id} email={cliente.email} />}
        <Adjuntos editable={editable} tipo="cotizacion" id={c.id} envios={porOperacion.get(`adjunto_cotizacion-${c.id}`) ?? []} />
        {editable && <Edicion titulo="Editar cotización"><FormularioCotizacion opciones={opciones} cotizacion={c} hoyLocal={hoyLocal} /></Edicion>}
      </li>)} />
    </Tarjeta></section>
    <section id="viajes" className="scroll-mt-20"><Tarjeta titulo="Viajes">
      {puedeCrear && <Edicion titulo="Nuevo viaje"><FormularioViaje opciones={opciones} /></Edicion>}
      {!vs.length && <p className="py-2 text-sm text-slate-600">Sin viajes.</p>}
      <FilasPaginadas etiqueta="Páginas de viajes" claseLista="divide-y divide-slate-100" anclas={vs.map(({ viaje }) => `viaje-${viaje.id}`)} filas={vs.map(({ viaje: v, cliente, servicio, bus }) => <li key={v.id} id={`viaje-${v.id}`} className="scroll-mt-20 space-y-2 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-2"><strong>{formatearFecha(v.fecha)} · {servicio}</strong><span>{nombreCompleto(cliente)} · {formatearPesos(v.monto)}</span><Insignia>{ESTADO_OPERACION_ETIQUETA[v.estado]}</Insignia></div>
        <p>{bus ? `Bus ${bus}` : "Bus por asignar"} · {opciones.conductores.find((c) => c.valor === v.conductorId)?.texto ?? "Conductor por asignar"} · {v.documentacionLista ? "Documentación lista" : "Documentación pendiente"}</p>
        <p className="whitespace-pre-wrap">{v.detalle}</p>
        <div className="flex flex-wrap gap-3">
          <EnlacesDocumento tipo="viaje" id={v.id} word={word.has("viaje")} />
          <EnlacesDocumento tipo="checklist" id={v.id} word={word.has("checklist")} />
        </div>
        <Adjuntos editable={editable} tipo="viaje" id={v.id} envios={porOperacion.get(`adjunto_viaje-${v.id}`) ?? []} />
        {editable && <Edicion titulo="Editar viaje"><FormularioViaje opciones={opciones} viaje={v} /></Edicion>}
      </li>)} />
    </Tarjeta></section>
    <section id="contratos" className="scroll-mt-20"><Tarjeta titulo="Contratos">
      {puedeCrear && <Edicion titulo="Nuevo contrato"><FormularioContrato opciones={opciones} /></Edicion>}
      {!contratos.length && <p className="py-2 text-sm text-slate-600">Sin contratos.</p>}
      <FilasPaginadas etiqueta="Páginas de contratos" claseLista="divide-y divide-slate-100" anclas={contratos.map(({ contrato }) => `contrato-${contrato.id}`)} filas={contratos.map(({ contrato: c, cliente, servicio }) => <li key={c.id} id={`contrato-${c.id}`} className="scroll-mt-20 space-y-2 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-2"><strong>{c.titulo}</strong><span>{nombreCompleto(cliente)} · {servicio} · {formatearPesos(c.monto)}</span><Insignia color={!c.activo ? "gris" : c.fechaVencimiento < hoyLocal ? "rojo" : "verde"}>{!c.activo ? "Inactivo" : c.fechaVencimiento < hoyLocal ? "Vencido" : "Activo"}</Insignia></div>
        <p>{formatearFecha(c.fechaInicio)} al {formatearFecha(c.fechaVencimiento)}</p>
        <div className="flex flex-wrap gap-3"><EnlacesDocumento tipo="contrato" id={c.id} word={word.has("contrato")} />
          {c.documentoId && <a href={`/api/documentos/${c.documentoId}`} target="_blank" className="enlace">Abrir adjunto</a>}
        </div>
        {puedeEnviar && <EnviarDocumento tipo="contrato" id={c.id} email={cliente.email} />}
        <Adjuntos editable={editable} tipo="contrato" id={c.id} envios={porOperacion.get(`adjunto_contrato-${c.id}`) ?? []} />
        {editable && <Edicion titulo="Editar contrato"><FormularioContrato opciones={opciones} contrato={c} /></Edicion>}
      </li>)} />
    </Tarjeta></section>
    {usuario.rol === "admin" && <section id="plantillas" className="scroll-mt-20"><Tarjeta titulo="Plantillas madre en Word">
      <p className="text-sm text-slate-600">Sube un .docx para cada documento. Escribe los campos entre llaves donde quieras insertar los datos. El Word generado conserva el diseño de la plantilla.</p>
      {plantillas.map(({ tipo, archivo }) => <Edicion key={tipo} titulo={PLANTILLAS_OPERACION[tipo].nombre}>
        {archivo && <p className="mb-3 text-sm">Plantilla activa <a href={`/api/documentos/${archivo.id}`} className="enlace">{archivo.nombre}</a></p>}
        <p className="mb-3 flex flex-wrap gap-1">{[...CAMPOS_COMUNES_PLANTILLA, ...PLANTILLAS_OPERACION[tipo].campos].map((c) =>
          <code key={c} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{`{${c}}`}</code>)}</p>
        <Formulario accion={accionPlantillaOperacion} reiniciar>
          <input type="hidden" name="tipo" value={tipo} />
          <Campo etiqueta={archivo ? "Reemplazar plantilla activa" : "Subir plantilla Word"} nombre="archivo" type="file" accept=".docx" required />
          <BotonEnviar tamano="sm">Guardar plantilla</BotonEnviar>
        </Formulario>
      </Edicion>)}
    </Tarjeta></section>}
  </div>;
}
