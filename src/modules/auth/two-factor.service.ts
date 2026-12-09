import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { generateSecret, generateURI, verifySync } from 'otplib';
import { toDataURL } from 'qrcode';
import { User, UserDocument } from '../user/user.schema';
import { AuditService } from '../audit/audit.service';
import { AuthService } from './auth.service';
import { LOCK_MINUTES, MAX_FAILED_ATTEMPTS } from './lockout';
import { sessionVersion } from './sessions';
import { Role } from './roles.enum';

export { LOCK_MINUTES, MAX_FAILED_ATTEMPTS };

const ISSUER = 'SDL';
const STEP_SECONDS = 30;
const CHALLENGE_TTL = '5m';
export const STEP_UP_MINUTES = 5;

export interface TwoFactorChallenge {
  twoFactorRequired: true;
  // True until the admin has added the account to an authenticator app.
  setupRequired: boolean;
  // Proves the password was right. Valid for 5 minutes, and only for the
  // two-factor endpoints: it is signed with a different key than logins.
  challengeToken: string;
}

export interface TwoFactorSetup {
  otpauthUrl: string;
  qrCode: string;
  // For typing in when the QR code cannot be scanned.
  secret: string;
}

const fail = (reason: string, message: string) =>
  new UnauthorizedException({ reason, message });

// Second sign-in step with an authenticator app (Google Authenticator or
// any other TOTP app).
@Injectable()
export class TwoFactorService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly authService: AuthService,
    private readonly audit: AuditService,
  ) {}

  async challenge(user: {
    _id: Types.ObjectId | string;
    twoFactor?: { enabled?: boolean };
    sessionVersion?: number;
  }): Promise<TwoFactorChallenge> {
    return {
      twoFactorRequired: true,
      setupRequired: !user.twoFactor?.enabled,
      challengeToken: await this.jwt.signAsync(
        {
          sub: String(user._id),
          purpose: 'two-factor',
          sv: sessionVersion(user),
        },
        { secret: this.challengeSecret(), expiresIn: CHALLENGE_TTL },
      ),
    };
  }

  // Creates a new secret for an admin who has not set up 2FA yet. Calling
  // it again replaces the secret, e.g. when the first QR code was lost.
  async setup(challengeToken: string): Promise<TwoFactorSetup> {
    const user = await this.userFromChallenge(challengeToken);
    if (user.twoFactor?.enabled) {
      throw new BadRequestException({
        reason: 'already-enabled',
        message: 'Two-factor sign-in is already set up for this account.',
      });
    }

    const secret = generateSecret({ length: 20 });
    await this.users.updateOne(
      { _id: user._id },
      { $set: { 'twoFactor.pendingSecret': secret } },
    );
    const otpauthUrl = generateURI({
      issuer: ISSUER,
      label: user.email,
      secret,
      period: STEP_SECONDS,
    });
    return {
      otpauthUrl,
      qrCode: await toDataURL(otpauthUrl, { margin: 1, width: 220 }),
      secret,
    };
  }

  // Checks the code. The first correct code also finishes setup. Returns
  // the normal login token.
  async verify(challengeToken: string, code: string, ip?: string) {
    const { _id } = await this.userFromChallenge(challengeToken);
    const user = await this.withSecrets(_id);
    const state = user.twoFactor ?? ({} as User['twoFactor']);
    const enable: Record<string, unknown> = {};
    const unset: Record<string, 1> = {};
    if (!state.enabled) {
      enable['twoFactor.enabled'] = true;
      enable['twoFactor.secret'] = state.pendingSecret;
      enable['twoFactor.enabledAt'] = new Date();
      unset['twoFactor.pendingSecret'] = 1;
    }
    await this.useCode(
      user,
      code,
      ip,
      true,
      {
        ...enable,
        lastSignInAt: new Date(),
      },
      unset,
    );

    await this.signInEvent(user, 'signed-in', ip);
    return this.authService.login(user.toObject());
  }

  // A fresh code from an admin who is already signed in, before a sensitive
  // change (staff accounts). Returns a token that proves it for 5 minutes,
  // so a stolen open session alone cannot make those changes.
  async stepUp(userId: string, code: string, ip?: string) {
    const user = await this.withSecrets(userId).catch(() => null);
    if (!user || user.role !== Role.Staff || user.disabledAt) {
      throw fail('challenge-expired', 'Sign in again.');
    }
    await this.useCode(user, code, ip, false);
    const expiresAt = new Date(Date.now() + STEP_UP_MINUTES * 60_000);
    return {
      stepUpToken: await this.jwt.signAsync(
        { sub: String(user._id), purpose: 'step-up' },
        { secret: this.stepUpSecret(), expiresIn: `${STEP_UP_MINUTES}m` },
      ),
      expiresAt,
    };
  }

  // Whether `token` is a step-up token of this user that has not expired.
  async isSteppedUp(token: unknown, userId: string): Promise<boolean> {
    if (typeof token !== 'string' || !token) {
      return false;
    }
    try {
      const payload = await this.jwt.verifyAsync<{
        sub?: string;
        purpose?: string;
      }>(token, { secret: this.stepUpSecret() });
      return payload.purpose === 'step-up' && payload.sub === userId;
    } catch {
      return false;
    }
  }

  private withSecrets(id: unknown) {
    return this.users
      .findById(id)
      .select('+twoFactor.secret +twoFactor.pendingSecret')
      .orFail()
      .exec();
  }

  // Accepts a correct code once, counting wrong ones towards the lockout.
  // `set` and `unset` are applied in the same update as the accepted code.
  private async useCode(
    user: UserDocument,
    code: string,
    ip: string | undefined,
    allowPending: boolean,
    set: Record<string, unknown> = {},
    unset: Record<string, 1> = {},
  ) {
    const state = user.twoFactor ?? ({} as User['twoFactor']);
    if (state.lockedUntil && state.lockedUntil > new Date()) {
      throw new HttpException(
        {
          reason: 'locked',
          message: `Too many wrong codes. Try again after ${LOCK_MINUTES} minutes.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const secret = state.enabled
      ? state.secret
      : allowPending
        ? state.pendingSecret
        : undefined;
    if (!secret) {
      throw new BadRequestException({
        reason: 'setup-required',
        message: 'Set up the authenticator app first.',
      });
    }

    const step = this.matchingStep(code, secret);
    if (step === null || step <= (state.lastUsedStep ?? -1)) {
      await this.recordFailure(user, ip);
      throw fail('invalid-code', 'The code is not correct.');
    }

    // Only one request can use a given code, even if two arrive together.
    const accepted = await this.users.updateOne(
      {
        _id: user._id,
        $or: [
          { 'twoFactor.lastUsedStep': { $exists: false } },
          { 'twoFactor.lastUsedStep': { $lt: step } },
        ],
      },
      {
        $set: {
          ...set,
          'twoFactor.lastUsedStep': step,
          'twoFactor.failedAttempts': 0,
        },
        $unset: { ...unset, 'twoFactor.lockedUntil': 1 },
      },
    );
    if (!accepted.modifiedCount) {
      throw fail('invalid-code', 'The code is not correct.');
    }
  }

  private signInEvent(user: UserDocument, action: string, ip?: string) {
    return this.audit.record({
      area: 'sign-in',
      action,
      actorId: String(user._id),
      actorEmail: user.email,
      ip,
    });
  }

  // Index of the 30-second step the code belongs to, or null if it does not
  // match the previous, current or next step.
  private matchingStep(code: string, secret: string): number | null {
    const digits = (code ?? '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(digits)) {
      return null;
    }
    try {
      // Accepts the previous, current and next code, for phones whose clock
      // is a little off.
      const result = verifySync({
        secret,
        token: digits,
        period: STEP_SECONDS,
        epochTolerance: STEP_SECONDS,
      });
      return result.valid && 'timeStep' in result ? result.timeStep : null;
    } catch {
      // A damaged secret in the DB counts as a wrong code, not a crash.
      return null;
    }
  }

  private async recordFailure(user: UserDocument, ip?: string) {
    await this.signInEvent(user, 'wrong-code', ip);
    const updated = await this.users
      .findOneAndUpdate(
        { _id: user._id },
        { $inc: { 'twoFactor.failedAttempts': 1 } },
        { new: true },
      )
      .lean()
      .exec();
    if ((updated?.twoFactor?.failedAttempts ?? 0) >= MAX_FAILED_ATTEMPTS) {
      await this.users.updateOne(
        { _id: user._id },
        {
          $set: {
            'twoFactor.failedAttempts': 0,
            'twoFactor.lockedUntil': new Date(
              Date.now() + LOCK_MINUTES * 60_000,
            ),
          },
        },
      );
      await this.signInEvent(user, 'locked', ip);
    }
  }

  private async userFromChallenge(token: string) {
    let payload: { sub?: string; purpose?: string; sv?: number };
    try {
      payload = await this.jwt.verifyAsync(token ?? '', {
        secret: this.challengeSecret(),
      });
    } catch {
      throw fail('challenge-expired', 'Sign in again.');
    }
    if (payload.purpose !== 'two-factor' || !payload.sub) {
      throw fail('challenge-expired', 'Sign in again.');
    }
    const user = await this.users.findById(payload.sub).exec();
    // The password was reset after it was typed in.
    if (
      !user ||
      user.disabledAt ||
      (payload.sv ?? 0) !== sessionVersion(user)
    ) {
      throw fail('challenge-expired', 'Sign in again.');
    }
    return user;
  }

  // Derived from JWT_SECRET, so no new setting is needed, but different
  // from it, so a challenge token is never accepted as a login.
  private challengeSecret(): string {
    return `${this.config.get<string>('JWT_SECRET')}:two-factor-challenge`;
  }

  private stepUpSecret(): string {
    return `${this.config.get<string>('JWT_SECRET')}:step-up`;
  }
}
