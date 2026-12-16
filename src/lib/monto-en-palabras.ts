/** Monto en pesos chilenos escrito en palabras: 30000 → "treinta mil pesos". */

const UNIDADES = [
  "cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez",
  "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte",
  "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve",
];
const DECENAS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const CENTENAS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];

/** 0 a 999 en palabras ("" para 0). */
function hastaMil(n: number): string {
  if (n === 0) return "";
  if (n === 100) return "cien";
  const c = Math.floor(n / 100);
  const resto = n % 100;
  let texto = "";
  if (resto < 30) texto = resto ? UNIDADES[resto] : "";
  else texto = DECENAS[Math.floor(resto / 10)] + (resto % 10 ? " y " + UNIDADES[resto % 10] : "");
  return [CENTENAS[c], texto].filter(Boolean).join(" ");
}

/** "uno" → "un" y "veintiuno" → "veintiún" delante de mil, millón o pesos. */
function apocopar(texto: string) {
  return texto.replace(/veintiuno$/, "veintiún").replace(/(^|\s)uno$/, "$1un");
}

export function montoEnPalabras(monto: number): string {
  if (!Number.isSafeInteger(monto) || monto < 0) return "";
  if (monto === 0) return "cero pesos";
  const millones = Math.floor(monto / 1_000_000);
  const miles = Math.floor((monto % 1_000_000) / 1000);
  const unidades = monto % 1000;
  const partes: string[] = [];
  if (millones) partes.push(millones === 1 ? "un millón" : `${apocopar(montoSinPesos(millones))} millones`);
  if (miles) partes.push(miles === 1 ? "mil" : `${apocopar(hastaMil(miles))} mil`);
  if (unidades) partes.push(apocopar(hastaMil(unidades)));
  const exactoEnMillones = millones > 0 && !miles && !unidades;
  return `${partes.join(" ")}${exactoEnMillones ? " de" : ""} ${monto === 1 ? "peso" : "pesos"}`;
}

/** Números grandes (para la cantidad de millones) sin la palabra "pesos". */
function montoSinPesos(n: number): string {
  const miles = Math.floor(n / 1000);
  const unidades = n % 1000;
  return [miles ? (miles === 1 ? "mil" : `${apocopar(hastaMil(miles))} mil`) : "", hastaMil(unidades)].filter(Boolean).join(" ");
}
