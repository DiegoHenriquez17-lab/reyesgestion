"use server";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { usuarios, sesiones } from "@/server/db/schema";
import { hashClave, problemaDeClave, verificarClave } from "@/server/auth/clave";
import { cerrarSesion } from "@/server/auth/sesion";
import { ErrorNegocio } from "@/server/errores";
import { ejecutarAccion } from "@/server/acciones";
import { auditar } from "@/server/auditoria";

export async function cambiarClave(_: unknown, fd: FormData) {
  const r = await ejecutarAccion(
    async (ctx) => {
      const id = ctx.usuarioId!;
      const actual = String(fd.get("actual") ?? "");
      const nueva = String(fd.get("nueva") ?? "");
      if (nueva !== fd.get("repite") || nueva === actual || nueva.length > 128)
        throw new ErrorNegocio("Repite la nueva clave y asegúrate de que sea distinta de la actual.");
      const problema = problemaDeClave(nueva);
      if (problema) throw new ErrorNegocio(problema);
      await db.transaction(async (tx) => {
        const [u] = await tx
          .select()
          .from(usuarios)
          .where(and(eq(usuarios.id, id), eq(usuarios.rol, "gerencia"), eq(usuarios.activo, true)))
          .for("update");
        if (!u || !(await verificarClave(u.passwordHash, actual)))
          throw new ErrorNegocio("La clave actual no coincide.");
        await tx
          .update(usuarios)
          .set({ passwordHash: await hashClave(nueva) })
          .where(eq(usuarios.id, id));
        await tx.delete(sesiones).where(eq(sesiones.usuarioId, id));
        await auditar(tx, ctx, {
          accion: "actualizar",
          entidad: "usuario",
          entidadId: id,
          resumen: "Cambio de clave personal",
        });
      });
    },
    { roles: ["gerencia"], alertas: false, revalidar: [] },
  );
  if (!r.ok) return r;
  await cerrarSesion();
  redirect("/login");
}
