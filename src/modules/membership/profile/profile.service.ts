import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Model } from 'mongoose';
import { Role } from '../../auth/roles.enum';
import { END_SESSIONS } from '../../auth/sessions';
import { User } from '../../user/user.schema';
import { Member } from '../members/member.schema';
import { ChangePasswordDto, UpdateProfileDto } from './profile.dto';

export interface AdminProfile {
  email: string;
  role: string;
  permissions: string[];
  firstName: string;
  lastName: string;
  phoneNumber: string;
  partyRole: string;
  municipalities: string[];
  twoFactorEnabledAt: Date | null;
}

const OPTIONAL_TEXT = ['phoneNumber', 'partyRole'] as const;

// The signed-in staff member's own details.
@Injectable()
export class ProfileService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Member.name) private readonly members: Model<Member>,
  ) {}

  async get(userId: string): Promise<AdminProfile> {
    return toProfile(await this.load(userId));
  }

  async update(userId: string, dto: UpdateProfileDto): Promise<AdminProfile> {
    const set: Record<string, unknown> = { updatedAt: new Date() };
    const unset: Record<string, 1> = {};
    if (dto.firstName !== undefined) set.firstName = dto.firstName;
    if (dto.lastName !== undefined) set.lastName = dto.lastName;
    for (const key of OPTIONAL_TEXT) {
      if (dto[key] === '') unset[key] = 1;
      else if (dto[key] !== undefined) set[key] = dto[key];
    }
    if (dto.municipalities !== undefined) {
      set.municipalities = dto.municipalities;
    }

    const user = await this.users
      .findOneAndUpdate(
        { _id: userId, role: Role.Staff },
        { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
        { returnDocument: 'after' },
      )
      .lean()
      .exec();
    if (!user) throw new NotFoundException('Account not found');
    return toProfile(user);
  }

  // Returns the account as it is now, for a new login token: the change
  // ends every open session, the admin's own included.
  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.load(userId);
    if (!(await bcrypt.compare(dto.currentPassword, user.password))) {
      throw new BadRequestException({
        reason: 'wrong-password',
        message: 'The current password is not correct.',
      });
    }
    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException({
        reason: 'same-password',
        message: 'The new password must differ from the current one.',
      });
    }
    return this.users
      .findOneAndUpdate(
        { _id: userId },
        {
          $set: {
            password: await bcrypt.hash(dto.newPassword, 10),
            updatedAt: new Date(),
          },
          ...END_SESSIONS,
        },
        { returnDocument: 'after' },
      )
      .orFail()
      .lean()
      .exec();
  }

  // Municipalities already used on member records, for suggestions.
  async municipalitySuggestions(): Promise<string[]> {
    const values = await this.members.distinct('municipality').exec();
    return (values as unknown[])
      .filter((value): value is string => typeof value === 'string')
      .map((value) => value.trim())
      .filter((value, index, all) => value && all.indexOf(value) === index)
      .sort((a, b) => a.localeCompare(b, 'mk'));
  }

  private async load(userId: string) {
    const user = await this.users
      .findOne({ _id: userId, role: Role.Staff })
      .lean()
      .exec()
      .catch(() => null);
    if (!user) throw new NotFoundException('Account not found');
    return user;
  }
}

function toProfile(user: User): AdminProfile {
  return {
    email: user.email,
    role: user.role,
    permissions: user.permissions ?? [],
    firstName: user.firstName ?? '',
    lastName: user.lastName ?? '',
    phoneNumber: user.phoneNumber ?? '',
    partyRole: user.partyRole ?? '',
    municipalities: user.municipalities ?? [],
    twoFactorEnabledAt: user.twoFactor?.enabled
      ? (user.twoFactor.enabledAt ?? null)
      : null,
  };
}
