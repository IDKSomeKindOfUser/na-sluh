CREATE TABLE "book_pages" (
	"url" text PRIMARY KEY NOT NULL,
	"outcome" text NOT NULL,
	"reason" text,
	"entry_id" integer,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "book_pages" ADD CONSTRAINT "book_pages_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE set null ON UPDATE no action;