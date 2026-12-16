import "server-only";
import { z } from "zod";
import { ErrorNegocio } from "@/server/errores";

const correo = z.email().max(254);

function configuracionBrevo() {
  const clave = process.env.BREVO_API_KEY?.trim();
  const remitente = correo.safeParse(process.env.BREVO_FROM_EMAIL?.trim());
  const respondeA = process.env.BREVO_REPLY_TO_EMAIL?.trim();
  if (!clave || !remitente.success || (respondeA && !correo.safeParse(respondeA).success)) return null;
  return { clave, remitente: remitente.data, respondeA: respondeA || remitente.data };
}

export const correoHabilitado = () => configuracionBrevo() !== null;

/** Dirección donde la empresa recibe avisos internos: la configurada o, si no hay, la de respuesta de Brevo. */
export function correoInternoPorDefecto() {
  return configuracionBrevo()?.respondeA ?? null;
}

/** Envío simple con Brevo (sin adjuntos). Devuelve el identificador del mensaje. */
export async function enviarCorreo(datos: { destino: string; remitenteNombre: string; asunto: string; html: string; texto: string; solicitud?: string }) {
  const config = configuracionBrevo();
  if (!config) throw new ErrorNegocio("Configura el remitente y la clave de Brevo para enviar correos.");
  const destino = correo.safeParse(datos.destino.trim());
  if (!destino.success) throw new ErrorNegocio("El correo de destino no es válido.");
  const respuesta = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST", headers: { "api-key": config.clave, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: datos.remitenteNombre, email: config.remitente }, replyTo: { email: config.respondeA },
      to: [{ email: destino.data }], subject: datos.asunto, htmlContent: datos.html, textContent: datos.texto,
      ...(datos.solicitud ? { headers: { idempotencyKey: datos.solicitud } } : {}),
    }),
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12_000),
  });
  const cuerpo = await respuesta.json().catch(() => null) as { messageId?: string; message?: string } | null;
  if (!respuesta.ok || !cuerpo?.messageId) throw new Error(`Brevo respondió ${respuesta.status}: ${cuerpo?.message ?? "sin detalle"}`);
  return cuerpo.messageId;
}

export async function enviarCorreoDocumento(datos: {
  destino: string; empresa: string; asunto: string; mensaje: string;
  nombreArchivo: string; pdf: Buffer; solicitud: string;
}) {
  const config = configuracionBrevo();
  if (!config) throw new ErrorNegocio("Configura el remitente y la clave de Brevo para enviar correos.");
  const destino = correo.safeParse(datos.destino.trim());
  if (!destino.success) throw new ErrorNegocio("Escribe un correo de destino válido.");
  const textoSeguro = datos.mensaje.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const payload = {
    sender: { name: datos.empresa, email: config.remitente },
    replyTo: { email: config.respondeA },
    to: [{ email: destino.data }],
    subject: datos.asunto,
    textContent: datos.mensaje,
    htmlContent: `<html><body>${textoSeguro.split("\n\n").map((parrafo) => `<p>${parrafo.replaceAll("\n", "<br>")}</p>`).join("")}</body></html>`,
    attachment: [{ name: datos.nombreArchivo, content: datos.pdf.toString("base64") }],
    headers: { idempotencyKey: datos.solicitud },
  };
  let respuesta: Response;
  try {
    respuesta = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", headers: { "api-key": config.clave, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(payload), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new ErrorNegocio("No llegó la confirmación de Brevo. Revisa el historial de correo antes de volver a enviar.");
  }
  const datosBrevo = await respuesta.json().catch(() => null) as { code?: string; messageId?: string } | null;
  if (respuesta.status === 401 || respuesta.status === 403) throw new ErrorNegocio("Brevo rechazó la conexión. Revisa la clave y el remitente verificado.");
  if (respuesta.status === 429 || respuesta.status === 402) throw new ErrorNegocio("Brevo alcanzó un límite de envío. Revisa el cupo de la cuenta.");
  if (datosBrevo?.code === "duplicate_parameter") throw new ErrorNegocio("Brevo ya procesó esta solicitud. Revisa su historial de correo.");
  if (!respuesta.ok) throw new ErrorNegocio("Brevo rechazó el correo. Revisa el remitente y la dirección de destino.");
  if (!datosBrevo?.messageId) throw new ErrorNegocio("Brevo respondió sin un identificador. Revisa su historial antes de volver a enviar.");
  return datosBrevo.messageId;
}
