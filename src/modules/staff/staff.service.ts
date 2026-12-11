import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { isValidObjectId, Model } from 'mongoose';
import { ALL_PERMISSIONS, Role } from '../auth/roles.enum';
import { User, UserDocument } from '../user/user.schema';
import { CreateStaffDto } from './staff.dto';
import { StaffInvitesService } from './staff-invites.service';
import { END_SESSIONS } from '../auth/sessions';

export interface StaffAccount {
  _id: string;
  email: string;
  firstName: string;
  lastName: string;
  partyRole: string;
  permissions: string[];
  allMunicipalities: boolean;
  assignedMunicipalities: string[];
  twoFactorEnabled: boolean;
  lastSignInAt: Date | null;
  disabledAt: Date | null;
  createdAt: Date | null;
  // Waiting for the person to choose a password through the emailed link.
  inviteExpiresAt: Date | null;
  // The signed-in owner's own account, which they cannot change here.
  self: boolean;
}

// What makes an account an owner that can still sign in.
const ACTIVE_OWNER = {
  role: Role.Staff,
  permissions: ALL_PERMISSIONS,
  disabledAt: { $exists: false },
};

const refuse = (reason: string, message: string) =>
  new BadRequestException({ reason, message });

// Staff accounts of sdl-admin, managed by owners (permission `all`). The
// CLI (create-admin) stays as the way in when nobody can sign in.
//
// Safeguards: an owner cannot change their own account here, and at least
// one owner that can sign in always remains.
@Injectable()
export class StaffService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly invites: StaffInvitesService,
  ) {}

  async list(actorId: string): Promise<StaffAccount[]> {
    const users = await this.users.find({ role: Role.Staff }).lean().exec();
    return users
      .map((user) => toAccount(user, actorId))
      .sort(
        (a, b) =>
          Number(!!a.disabledAt) - Number(!!b.disabledAt) ||
          a.email.localeCompare(b.email),
      );
  }

  // The person gets an emailed link to choose their own password.
  // `inviteSent` is false when the email failed; the owner can send again.
  async create(actorId: string, dto: CreateStaffDto) {
    if (await this.users.exists({ email: dto.email })) {
      throw new ConflictException({
        reason: 'email-taken',
        message: 'This email already has an account.',
      });
    }
    const now = new Date();
    const user = await this.users.create({
      email: dto.email,
      // Replaced by issue() at once; nobody ever knows it.
      password: await bcrypt.hash(randomBytes(32).toString('base64url'), 10),
      firstName: dto.firstName,
      lastName: dto.lastName,
      role: Role.Staff,
      permissions: dto.permissions,
      createdAt: now,
      updatedAt: now,
    });
    const { sent } = await this.invites.issue(user);
    return {
      ...(await this.account(actorId, String(user._id))),
      inviteSent: sent,
    };
  }

  async setPermissions(actorId: string, id: string, permissions: string[]) {
    const before = await this.target(actorId, id);
    await this.changeKeepingAnOwner(before, {
      $set: { permissions, updatedAt: new Date() },
    });
    return this.account(actorId, id);
  }

  // Whose members and volunteers the account sees. Applies to its next
  // request, like permissions.
  async setMunicipalities(
    actorId: string,
    id: string,
    all: boolean,
    municipalities: string[],
  ) {
    await this.target(actorId, id);
    await this.users.updateOne(
      { _id: id },
      all
        ? {
            $set: { allMunicipalities: true, updatedAt: new Date() },
            $unset: { assignedMunicipalities: 1 },
          }
        : {
            $set: {
              assignedMunicipalities: municipalities,
              updatedAt: new Date(),
            },
            $unset: { allMunicipalities: 1 },
          },
    );
    return this.account(actorId, id);
  }

  // A new link to choose a password, for a forgotten password or an
  // invitation that expired. The current password stops working at once.
  async sendInvite(actorId: string, id: string) {
    const user = await this.target(actorId, id);
    const { sent } = await this.invites.issue(user);
    if (!sent) {
      throw new BadGatewayException({
        reason: 'email-failed',
        message: 'The invitation email could not be sent.',
      });
    }
    return this.account(actorId, id);
  }

  // For a lost or replaced phone: the next sign-in sets up the app again.
  async resetTwoFactor(actorId: string, id: string) {
    await this.target(actorId, id);
    await this.users.updateOne(
      { _id: id },
      {
        $set: {
          twoFactor: { enabled: false, failedAttempts: 0 },
          updatedAt: new Date(),
        },
        ...END_SESSIONS,
      },
    );
    return this.account(actorId, id);
  }

  async disable(actorId: string, id: string) {
    const before = await this.target(actorId, id);
    if (!before.disabledAt) {
      await this.changeKeepingAnOwner(before, {
        $set: { disabledAt: new Date(), updatedAt: new Date() },
      });
      // Only once the change stands: a token from before stays dead even if
      // the account is turned back on within its 10 minutes.
      await this.users.updateOne({ _id: before._id }, END_SESSIONS);
    }
    return this.account(actorId, id);
  }

  async enable(actorId: string, id: string) {
    await this.target(actorId, id);
    await this.users.updateOne(
      { _id: id },
      { $set: { updatedAt: new Date() }, $unset: { disabledAt: 1 } },
    );
    return this.account(actorId, id);
  }

  // Another staff account; never the owner's own.
  private async target(actorId: string, id: string) {
    const user = isValidObjectId(id)
      ? await this.users.findOne({ _id: id, role: Role.Staff }).lean().exec()
      : null;
    if (!user) {
      throw new NotFoundException('Account not found');
    }
    if (String(user._id) === actorId) {
      throw refuse(
        'self',
        'Your own account cannot be changed here. Ask another owner.',
      );
    }
    return user;
  }

  // Applies the change, then puts the account back if no owner that can
  // sign in is left. Checking afterwards also covers two owners removing
  // each other at the same moment.
  private async changeKeepingAnOwner(
    before: User & { _id: unknown },
    update: Record<string, unknown>,
  ) {
    await this.users.updateOne({ _id: before._id }, update);
    if (await this.users.exists(ACTIVE_OWNER)) {
      return;
    }
    await this.users.updateOne(
      { _id: before._id },
      {
        $set: { permissions: before.permissions, updatedAt: before.updatedAt },
        ...(before.disabledAt ? {} : { $unset: { disabledAt: 1 } }),
      },
    );
    throw refuse(
      'last-owner',
      'At least one account with full access must remain.',
    );
  }

  private async account(actorId: string, id: string) {
    const user = await this.users.findById(id).lean().exec();
    if (!user) {
      throw new NotFoundException('Account not found');
    }
    return toAccount(user, actorId);
  }
}

function toAccount(
  user: User & { _id: unknown },
  actorId: string,
): StaffAccount {
  return {
    _id: String(user._id),
    email: user.email,
    firstName: user.firstName ?? '',
    lastName: user.lastName ?? '',
    partyRole: user.partyRole ?? '',
    permissions: user.permissions ?? [],
    allMunicipalities: !!user.allMunicipalities,
    assignedMunicipalities: user.assignedMunicipalities ?? [],
    twoFactorEnabled: !!user.twoFactor?.enabled,
    lastSignInAt: user.lastSignInAt ?? null,
    disabledAt: user.disabledAt ?? null,
    createdAt: user.createdAt ?? null,
    inviteExpiresAt: user.invite?.expiresAt ?? null,
    self: String(user._id) === actorId,
  };
}
