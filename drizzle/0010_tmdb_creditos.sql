CREATE TABLE "tmdb_credits" (
	"external_id" text PRIMARY KEY NOT NULL,
	"cast" text,
	"creator" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
