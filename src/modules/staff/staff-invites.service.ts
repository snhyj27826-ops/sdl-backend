import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';
import { Model } from 'mongoose';
import { AuditService } from '../audit/audit.service';
import { Role } from '../auth/roles.enum';
import { EmailService } from '../email/email.service';
import { User, UserDocument } from '../user/user.schema';
import { END_SESSIONS } from '../auth/sessions';

export const INVITE_HOURS = 48;
const DEFAULT_ADMIN_URL = 'https://admin.sdl.org.mk';

const hash = (token: string) =>
  createHash('sha256').update(token).digest('hex');

const invalid = () =>
  new BadRequestException({
    reason: 'invite-invalid',
    message: 'This link is no longer valid. Ask for a new invitation.',
  });

// Invitations to sdl-admin. Instead of a password chosen by an owner, the
// person gets a one-time link (48 hours) and chooses their own. Nobody else
// ever knows it.
//
// The token is in the link's #fragment, which browsers never send to a
// server, so it does not end up in access logs. Only its SHA-256 is stored.
@Injectable()
export class StaffInvitesService {
  private readonly logger = new Logger(StaffInvitesService.name);

  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly email: EmailService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  // Replaces the account's password with one nobody knows, so the old one
  // stops working, and emails a new link. An earlier link stops working too.
  // Returns whether the email went out.
  async issue(user: { _id: unknown; email: string }) {
    const token = randomBytes(32).toString('base64url');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + INVITE_HOURS * 3_600_000);
    await this.users.updateOne(
      { _id: user._id },
      {
        $set: {
          password: await unknownPassword(),
          invite: { tokenHash: hash(token), expiresAt, sentAt: now },
          updatedAt: now,
        },
        ...END_SESSIONS,
      },
    );
    try {
      await this.email.sendStaffInviteEmail(
        user.email,
        this.link(token),
        expiresAt,
      );
      return { sent: true, expiresAt };
    } catch (error) {
      this.logger.error(
        `Invitation email to ${user.email} failed`,
        (error as Error).stack,
      );
      return { sent: false, expiresAt };
    }
  }

  // The email the link is for, so the page can show it.
  async check(token: string): Promise<{ email: string }> {
    const user = await this.users.findOne(this.openInvite(token)).lean().exec();
    if (!user) throw invalid();
    return { email: user.email };
  }

  // Sets the chosen password. The link works once: the same update that
  // sets the password removes the invitation.
  async accept(token: string, password: string, ip?: string) {
    const user = await this.users
      .findOneAndUpdate(
        this.openInvite(token),
        {
          $set: {
            password: await bcrypt.hash(password, 10),
            updatedAt: new Date(),
          },
          $unset: { invite: 1 },
          ...END_SESSIONS,
        },
        { returnDocument: 'after' },
      )
      .lean()
      .exec();
    if (!user) throw invalid();
    await this.audit.record({
      area: 'account',
      action: 'invite-accepted',
      actorId: String(user._id),
      actorEmail: user.email,
      ip,
    });
    return { email: user.email };
  }

  private openInvite(token: string) {
    return {
      role: Role.Staff,
      'invite.tokenHash': hash(token ?? ''),
      'invite.expiresAt': { $gt: new Date() },
      disabledAt: { $exists: false },
    };
  }

  private link(token: string) {
    const base = (
      this.config.get<string>('ADMIN_URL') ?? DEFAULT_ADMIN_URL
    ).replace(/\/+$/, '');
    return `${base}/invite#${token}`;
  }
}

// A hash of random bytes nobody sees: the account cannot be signed in to
// until the invitation is accepted.
async function unknownPassword() {
  return bcrypt.hash(randomBytes(32).toString('base64url'), 10);
}
