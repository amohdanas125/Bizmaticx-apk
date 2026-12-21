ALTER TABLE "gateway_orders" ALTER COLUMN "provider" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."gateway_provider";--> statement-breakpoint
CREATE TYPE "public"."gateway_provider" AS ENUM('cashfree', 'sandbox');--> statement-breakpoint
ALTER TABLE "gateway_orders" ALTER COLUMN "provider" SET DATA TYPE "public"."gateway_provider" USING (CASE WHEN "provider" = 'razorpay' THEN 'cashfree' ELSE "provider" END)::"public"."gateway_provider";--> statement-breakpoint
ALTER TABLE "gateway_orders" ADD COLUMN "payment_session_id" text;