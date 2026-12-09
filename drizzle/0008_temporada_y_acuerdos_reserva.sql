CREATE TABLE "acuerdos_reserva" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "acuerdos_reserva_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"alumno_id" integer NOT NULL,
	"periodo" date NOT NULL,
	"fecha" date NOT NULL,
	"monto" integer NOT NULL,
	"observaciones" text,
	"cumplido_en" timestamp with time zone,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "acuerdo_reserva_monto_ck" CHECK ("acuerdos_reserva"."monto" > 0)
);
--> statement-breakpoint
ALTER TABLE "pagos" DROP CONSTRAINT "pagos_reserva_ck";--> statement-breakpoint
ALTER TABLE "buses" ADD COLUMN "conductor_nomina" text;--> statement-breakpoint
ALTER TABLE "mensualidades" ADD COLUMN "abono_historico" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "acuerdos_reserva" ADD CONSTRAINT "acuerdos_reserva_alumno_id_alumnos_id_fk" FOREIGN KEY ("alumno_id") REFERENCES "public"."alumnos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "acuerdo_reserva_temporada_uq" ON "acuerdos_reserva" USING btree ("alumno_id","periodo");--> statement-breakpoint
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_reserva_ck" CHECK ("pagos"."reserva_periodo" is null or ("pagos"."alumno_id" is not null and "pagos"."monto" > 0 and extract(month from "pagos"."reserva_periodo") = 3 and extract(day from "pagos"."reserva_periodo") = 1));
--> statement-breakpoint
ALTER TABLE "acuerdos_reserva" ENABLE ROW LEVEL SECURITY;
