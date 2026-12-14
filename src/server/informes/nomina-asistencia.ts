import { jsPDF } from "jspdf";
import autoTable, { type CellInput, type RowInput } from "jspdf-autotable";
import type { Informe } from "@/lib/informe";
import { formatearFecha } from "@/lib/formato";
import { semanaDeAsistencia } from "@/lib/fechas";
import { describirDiaSinClases, diaCorto, TIPO_DIA_SIN_CLASES, type DiaAsistencia } from "@/lib/calendario";

type Nomina = Informe & { numeroBus: string; conductor: string | null; dias: DiaAsistencia[] };
const azul = "#17397C";
const verde = "#087432";
const grisCabecera = "#8A94A6";
const grisDia = "#E2E5EA";

/** Una página (o más, si la nómina es larga) por cada semana de lunes a viernes. */
export function pdfNomina(nomina: Nomina, fecha: string, logo?: Uint8Array) {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
  const filas = nomina.secciones[0].filas;
  const semanas = new Map<string, DiaAsistencia[]>();
  for (const dia of nomina.dias) {
    const lunes = semanaDeAsistencia(dia.fecha).inicio;
    if (!semanas.has(lunes)) semanas.set(lunes, []);
    semanas.get(lunes)!.push(dia);
  }
  const lugarFecha = (process.env.APP_CIUDAD ? process.env.APP_CIUDAD.toUpperCase()+", " : process.env.APP_EMPRESA ? "" : "CHILLÁN, ") + formatearFecha(fecha);
  const centro = doc.internal.pageSize.getWidth() / 2;
  const margen = 32;
  const ancho = centro * 2 - 2 * margen;
  const conductor = "Conductor: " + (nomina.conductor || "________________________");
  doc.setFont("helvetica", "normal").setFontSize(14);
  const lineasConductor: string[] = doc.splitTextToSize(conductor, ancho - 148);
  const cuartoMedio = (curso: unknown) => /^(?:4(?:to|[.°ºo]+)?|cuarto|iv)\s*(?:año\s*)?medi[oa]/i.test(String(curso).trim());
  const generales = filas.filter((f) => !cuartoMedio(f.curso));
  const especiales = filas.filter((f) => cuartoMedio(f.curso));
  let primera = true;
  for (const bloque of semanas.values()) {
    if (!primera) doc.addPage();
    primera = false;
    const rango = formatearFecha(bloque[0].fecha) + " al " + formatearFecha(bloque[bloque.length - 1].fecha);
    // Índices de columna (0 = N.º, 1 = nombre, 2 = curso) de los días sin clases.
    const columnasSinClases = new Set(bloque.flatMap((d, i) => (d.sinClases ? [i + 3] : [])));
    const leyenda = bloque.filter((d) => d.sinClases).map(describirDiaSinClases).join("   ·   ");
    doc.setFont("helvetica", "italic").setFontSize(12);
    const lineasLeyenda: string[] = leyenda ? doc.splitTextToSize("Sin clases: " + leyenda, ancho - 148) : [];
    const yLeyenda = 84 + 17 * lineasConductor.length;
    const inicioTabla = Math.max(108, yLeyenda + 15 * lineasLeyenda.length + (lineasLeyenda.length ? 8 : 0));
    const textosDias = bloque.map((d) => `${diaCorto(d.fecha)} ${Number(d.fecha.slice(8))}`);
    const cabecera = (fondo: string): CellInput[] => {
      const estilo = { fillColor: fondo, textColor: "#FFFFFF", fontStyle: "bold" as const, fontSize: 14 };
      return [
        ...["N.º", "APELLIDOS Y NOMBRES", "CURSO"].map((content) => ({ content, styles: estilo })),
        ...bloque.map((d, i) => d.sinClases
          ? { content: `${textosDias[i]}\n${TIPO_DIA_SIN_CLASES[d.sinClases.tipo].toUpperCase()}`, styles: { ...estilo, fillColor: grisCabecera, fontSize: 11 } }
          : { content: textosDias[i], styles: { ...estilo, fontSize: 13 } }),
      ];
    };
    const imprimirFila = (f: (typeof filas)[number], indice: number): CellInput[] => [
      String(indice + 1), String(f.alumno).toUpperCase(), String(f.curso || "—").toUpperCase(),
      ...bloque.map((d) => (d.sinClases ? { content: "", styles: { fillColor: grisDia } } : "")),
    ];
    const body: RowInput[] = generales.map(imprimirFila);
    if (especiales.length) {
      body.push([{ content: "APARTADO ESPECIAL – ALUMNOS DE 4.º MEDIO", colSpan: 3 + bloque.length,
        styles: { halign: "left", fontStyle: "bold", fillColor: [229, 242, 231], textColor: verde, minCellHeight: 24, fontSize: 13 } }]);
      body.push(cabecera(verde));
      body.push(...especiales.map(imprimirFila));
    }
    autoTable(doc, {
      startY: inicioTabla, margin: { top: inicioTabla, bottom: 39, left: margen, right: margen }, tableWidth: ancho,
      rowPageBreak: "avoid",
      head: [cabecera(azul)],
      body,
      theme: "grid", styles: { font: "helvetica", fontSize: 14, minCellHeight: 28, cellPadding: 4, lineWidth: 0.6,
        lineColor: "#6F8FC4", textColor: "#000000", valign: "middle", halign: "center", overflow: "linebreak" },
      headStyles: { textColor: "#FFFFFF", fontStyle: "bold", fontSize: 14 },
      alternateRowStyles: { fillColor: "#EBF1F9" },
      columnStyles: { 0: { cellWidth: 34, fontStyle: "bold" }, 1: { cellWidth: 318, halign: "left" }, 2: { cellWidth: 90, fontSize: 12 } },
      willDrawPage: () => {
        if (logo) doc.addImage(logo, "JPEG", 625, 25, 132, 54);
        doc.setFont("helvetica", "normal").setFontSize(10).setTextColor("#444444").text(lugarFecha, margen, 33);
        doc.setFont("helvetica", "bold").setFontSize(20).setTextColor(azul).text("Nómina de asistencia · Bus " + nomina.numeroBus, margen, 54);
        doc.setFontSize(15).text(rango, margen, 74);
        doc.setFont("helvetica", "normal").setFontSize(14).setTextColor("#000000").text(lineasConductor, margen, 93);
        if (lineasLeyenda.length) doc.setFont("helvetica", "italic").setFontSize(12).setTextColor("#333333").text(lineasLeyenda, margen, yLeyenda + 6);
      },
      didDrawCell: ({ section, column, cell }) => {
        if (section === "body" && column.index >= 3 && !columnasSinClases.has(column.index) && cell.text.join("") === "" && cell.colSpan === 1)
          doc.setDrawColor("#1F3A6B").setLineWidth(1.2).rect(cell.x + (cell.width - 15) / 2, cell.y + (cell.height - 15) / 2, 15, 15);
      },
      didDrawPage: () => {
        doc.setTextColor(verde).setFont("helvetica", "bold").setFontSize(10).text(nomina.empresa, margen, 585);
        doc.text("Página " + doc.getNumberOfPages(), ancho + margen, 585, { align: "right" });
        if (!filas.length) doc.setTextColor(azul).setFontSize(10).text("Sin alumnos vigentes para este bus en el período.", margen + 4, inicioTabla + 49);
      },
    });
  }
  return Buffer.from(doc.output("arraybuffer"));
}
