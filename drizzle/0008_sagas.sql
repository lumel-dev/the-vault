CREATE TABLE "movie_sagas" (
	"external_id" text PRIMARY KEY NOT NULL,
	"saga_id" integer,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sagas" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" jsonb NOT NULL,
	"parts" jsonb NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
