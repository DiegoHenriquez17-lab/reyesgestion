import { jsPDF } from "jspdf";
import autoTable, { type RowInput } from "jspdf-autotable";
import type { Informe } from "@/lib/informe";
import { formatearPeriodo } from "@/lib/formato";

type Nomina = Informe & { numeroBus: string; conductor: string | null; periodo: string };
const azul = "#17397C";
const verde = "#087432";

export function pdfNomina(nomina: Nomina, fecha: string, logo: Uint8Array) {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
  const filas = nomina.secciones[0].filas;
  const dias = nomina.columnas.slice(3).map(c => Number(c.titulo));
  const mes = formatearPeriodo(nomina.periodo).toUpperCase();
  const lugarFecha = "CHILLÁN, " + new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "UTC" })
    .format(new Date(fecha + "T12:00:00Z")).toUpperCase();
  const centro = 396;
  for (let i = 0; i < Math.max(1, dias.length); i += 5) {
    if (i > 0) doc.addPage();
    const bloque = dias.slice(i, i + 5);
    const diasTexto = bloque.map(dia => {
      const diaSemana = new Date(Date.UTC(Number(nomina.periodo.slice(0, 4)), Number(nomina.periodo.slice(5, 7)) - 1, dia)).getUTCDay();
      return ["Do", "Lu", "Ma", "Mi", "Ju", "Vi", "Sá"][diaSemana] + " " + dia;
    });
    const cabecera = ["N.º", "APELLIDOS Y NOMBRES", "CURSO", ...diasTexto];
    const cuartoMedio = (curso: unknown) => /^(?:4(?:to|[.°ºo]+)?|cuarto|iv)\s*(?:año\s*)?medi[oa]/i.test(String(curso).trim());
    const generales = filas.filter(f => !cuartoMedio(f.curso));
    const especiales = filas.filter(f => cuartoMedio(f.curso));
    const imprimirFila = (f: typeof filas[number], indice: number) =>
      [String(indice + 1), String(f.alumno).toUpperCase(), String(f.curso || "—").toUpperCase(), ...bloque.map(() => "")];
    const body: RowInput[] = generales.map(imprimirFila);
    if (especiales.length) {
      body.push([{ content: "APARTADO ESPECIAL – ALUMNOS DE 4.º MEDIO", colSpan: cabecera.length,
        styles: { halign: "left", fontStyle: "bold", fillColor: [229, 242, 231], textColor: verde, minCellHeight: 19 } }]);
      body.push(cabecera.map(content => ({ content, styles: { fillColor: verde, textColor: "#FFFFFF", fontStyle: "bold" } })));
      body.push(...especiales.map(imprimirFila));
    }
    autoTable(doc, {
      startY: 174, margin: { top: 174, bottom: 33, left: 56, right: 56 }, tableWidth: 680,
      head: [cabecera],
      body,
      theme: "grid", styles: { font: "helvetica", fontSize: 7.5, minCellHeight: 13, cellPadding: 2.2, lineWidth: 0.4,
        lineColor: "#9BB3DF", textColor: "#141A23", valign: "middle", halign: "center", overflow: "linebreak" },
      headStyles: { fillColor: azul, textColor: "#FFFFFF", fontStyle: "bold", fontSize: 7.3 },
      alternateRowStyles: { fillColor: "#EBF1F9" },
      columnStyles: { 0: { cellWidth: 28, fontStyle: "bold" }, 1: { cellWidth: 292, halign: "left" }, 2: { cellWidth: 90 } },
      willDrawPage: () => {
        doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(azul).text(lugarFecha, 41, 33);
        doc.addImage(logo, "JPEG", 558, 22, 182, 74);
        doc.setFontSize(17).text("NÓMINA DE ASISTENCIA – BUS " + nomina.numeroBus, centro, 116, { align: "center" });
        doc.setFontSize(10).setTextColor(verde).text("CONDUCTOR: " + (nomina.conductor?.toUpperCase() || "_______________________________"), centro, 134, { align: "center" });
        doc.setTextColor("#444444").setFont("helvetica", "italic").setFontSize(8).text(mes + "  |  Marque una casilla por cada día de asistencia", centro, 150, { align: "center" });
        doc.setTextColor(azul).setFont("helvetica", "bold").setFontSize(10).text("NÓMINA GENERAL – ALUMNOS VIGENTES", 33, 167);
      },
      didDrawCell: ({ section, column, cell }) => {
        if (section === "body" && column.index >= 3 && cell.text.join("") === "") doc.setDrawColor("#7894BD").setLineWidth(0.5).rect(cell.x + (cell.width - 4.5) / 2, cell.y + (cell.height - 4.5) / 2, 4.5, 4.5);
      },
      didDrawPage: () => {
        doc.setTextColor(verde).setFont("helvetica", "bold").setFontSize(7).text("TRANSPORTES Y TURISMO REYES  |  ACORTANDO DISTANCIAS – ACERCANDO PERSONAS", centro, 596, { align: "center" });
        if (!filas.length) doc.setTextColor(azul).setFontSize(10).text("Sin alumnos vigentes para este bus en el período.", 58, 210);
      },
    });
  }
  return Buffer.from(doc.output("arraybuffer"));
}
