CREATE TABLE "episodes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "episodes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"entry_id" integer NOT NULL,
	"key" text NOT NULL,
	"title" text NOT NULL,
	"published_at" timestamp with time zone,
	"duration_seconds" integer,
	"url" text NOT NULL,
	"status" "entry_status" NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "episodes_key" UNIQUE("entry_id","key"),
	CONSTRAINT "episodes_https" CHECK ("episodes"."url" like 'https://%'),
	CONSTRAINT "episodes_duration_positive" CHECK ("episodes"."duration_seconds" > 0)
);
--> statement-breakpoint
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "episodes_entry_date" ON "episodes" USING btree ("entry_id","status","published_at");