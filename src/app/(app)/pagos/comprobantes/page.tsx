import { Aviso, BotonEnlace, EncabezadoPagina } from "@/components/ui/basicos";
import { requerirUsuario } from "@/server/auth/sesion";
import { iaHabilitada } from "@/server/entorno";
import { CargaComprobantes } from "./carga";

export const metadata = { title: "Cargar comprobantes" };

export default async function PaginaComprobantes() {
  await requerirUsuario(["admin", "operador"]);
  return <>
    <EncabezadoPagina titulo="Cargar comprobantes" volver={{ href: "/pagos", texto: "Pagos" }}
      descripcion="Baja los archivos de WhatsApp Web o el teléfono y súbelos aquí. El sistema lee la fecha, el monto y el pagador para que revises la propuesta."
      acciones={<BotonEnlace href="/pagos/revisar" variante="secundario">Revisar pagos en lote</BotonEnlace>} />
    {iaHabilitada() ? <CargaComprobantes /> : <Aviso tipo="advertencia">La lectura de comprobantes requiere una IA configurada. Puedes adjuntarlos al <Link href="/pagos/nuevo" className="enlace">registrar un pago</Link>.</Aviso>}
  </>;
}
import Link from "next/link";
