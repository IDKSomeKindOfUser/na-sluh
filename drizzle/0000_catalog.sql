CREATE TYPE "public"."access" AS ENUM('free', 'paid');--> statement-breakpoint
CREATE TYPE "public"."activity" AS ENUM('train', 'cook', 'clean', 'work', 'sleep');--> statement-breakpoint
CREATE TYPE "public"."entry_status" AS ENUM('published', 'review', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."kind" AS ENUM('podcast', 'youtube', 'audiobook', 'audio_drama');--> statement-breakpoint
CREATE TYPE "public"."link_basis" AS ENUM('official_platform', 'author', 'rightsholder', 'free_license', 'public_domain', 'platform_rules', 'owner_decision');--> statement-breakpoint
CREATE TYPE "public"."sitting" AS ENUM('short', 'hour', 'parts');--> statement-breakpoint
CREATE TABLE "entries" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"legacy_id" text,
	"status" "entry_status" DEFAULT 'review' NOT NULL,
	"kind" "kind" NOT NULL,
	"title" text NOT NULL,
	"author" text NOT NULL,
	"note" text,
	"topic_id" text NOT NULL,
	"activities" "activity"[] NOT NULL,
	"sitting" "sitting",
	"owner_pick" boolean DEFAULT false NOT NULL,
	"cover" text,
	"cover_width" integer,
	"cover_height" integer,
	"color" text,
	"added_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entries_slug_unique" UNIQUE("slug"),
	CONSTRAINT "entries_legacy_id_unique" UNIQUE("legacy_id"),
	CONSTRAINT "entries_color_hex" CHECK ("entries"."color" ~ '^#[0-9a-f]{6}$'),
	CONSTRAINT "entries_cover_complete" CHECK (num_nulls("entries"."cover", "entries"."cover_width", "entries"."cover_height", "entries"."color") in (0, 4))
);
--> statement-breakpoint
CREATE TABLE "links" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "links_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"entry_id" integer NOT NULL,
	"source_id" text NOT NULL,
	"url" text NOT NULL,
	"narrator" text,
	"duration_minutes" integer,
	"position" integer NOT NULL,
	"access" "access" NOT NULL,
	"is_search" boolean DEFAULT false NOT NULL,
	"basis" "link_basis",
	"hidden_at" timestamp with time zone,
	"hidden_reason" text,
	CONSTRAINT "links_url" UNIQUE("url"),
	CONSTRAINT "links_duration_positive" CHECK ("links"."duration_minutes" > 0),
	CONSTRAINT "links_https" CHECK ("links"."url" like 'https://%'),
	CONSTRAINT "links_basis_or_hidden" CHECK ("links"."basis" is not null or "links"."hidden_at" is not null),
	CONSTRAINT "links_hidden_reason" CHECK (("links"."hidden_at" is null) = ("links"."hidden_reason" is null))
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"host" text NOT NULL,
	CONSTRAINT "sources_host_unique" UNIQUE("host")
);
--> statement-breakpoint
CREATE TABLE "topics" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "topics_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entries_status_topic" ON "entries" USING btree ("status","topic_id");--> statement-breakpoint
CREATE INDEX "links_entry" ON "links" USING btree ("entry_id","position");