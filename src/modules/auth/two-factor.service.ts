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
import { authenticator } from 'otplib';
import { toDataURL } from 'qrcode';
import { User, UserDocument } from '../user/user.schema';
import { AuditService } from '../audit/audit.service';
import { AuthService } from './auth.service';

const ISSUER = 'SDL';
const STEP_SECONDS = 30;
const CHALLENGE_TTL = '5m';
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

// Accepts the previous, current and next code, for phones whose clock is a
// little off.
const totp = authenticator.clone({ window: 1, step: STEP_SECONDS });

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
  }): Promise<TwoFactorChallenge> {
    return {
      twoFactorRequired: true,
      setupRequired: !user.twoFactor?.enabled,
      challengeToken: await this.jwt.signAsync(
        { sub: String(user._id), purpose: 'two-factor' },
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

    const secret = totp.generateSecret(20);
    await this.users.updateOne(
      { _id: user._id },
      { $set: { 'twoFactor.pendingSecret': secret } },
    );
    const otpauthUrl = totp.keyuri(user.email, ISSUER, secret);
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
    const user = await this.users
      .findById(_id)
      .select('+twoFactor.secret +twoFactor.pendingSecret')
      .exec();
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

    const secret = state.enabled ? state.secret : state.pendingSecret;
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

    const update: Record<string, unknown> = {
      'twoFactor.lastUsedStep': step,
      'twoFactor.failedAttempts': 0,
    };
    const unset: Record<string, 1> = { 'twoFactor.lockedUntil': 1 };
    if (!state.enabled) {
      update['twoFactor.enabled'] = true;
      update['twoFactor.secret'] = secret;
      update['twoFactor.enabledAt'] = new Date();
      unset['twoFactor.pendingSecret'] = 1;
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
      { $set: update, $unset: unset },
    );
    if (!accepted.modifiedCount) {
      throw fail('invalid-code', 'The code is not correct.');
    }

    await this.signInEvent(user, 'signed-in', ip);
    return this.authService.login(user.toObject());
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
    const delta = totp.checkDelta(digits, secret);
    if (delta === null) {
      return null;
    }
    return Math.floor(Date.now() / 1000 / STEP_SECONDS) + delta;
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
    let payload: { sub?: string; purpose?: string };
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
    if (!user) {
      throw fail('challenge-expired', 'Sign in again.');
    }
    return user;
  }

  // Derived from JWT_SECRET, so no new setting is needed, but different
  // from it, so a challenge token is never accepted as a login.
  private challengeSecret(): string {
    return `${this.config.get<string>('JWT_SECRET')}:two-factor-challenge`;
  }
}
