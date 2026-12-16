import "server-only";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { DatosComprobante } from "@/server/db/schema";
import { formatearFecha, formatearPesos } from "@/lib/formato";
import { montoEnPalabras } from "@/lib/monto-en-palabras";

const AZUL = "#10439C";
const VERDE = "#76C442";
const VERDE_TEXTO = "#3F8A1F";
const GRIS = "#5B6472";
const ESLOGAN = "ACORTANDO DISTANCIAS - ACERCANDO PERSONAS";

type Comprobante = { numero: number; fechaEmision: string; pagoId: number; datos: DatosComprobante };
type Anulacion = { fecha: Date; motivo: string | null } | null;

/**
 * Comprobante de pago institucional en A4 vertical.
 * Se dibuja SOLO con los datos congelados al emitir; las filas sin dato registrado no se imprimen.
 */
export function pdfComprobantePago(c: Comprobante, logo: Uint8Array, anulacion: Anulacion = null): Buffer {
  const d = c.datos;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const ancho = doc.internal.pageSize.getWidth();
  const alto = doc.internal.pageSize.getHeight();
  const m = 18;
  const numero = String(c.numero).padStart(6, "0");
  doc.setProperties({ title: `Comprobante de pago N° ${numero}`, author: d.empresa, creator: "Reyes Gestión" });

  // ── Encabezado: logo + recuadro con número y fecha
  doc.addImage(logo, "JPEG", m - 2, 12, 64, 32);
  const cajaX = ancho - m - 70;
  doc.setDrawColor(AZUL).setLineWidth(0.6).roundedRect(cajaX, 14, 70, 28, 2, 2);
  doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(AZUL).text("COMPROBANTE DE PAGO", cajaX + 35, 21.5, { align: "center" });
  doc.setFontSize(20).text(`N° ${numero}`, cajaX + 35, 31, { align: "center" });
  doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(GRIS).text(`Fecha de emisión: ${formatearFecha(c.fechaEmision)}`, cajaX + 35, 38, { align: "center" });

  // Franja corporativa azul + verde
  doc.setFillColor(AZUL).rect(m, 48, ancho - 2 * m - 45, 1.6, "F");
  doc.setFillColor(VERDE).rect(ancho - m - 45, 48, 45, 1.6, "F");
  doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor("#1F2937").text(d.empresa.toUpperCase(), m, 56);
  if (d.rutEmpresa) doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(GRIS).text(`RUT ${d.rutEmpresa}`, m, 61);

  let y = 68;
  if (anulacion) {
    doc.setFillColor("#FDECEC").setDrawColor("#C62828").setLineWidth(0.4).roundedRect(m, y - 5, ancho - 2 * m, 10, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor("#B71C1C")
      .text(`PAGO ANULADO el ${formatearFecha(anulacion.fecha)}${anulacion.motivo ? ` · Motivo: ${anulacion.motivo}` : ""}`.slice(0, 120), m + 3, y + 1.3);
    y += 10;
  }

  // ── Datos del pago (solo los que están registrados)
  const filas: [string, string][] = [];
  const agregar = (etiqueta: string, valor: string | null | undefined) => { if (valor && valor.trim()) filas.push([etiqueta, valor.trim()]); };
  agregar("Apoderado o responsable del pago", d.responsable ? `${d.responsable.nombre}${d.responsable.rut ? ` · RUT ${d.responsable.rut}` : ""}` : null);
  agregar("Alumno", `${d.alumno.nombre}${d.alumno.rut ? ` · RUT ${d.alumno.rut}` : ""}`);
  agregar("Curso y establecimiento", [d.alumno.curso, d.alumno.establecimiento].filter(Boolean).join(" · "));
  agregar("Bus o servicio", [d.bus, d.servicio].filter(Boolean).join(" · "));
  agregar("Concepto del pago", d.concepto);
  agregar("Período", d.periodo);
  agregar("Fecha del pago", formatearFecha(d.fechaPago));
  const banco = d.banco?.trim() ? (/banco/i.test(d.banco) ? d.banco.trim() : `Banco ${d.banco.trim()}`) : null;
  agregar("Medio de pago", [d.medio, banco, d.numeroOperacion ? `Operación N° ${d.numeroOperacion}` : null].filter(Boolean).join(" · "));
  agregar("Observaciones", d.observaciones);

  doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(AZUL).text("DATOS DEL PAGO", m, y + 2);
  autoTable(doc, {
    startY: y + 4, margin: { left: m, right: m, top: 20, bottom: 32 }, theme: "plain",
    body: filas,
    styles: { font: "helvetica", fontSize: 10.5, cellPadding: { top: 2.1, bottom: 2.1, left: 3, right: 3 }, textColor: "#111827", lineColor: "#D7DEE9", lineWidth: { bottom: 0.25 } },
    columnStyles: { 0: { cellWidth: 58, fontStyle: "bold", textColor: GRIS, fontSize: 9.5 }, 1: { cellWidth: "auto" } },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // ── Detalle y total
  if (y + 30 > alto - 32) { doc.addPage(); y = 20; }
  doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(AZUL).text("DETALLE", m, y);
  autoTable(doc, {
    startY: y + 2, margin: { left: m, right: m, top: 20, bottom: 32 }, theme: "grid",
    head: [["Descripción", "Monto"]],
    body: d.detalle.map((l) => [l.descripcion, formatearPesos(l.monto)]),
    foot: [["TOTAL RECIBIDO", formatearPesos(d.monto)]], showFoot: "lastPage",
    styles: { font: "helvetica", fontSize: 10.5, cellPadding: 2.6, lineColor: "#C9D3E3", lineWidth: 0.25, textColor: "#111827" },
    headStyles: { fillColor: AZUL, textColor: "#FFFFFF", fontStyle: "bold" },
    footStyles: { fillColor: "#EEF5E9", textColor: VERDE_TEXTO, fontStyle: "bold" },
    columnStyles: { 1: { halign: "right", cellWidth: 42 } },
    didParseCell: ({ section, column, cell }) => { if (section !== "body" && column.index === 1) cell.styles.halign = "right"; },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;

  // ── Monto recibido destacado (si no cabe sobre el pie, pasa a la hoja siguiente)
  if (y + 22 > alto - 32) { doc.addPage(); y = 20; }
  doc.setFillColor("#F4FAF0").setDrawColor(VERDE).setLineWidth(0.7).roundedRect(m, y, ancho - 2 * m, 22, 2, 2, "FD");
  doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(VERDE_TEXTO).text("MONTO RECIBIDO", m + 5, y + 7);
  doc.setFontSize(20).setTextColor(AZUL).text(formatearPesos(d.monto), m + 5, y + 16.5);
  const palabras = `Son: ${montoEnPalabras(d.monto)}.`;
  doc.setFont("helvetica", "italic").setFontSize(10).setTextColor("#374151");
  doc.text(doc.splitTextToSize(palabras.charAt(0).toUpperCase() + palabras.slice(1), ancho - 2 * m - 75), ancho - m - 5, y + 9.5, { align: "right" });
  y += 22;

  // ── Firma de quien emite (en la parte baja; si no cabe, pasa a una segunda hoja)
  const centro = ancho / 2;
  const altoFirma = 11.5 + d.emisor.cargo.length * 4.6;
  const limiteFirma = alto - 28 - altoFirma;
  let yFirma = Math.max(y + 18, alto - 78);
  if (yFirma > limiteFirma) {
    if (y + 18 <= limiteFirma) yFirma = limiteFirma;
    else { doc.addPage(); yFirma = 70; }
  }
  doc.setDrawColor("#374151").setLineWidth(0.35).line(centro - 38, yFirma, centro + 38, yFirma);
  doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor("#111827").text(d.emisor.nombre.toUpperCase(), centro, yFirma + 5.5, { align: "center" });
  doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(GRIS);
  d.emisor.cargo.forEach((linea, i) => doc.text(linea, centro, yFirma + 10.5 + i * 4.6, { align: "center" }));
  doc.setFont("helvetica", "bold").setTextColor(AZUL).text(d.empresa.toUpperCase(), centro, yFirma + 10.5 + d.emisor.cargo.length * 4.6, { align: "center" });

  const hojas = doc.getNumberOfPages();
  for (let hoja = 1; hoja <= hojas; hoja++) {
    doc.setPage(hoja);
    pie();
  }

  // Pie con eslogan (en cada hoja) y marca de agua si el pago se anuló.
  function pie() {
    doc.setFillColor(AZUL).rect(m, alto - 24, ancho - 2 * m, 0.8, "F");
    doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(VERDE_TEXTO).text(ESLOGAN, centro, alto - 17.5, { align: "center" });
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor("#8A94A3")
      .text(`Comprobante N° ${numero} asociado al registro de pago #${c.pagoId}. Documento generado por Reyes Gestión con los datos registrados en el sistema.`, centro, alto - 12, { align: "center" });
    if (anulacion) marcaAnulado();
  }
  function marcaAnulado() {
    const gs = new (doc as unknown as { GState: new (o: object) => unknown }).GState({ opacity: 0.13 });
    (doc as unknown as { setGState: (g: unknown) => void }).setGState(gs);
    doc.setFont("helvetica", "bold").setFontSize(64).setTextColor("#C62828").text("PAGO ANULADO", centro, alto / 2 + 10, { align: "center", angle: 30 });
    (doc as unknown as { setGState: (g: unknown) => void }).setGState(new (doc as unknown as { GState: new (o: object) => unknown }).GState({ opacity: 1 }));
  }
  return Buffer.from(doc.output("arraybuffer"));
}
