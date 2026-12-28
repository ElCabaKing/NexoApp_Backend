import { Body, Controller, Delete, Get, Module, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import { MembersOnly } from '../auth/members-only.guard.js';
import { UuidParam } from '../common/uuid-param.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import type { UserView } from '../users/user.view.js';
import { CreateExpenseDto, SettleDto } from './expenses.dto.js';
import { ExpensesService } from './expenses.service.js';

@UseGuards(MembersOnly)
@Controller()
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get('expenses')
  view(@CurrentUser() user: UserView) {
    return this.expenses.view(user.id);
  }

  @Post('expenses')
  add(@CurrentUser() user: UserView, @Body() body: CreateExpenseDto) {
    return this.expenses.add(user.id, body);
  }

  @Delete('expenses/:id')
  removeExpense(@CurrentUser() user: UserView, @UuidParam('id') id: string) {
    return this.expenses.removeExpense(user.id, id);
  }

  @Post('settlements')
  settle(@CurrentUser() user: UserView, @Body() body: SettleDto) {
    return this.expenses.settle(user.id, body);
  }

  @Delete('settlements/:id')
  removeSettlement(@CurrentUser() user: UserView, @UuidParam('id') id: string) {
    return this.expenses.removeSettlement(user.id, id);
  }
}

@Module({
  imports: [NotificationsModule],
  controllers: [ExpensesController],
  providers: [ExpensesService],
})
export class ExpensesModule {}
