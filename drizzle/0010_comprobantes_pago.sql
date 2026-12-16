CREATE TABLE "comprobantes_pago" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "comprobantes_pago_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"numero" integer NOT NULL,
	"pago_id" integer NOT NULL,
	"fecha_emision" date NOT NULL,
	"monto" integer NOT NULL,
	"datos" jsonb NOT NULL,
	"emitido_por" integer,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "comprobantes_pago_ck" CHECK ("comprobantes_pago"."numero" > 0 and "comprobantes_pago"."monto" > 0)
);
--> statement-breakpoint
ALTER TABLE "comprobantes_pago" ADD CONSTRAINT "comprobantes_pago_pago_id_pagos_id_fk" FOREIGN KEY ("pago_id") REFERENCES "public"."pagos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comprobantes_pago" ADD CONSTRAINT "comprobantes_pago_emitido_por_usuarios_id_fk" FOREIGN KEY ("emitido_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "comprobantes_pago_numero_uq" ON "comprobantes_pago" USING btree ("numero");--> statement-breakpoint
CREATE UNIQUE INDEX "comprobantes_pago_pago_uq" ON "comprobantes_pago" USING btree ("pago_id");--> statement-breakpoint
ALTER TABLE public.comprobantes_pago ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE FUNCTION public.comprobante_pago_inmutable() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Los comprobantes de pago emitidos no se modifican ni se eliminan.';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER comprobantes_pago_inmutable BEFORE UPDATE OR DELETE ON public.comprobantes_pago
FOR EACH ROW EXECUTE FUNCTION public.comprobante_pago_inmutable();
