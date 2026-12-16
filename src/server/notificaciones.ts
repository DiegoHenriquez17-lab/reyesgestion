import "server-only";
import { leerConfig } from "@/server/configuracion";
import { correoHabilitado, correoInternoPorDefecto, enviarCorreo } from "@/server/correo";
import { entorno } from "@/server/entorno";
import { obtenerFichaAlumno } from "@/server/modulos/alumnos";
import { ESTADO_ALUMNO_ETIQUETA } from "@/lib/constantes";
import { formatearFecha, formatearFechaHora, formatearPesos, nombreCompleto } from "@/lib/formato";
import { formatearRut } from "@/lib/rut";

const AZUL = "#10439C";
const VERDE = "#3F8A1F";

const escapar = (t: string) => t.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** Origen público para enlaces e imágenes del correo (en Render lo entrega RENDER_EXTERNAL_URL). */
function origenPublico(origenSolicitud: string | null) {
  return (process.env.APP_URL_PUBLICA || process.env.RENDER_EXTERNAL_URL || origenSolicitud || "").replace(/\/$/, "");
}

/**
 * Aviso interno a la empresa cuando se registra un alumno a mano.
 * Nunca interrumpe el registro: si falla, solo queda en el log del servidor.
 */
export async function notificarAlumnoNuevo(alumnoId: number, registradoPor: string, origenSolicitud: string | null) {
  try {
    if (!correoHabilitado()) return;
    const destino = String(await leerConfig("notificaciones.correo_empresa") || "") || correoInternoPorDefecto();
    if (!destino) return;
    const ficha = await obtenerFichaAlumno(alumnoId);
    if (!ficha) return;
    const empresa = String(await leerConfig("empresa.nombre"));
    const { alumno: a } = ficha;
    const p = a.persona;
    const nombre = nombreCompleto(p);
    const origen = origenPublico(origenSolicitud);
    const enlace = origen ? `${origen}/alumnos/${alumnoId}` : null;

    const datos: [string, string | null][] = [
      ["RUT", p.rut ? formatearRut(p.rut) : null],
      ["Establecimiento", a.establecimiento],
      ["Curso", a.curso],
      ["Bus", a.bus ? `Bus ${a.bus.numero}${a.bus.patente ? ` · ${a.bus.patente}` : ""}` : null],
      ["Servicio", a.servicio?.nombre ?? null],
      ["Tarifa mensual", a.tarifaMensual == null ? null : formatearPesos(a.tarifaMensual)],
      ["Día de vencimiento", a.diaVencimiento == null ? null : String(a.diaVencimiento)],
      ["Fecha de ingreso", a.fechaIngreso ? formatearFecha(a.fechaIngreso) : null],
      ["Estado", ESTADO_ALUMNO_ETIQUETA[a.estado]],
      ["Domicilio", [p.direccion, p.comuna].filter(Boolean).join(", ") || null],
      ["Teléfono", p.telefono],
      ["Correo", p.email],
      ["Observaciones", a.observaciones],
    ];
    const filas = datos.filter((d): d is [string, string] => !!d[1]);
    const responsables = a.responsables.filter((r) => !r.persona.eliminadoEn).map((r) => ({
      rol: r.esTitular ? "Apoderado titular" : r.esApoderado ? "Apoderado" : "Responsable de pago",
      nombre: nombreCompleto(r.persona),
      detalle: [r.parentesco, r.persona.rut ? `RUT ${formatearRut(r.persona.rut)}` : null, r.persona.telefono, r.persona.email, r.esPagador ? "Paga" : null]
        .filter(Boolean).join(" · "),
    }));
    const cuando = formatearFechaHora(new Date(), entorno.APP_TIMEZONE);

    const filaHtml = ([k, v]: [string, string]) =>
      `<tr><td style="padding:7px 10px;border-bottom:1px solid #E5EAF2;color:#5B6472;font-size:13px;width:38%">${escapar(k)}</td><td style="padding:7px 10px;border-bottom:1px solid #E5EAF2;font-size:14px">${escapar(v)}</td></tr>`;
    const html = `<!DOCTYPE html><html lang="es"><body style="margin:0;background:#EEF2F7;font-family:Arial,Helvetica,sans-serif;color:#1F2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:20px 10px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#fff;border:1px solid #D9E1EC;border-radius:12px;overflow:hidden">
${origen ? `<tr><td align="center" style="padding:20px 20px 8px"><img src="${origen}/reyes-logo.png" width="200" alt="${escapar(empresa)}" style="display:block;width:200px;max-width:70%;height:auto;border:0"></td></tr>` : ""}
<tr><td style="height:5px;background:${AZUL}"></td></tr>
<tr><td style="padding:22px 26px 6px">
  <p style="margin:0 0 4px;font-size:12px;letter-spacing:.6px;color:${VERDE};font-weight:bold">NUEVO ALUMNO REGISTRADO</p>
  <h1 style="margin:0 0 6px;font-size:22px;color:${AZUL}">${escapar(nombre)}</h1>
  <p style="margin:0 0 16px;font-size:14px;color:#4B5563">Registrado por <b>${escapar(registradoPor)}</b> el ${escapar(cuando)}.</p>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:18px">${filas.map(filaHtml).join("")}</table>
  <p style="margin:0 0 8px;font-size:14px;font-weight:bold;color:${AZUL}">Apoderados y responsables</p>
  ${responsables.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:18px">${responsables.map((r) =>
        `<tr><td style="padding:7px 10px;border-bottom:1px solid #E5EAF2;font-size:14px"><b>${escapar(r.nombre)}</b> <span style="color:#5B6472">(${escapar(r.rol)})</span>${r.detalle ? `<br><span style="font-size:13px;color:#4B5563">${escapar(r.detalle)}</span>` : ""}</td></tr>`).join("")}</table>`
    : `<p style="margin:0 0 18px;font-size:14px;color:#B45309">Sin apoderado registrado todavía.</p>`}
  ${enlace ? `<p style="margin:0 0 22px"><a href="${enlace}" style="display:inline-block;background:${AZUL};color:#fff;text-decoration:none;font-weight:bold;padding:11px 18px;border-radius:8px">Abrir ficha en Reyes Gestión</a></p>` : ""}
</td></tr>
<tr><td align="center" style="background:${AZUL};padding:12px;color:#CDEBB8;font-size:12px;font-weight:bold;letter-spacing:.5px">ACORTANDO DISTANCIAS - ACERCANDO PERSONAS</td></tr>
</table>
<p style="font-size:11px;color:#8A94A3;margin:10px 0 0">Aviso automático de Reyes Gestión. Guarda este correo como respaldo del registro.</p>
</td></tr></table></body></html>`;

    const texto = [
      `NUEVO ALUMNO REGISTRADO: ${nombre}`,
      `Registrado por ${registradoPor} el ${cuando}.`, "",
      ...filas.map(([k, v]) => `${k}: ${v}`), "",
      "Apoderados y responsables:",
      ...(responsables.length ? responsables.map((r) => `- ${r.nombre} (${r.rol})${r.detalle ? ` · ${r.detalle}` : ""}`) : ["- Sin apoderado registrado todavía."]),
      ...(enlace ? ["", `Ficha: ${enlace}`] : []),
    ].join("\n");

    await enviarCorreo({
      destino, remitenteNombre: empresa, html, texto,
      asunto: `Nuevo alumno: ${nombre}${a.bus ? ` · Bus ${a.bus.numero}` : ""}`,
      solicitud: `alumno-nuevo-${alumnoId}`,
    });
  } catch (e) {
    console.error("No se pudo enviar el aviso de alumno nuevo.", { alumnoId, error: e instanceof Error ? e.message : e });
  }
}
