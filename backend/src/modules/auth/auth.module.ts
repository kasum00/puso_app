import { Module } from '@nestjs/common'
import { AuthController, MePasswordController } from './auth.controller'
import { AuthService } from './auth.service'
import { OtpService } from './otp.service'
import { PasswordHasher } from './password'
import { SessionsService } from './sessions.service'

@Module({
  controllers: [AuthController, MePasswordController],
  providers: [AuthService, OtpService, SessionsService, PasswordHasher],
})
export class AuthModule {}
