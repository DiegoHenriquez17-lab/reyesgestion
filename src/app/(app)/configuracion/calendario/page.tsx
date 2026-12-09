import { requerirUsuario } from "@/server/auth/sesion";
import { leerConfig } from "@/server/configuracion";
import { EncabezadoPagina, Tarjeta } from "@/components/ui/basicos";
import { calendarioATexto, leerDiasSinClases } from "@/lib/calendario";
import { FormularioCalendario } from "./formulario";

export const metadata = { title: "Calendario escolar" };

export default async function PaginaCalendario() {
  await requerirUsuario(["admin"]);
  const lista = leerDiasSinClases(await leerConfig("calendario.dias_sin_clases"));
  return (
    <>
      <EncabezadoPagina
        titulo="Calendario escolar"
        volver={{ href: "/configuracion", texto: "Configuración" }}
        descripcion="Días de lunes a viernes sin clases. Las listas de asistencia de los buses los muestran en gris y sin casillas; las semanas completas sin clases no se imprimen."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Tarjeta titulo="Días sin clases" className="lg:col-span-2">
          <FormularioCalendario texto={calendarioATexto(lista)} />
        </Tarjeta>
        <Tarjeta titulo="Cómo escribirlo">
          <div className="space-y-3 text-sm text-slate-700">
            <p>Una línea por día o rango:</p>
            <pre className="overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs">{"2027-05-21 | feriado | Glorias Navales\n2027-07-05 al 2027-07-16 | vacaciones | Vacaciones de invierno\n2027-04-15 | sin clases | Jornada de reflexión"}</pre>
            <p>Tipos: <b>feriado</b>, <b>vacaciones</b> o <b>sin clases</b>. Las líneas que empiezan con # se ignoran.</p>
            <p>Precargado con los feriados legales 2027, el feriado de Chillán del 20 de agosto y el calendario Mineduc 2027 de Ñuble (clases desde el 3 de marzo; invierno del 5 al 16 de julio; regreso el 21). Revísalo si el colegio tiene días propios.</p>
          </div>
        </Tarjeta>
      </div>
    </>
  );
}
