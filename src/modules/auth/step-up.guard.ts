import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { TwoFactorService } from './two-factor.service';
import { isTwoFactorDisabled } from './two-factor-switch';

export const STEP_UP_HEADER = 'x-step-up';

// Runs after JwtAuthGuard. The request must carry a step-up token from
// POST /auth/2fa/step-up: proof of a fresh authenticator code, not only an
// open session. sdl-admin asks for the code when it gets `step-up-required`.
@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(private readonly twoFactor: TwoFactorService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (isTwoFactorDisabled()) {
      return true;
    }
    const request = context.switchToHttp().getRequest();
    const userId: string | undefined = request.user?.userId;
    if (
      userId &&
      (await this.twoFactor.isSteppedUp(
        request.headers?.[STEP_UP_HEADER],
        userId,
      ))
    ) {
      return true;
    }
    throw new ForbiddenException({
      reason: 'step-up-required',
      message: 'Enter a code from the authenticator app to continue.',
    });
  }
}
