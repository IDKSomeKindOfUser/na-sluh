CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX "entries_catalog_order" ON "entries" USING btree (("cover" is null),"added_on" DESC NULLS LAST,"id") WHERE status = 'published';--> statement-breakpoint
CREATE INDEX "entries_title_trgm" ON "entries" USING gin (translate(lower("title"), 'ё', 'е') gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "entries_author_trgm" ON "entries" USING gin (translate(lower("author"), 'ё', 'е') gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "links_visible_entry" ON "links" USING btree ("entry_id") WHERE hidden_at is null;