import { Module } from "@nestjs/common"
import { ConfigModule } from "@nestjs/config"
import { APP_GUARD } from "@nestjs/core"
import { AdminUsersModule } from "@/domains/admin-users/admin-users.module"
import { BankModule } from "@/domains/bank/bank.module"
import { BudgetEnvelopeModule } from "@/domains/budget-envelope/budget-envelope.module"
import { BudgetPeriodModule } from "@/domains/budget-period/budget-period.module"
import { CategoryModule } from "@/domains/category/category.module"
import { ExpenseModule } from "@/domains/expense/expense.module"
import { HealthModule } from "@/domains/health/health.module"
import { IncomeModule } from "@/domains/income/income.module"
import { InstallmentGroupModule } from "@/domains/installment-group/installment-group.module"
import { PaymentTypeModule } from "@/domains/payment-type/payment-type.module"
import { RecurringExpenseModule } from "@/domains/recurring-expense/recurring-expense.module"
import { StoreModule } from "@/domains/store/store.module"
import { BetterAuthModule } from "@/infra/auth/auth.module"
import { OriginGuard } from "@/infra/auth/origin.guard"
import { envSchema } from "@/infra/env"
import { InfraModule } from "@/infra/infra.module"

@Module({
	imports: [
		ConfigModule.forRoot({
			validate: (env) => envSchema.parse(env),
			isGlobal: true
		}),
		InfraModule,
		BetterAuthModule,
		HealthModule,
		AdminUsersModule,
		CategoryModule,
		PaymentTypeModule,
		BankModule,
		StoreModule,
		BudgetPeriodModule,
		BudgetEnvelopeModule,
		IncomeModule,
		RecurringExpenseModule,
		ExpenseModule,
		InstallmentGroupModule
	],
	providers: [{ provide: APP_GUARD, useClass: OriginGuard }]
})
export class AppModule {}
