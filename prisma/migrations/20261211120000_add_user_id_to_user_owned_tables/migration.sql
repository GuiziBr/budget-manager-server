-- Tenancy: every user-owned table gets a NOT NULL user_id.
-- There is no backfill (the application is not in production): the tables
-- must be empty when this runs, so reset development databases first.

-- AlterTable
ALTER TABLE "budget_periods" ADD COLUMN "user_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "budget_envelopes" ADD COLUMN "user_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN "user_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "installment_groups" ADD COLUMN "user_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "recurring_expenses" ADD COLUMN "user_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "incomes" ADD COLUMN "user_id" UUID NOT NULL;

-- CreateIndex
CREATE INDEX "budget_periods_user_id_idx" ON "budget_periods"("user_id");

-- CreateIndex
CREATE INDEX "budget_envelopes_user_id_idx" ON "budget_envelopes"("user_id");

-- CreateIndex
CREATE INDEX "expenses_user_id_idx" ON "expenses"("user_id");

-- CreateIndex
CREATE INDEX "installment_groups_user_id_idx" ON "installment_groups"("user_id");

-- CreateIndex
CREATE INDEX "recurring_expenses_user_id_idx" ON "recurring_expenses"("user_id");

-- CreateIndex
CREATE INDEX "incomes_user_id_idx" ON "incomes"("user_id");

-- One budget period per user and month (replaces the global rule).
DROP INDEX "budget_periods_year_month_active_key";

CREATE UNIQUE INDEX "budget_periods_user_year_month_active_key"
    ON "budget_periods" ("user_id", "year", "month")
    WHERE "deleted_at" IS NULL;

-- AddForeignKey
ALTER TABLE "budget_periods" ADD CONSTRAINT "budget_periods_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_envelopes" ADD CONSTRAINT "budget_envelopes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_groups" ADD CONSTRAINT "installment_groups_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incomes" ADD CONSTRAINT "incomes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
