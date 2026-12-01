ALTER TABLE "alumnos" ALTER COLUMN "tarifa_mensual" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "alumnos" ALTER COLUMN "tarifa_mensual" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "alumnos" ADD COLUMN "continua2027" boolean;