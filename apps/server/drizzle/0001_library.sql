CREATE TABLE "piece" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"title" text NOT NULL,
	"composer" text DEFAULT '' NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"head_number" integer NOT NULL,
	"kind" text NOT NULL,
	"duration_sec" integer NOT NULL,
	"share_image" "bytea",
	"share_image_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_bucket" (
	"key" text PRIMARY KEY NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "revision" (
	"piece_id" text NOT NULL,
	"number" integer NOT NULL,
	"kind" text NOT NULL,
	"origin" text NOT NULL,
	"parent" integer,
	"note" text DEFAULT '' NOT NULL,
	"midi" "bytea" NOT NULL,
	"score_text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "revision_piece_id_number_pk" PRIMARY KEY("piece_id","number")
);
--> statement-breakpoint
ALTER TABLE "piece" ADD CONSTRAINT "piece_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision" ADD CONSTRAINT "revision_piece_id_piece_id_fk" FOREIGN KEY ("piece_id") REFERENCES "public"."piece"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "piece_owner_updated_idx" ON "piece" USING btree ("owner_id","updated_at");