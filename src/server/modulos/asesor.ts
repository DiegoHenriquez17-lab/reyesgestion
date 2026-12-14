import "server-only";
import { entorno } from "@/server/entorno";
import { formatearPesos as pesos } from "@/lib/formato";
import type { Gerencia } from "./gerencia";

export function recomendaciones(d: Gerencia) {
  const c = d.control;
  const items = [
    {
      clave: "licencias",
      n: c.licencias,
      texto: `Licencias vencidas · ${c.licencias}. Revisar la vigencia antes de asignar viajes.`,
      href: "/flota",
    },
    {
      clave: "reservas",
      n: d.revisar.length,
      texto: `Reservas en revisión · ${d.revisar.length}. Comprobar las notas y fechas antes de sumarlas a la caja.`,
      href: "/informes/reservas",
    },
    {
      clave: "cobranza",
      n: c.verificar + c.conciliar,
      texto: `La empresa tiene ${c.verificar} pagos por verificar y ${c.conciliar} por conciliar. Contrastar con la cartola.`,
      href: "/pagos/revisar",
    },
    {
      clave: "gastos",
      n: d.cobrado > 0 && !d.gasto ? 1 : 0,
      texto: "Hay cobros sin salidas registradas. Completar combustible, peajes y personal para interpretar el saldo.",
      href: "#gastos",
    },
    {
      clave: "deficit",
      n: d.filas.filter((b) => b.saldo < 0).length,
      texto: `Revisar los costos de los buses que presentan más salidas que entradas este mes.`,
      href: "#gastos",
    },
    {
      clave: "tarifas",
      n: d.sinTarifa.length,
      texto: `Completar la tarifa de ${d.sinTarifa.length} alumnos antes de proyectar ingresos.`,
      href: "/alumnos",
    },
    {
      clave: "acuerdos",
      n: d.acuerdos.length,
      texto: `Dar seguimiento a ${d.acuerdos.length} acuerdos por ${pesos(d.comprometido)}. Aún están por cobrar.`,
      href: "/informes/reservas",
    },
  ];
  return items.filter((i) => i.n > 0);
}

export async function priorizar(d: Gerencia) {
  const tareas = recomendaciones(d);
  const local = { fuente: "Reglas locales", tareas: tareas.slice(0, 3) };
  if (tareas.length < 2) return local;
  // Solo códigos y recuentos agregados. El modelo no redacta cifras ni ejecuta acciones.
  const prompt =
    "Ordena tareas de transporte escolar por urgencia, prioriza seguridad y errores de caja. Responde JSON con una clave orden, lista de todos los códigos sin repetir. " +
    JSON.stringify(tareas.map((t) => ({ codigo: t.clave, cantidad: t.n })));
  for (const motor of entorno.AI_PROVEEDOR_PRINCIPAL === "groq" ? ["Groq", "Gemini"] : ["Gemini", "Groq"]) {
    const gemini = motor === "Gemini";
    const key = gemini ? entorno.GEMINI_API_KEY : entorno.GROQ_API_KEY;
    if (!key) continue;
    try {
      const res = await fetch(
        gemini
          ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(entorno.GEMINI_MODEL)}:generateContent`
          : "https://api.groq.com/openai/v1/chat/completions",
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(6500),
          headers: {
            "content-type": "application/json",
            [gemini ? "x-goog-api-key" : "Authorization"]: gemini ? key : "Bearer " + key,
          },
          body: JSON.stringify(
            gemini
              ? {
                  contents: [{ parts: [{ text: prompt }] }],
                  generationConfig: { responseMimeType: "application/json" },
                }
              : {
                  model: entorno.GROQ_MODEL,
                  messages: [{ role: "user", content: prompt }],
                  response_format: { type: "json_object" },
                  max_completion_tokens: 500,
                },
          ),
        },
      );
      if (!res.ok) continue;
      const data = await res.json();
      const { orden } = JSON.parse(
        gemini ? data.candidates[0].content.parts.at(-1).text : data.choices[0].message.content,
      );
      if (!Array.isArray(orden) || orden.length !== tareas.length || !tareas.every((t) => orden.includes(t.clave)))
        continue;
      return {
        fuente: motor,
        tareas: [...tareas]
          .sort(
            (a, b) =>
              Number(b.clave === "licencias") - Number(a.clave === "licencias") ||
              orden.indexOf(a.clave) - orden.indexOf(b.clave),
          )
          .slice(0, 3),
      };
    } catch {
      continue;
    }
  }
  return local;
}
