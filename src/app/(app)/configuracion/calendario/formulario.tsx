"use client";

import { AreaTexto, BotonEnviar, Formulario } from "@/components/ui/formularios";
import { accionGuardarCalendario } from "../acciones";

export function FormularioCalendario({ texto }: { texto: string }) {
  return (
    <Formulario accion={accionGuardarCalendario}>
      <AreaTexto etiqueta="Fecha o rango | tipo | motivo" nombre="calendario" defaultValue={texto} rows={22} spellCheck={false} className="font-mono text-sm" />
      <BotonEnviar>Guardar calendario</BotonEnviar>
    </Formulario>
  );
}
