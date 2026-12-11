ALTER TABLE "ai_usage" DROP CONSTRAINT "ai_usage_user_id_user_id_fk";
--> statement-breakpoint
DROP INDEX "ai_usage_user_created_idx";--> statement-breakpoint
ALTER TABLE "ai_usage" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "account_key" text;--> statement-breakpoint
UPDATE "ai_usage" SET "account_key" = 'user:' || "user_id";--> statement-breakpoint
ALTER TABLE "ai_usage" ALTER COLUMN "account_key" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_account_created_idx" ON "ai_usage" USING btree ("account_key","created_at");