CREATE TABLE "gastos_bus" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gastos_bus_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"bus_id" integer NOT NULL,
	"fecha" date NOT NULL,
	"categoria" text NOT NULL,
	"detalle" text NOT NULL,
	"monto" integer NOT NULL,
	"solicitud" text NOT NULL,
	"motivo_anulacion" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"eliminado_en" timestamp with time zone,
	CONSTRAINT "gastos_bus_solicitud_unique" UNIQUE("solicitud"),
	CONSTRAINT "gastos_bus_monto_ck" CHECK ("gastos_bus"."monto" > 0)
);
--> statement-breakpoint
ALTER TABLE "pagos" ADD COLUMN "bus_registro_id" integer;--> statement-breakpoint
ALTER TABLE "gastos_bus" ADD CONSTRAINT "gastos_bus_bus_id_buses_id_fk" FOREIGN KEY ("bus_id") REFERENCES "public"."buses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gastos_bus_fecha_bus_idx" ON "gastos_bus" USING btree ("fecha","bus_id");--> statement-breakpoint
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_bus_registro_id_buses_id_fk" FOREIGN KEY ("bus_registro_id") REFERENCES "public"."buses"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE public.gastos_bus ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE FUNCTION public.fijar_bus_pago() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR OLD.alumno_id IS DISTINCT FROM NEW.alumno_id THEN
    NEW.bus_registro_id := (SELECT bus_id FROM public.alumnos WHERE id = NEW.alumno_id);
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER fijar_bus_pago BEFORE INSERT OR UPDATE OF alumno_id ON public.pagos
FOR EACH ROW EXECUTE FUNCTION public.fijar_bus_pago();
