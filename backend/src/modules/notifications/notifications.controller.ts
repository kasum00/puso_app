import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { CurrentPrincipal, type Principal } from '../../common/auth/principal'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { NotificationsService } from './notifications.service'
import { NotificationIdSchema, NotificationListQuerySchema, NotificationPreferencesSchema, type NotificationListQuery, type NotificationPreferencesBody } from './schemas'

@Controller()
export class NotificationsController {
  constructor(private readonly svc: NotificationsService) {}

  @Get('notifications')
  list(@CurrentPrincipal() p: Principal, @Query(new ZodValidationPipe(NotificationListQuerySchema)) q: NotificationListQuery) { return this.svc.list(p.userId, q) }

  @Get('notifications/unread-count')
  unread(@CurrentPrincipal() p: Principal) { return this.svc.unreadCount(p.userId) }

  @Post('notifications/read-all') @HttpCode(204)
  async readAll(@CurrentPrincipal() p: Principal): Promise<void> { await this.svc.readAll(p.userId) }

  @Post('notifications/:notificationId/read') @HttpCode(204)
  async read(@CurrentPrincipal() p: Principal, @Param('notificationId', new ZodValidationPipe(NotificationIdSchema)) id: string): Promise<void> { await this.svc.markRead(p.userId, id.toLowerCase()) }

  @Get('me/notification-preferences')
  prefs(@CurrentPrincipal() p: Principal) { return this.svc.getPreferences(p.userId) }

  @Put('me/notification-preferences')
  putPrefs(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(NotificationPreferencesSchema)) body: NotificationPreferencesBody) { return this.svc.putPreferences(p.userId, body) }
}
