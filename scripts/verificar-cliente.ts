import "./_entorno";
import { sql } from "drizzle-orm";
import { db } from "@/server/db";
import { entorno } from "@/server/entorno";

async function verificar() {
  const id = entorno.CLIENTE_ID;
  if (!id || !entorno.SUPABASE_URL || !entorno.SUPABASE_STORAGE_KEY) throw Error("Faltan datos de la instalación");
  const clave = entorno.SUPABASE_STORAGE_KEY;
  const headers = new Headers({ apikey: clave });
  if (!clave.startsWith("sb_secret_")) headers.set("Authorization", "Bearer " + clave);
  const res = await fetch(entorno.SUPABASE_URL + "/storage/v1/bucket/" + entorno.SUPABASE_STORAGE_BUCKET, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok || (await res.json()).public !== false)
    throw Error("El bucket debe existir, ser privado y admitir la clave configurada");
  const [r] = await db.execute<{ empresa: string; inseguras: number; usuarios: number; gastos: boolean }>(sql`select
    (select valor #>> '{}' from configuracion where clave='empresa.nombre') empresa,
    (select count(*)::int from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity) inseguras,
    (select count(*)::int from usuarios where activo and rol='admin') usuarios,
    to_regclass('public.gastos_bus') is not null gastos`);
  if (r.empresa !== process.env.APP_EMPRESA || r.inseguras || !r.usuarios || !r.gastos || entorno.REGISTRO_INICIAL_WEB)
    throw Error("Revisa empresa, tablas, RLS, usuario administrador y cierre del registro inicial");
  console.log("Instalación verificada", id);
}
verificar().then(
  () => process.exit(0),
  (e) => {
    console.error(
      "Verificación fallida.",
      e.constructor === Error ? e.message : "Comprueba la conexión y las migraciones.",
    );
    process.exit(1);
  },
);
