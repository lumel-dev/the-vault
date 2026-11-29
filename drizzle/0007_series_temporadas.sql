CREATE TABLE "series_seasons" (
	"external_id" text PRIMARY KEY NOT NULL,
	"seasons" jsonb NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
