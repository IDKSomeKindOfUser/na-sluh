ALTER TABLE "episodes" ADD COLUMN "audio_url" text;--> statement-breakpoint
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_audio_url_https" CHECK ("episodes"."audio_url" like 'https://%');