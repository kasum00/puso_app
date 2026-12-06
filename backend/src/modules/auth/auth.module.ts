import { Module } from '@nestjs/common'
import { AccountAccessService } from './account-access.service'
import { AuthController, MePasswordController } from './auth.controller'
import { AuthService } from './auth.service'
import { OtpService } from './otp.service'
import { PasswordHasher } from './password'
import { SessionsService } from './sessions.service'

@Module({
  controllers: [AuthController, MePasswordController],
  providers: [AuthService, OtpService, SessionsService, PasswordHasher, AccountAccessService],
  // The module's only public service; everything else stays internal (BACKEND_MODULE_DESIGN §4.1).
  exports: [AccountAccessService],
})
export class AuthModule {}
