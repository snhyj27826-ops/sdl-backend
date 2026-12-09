import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { Model } from 'mongoose';
import { mongoConfig } from '../common/mongo-config';
import { END_SESSIONS } from '../modules/auth/sessions';
import {
  ALL_PERMISSIONS,
  isPermission,
  Permission,
  PERMISSIONS,
  Role,
} from '../modules/auth/roles.enum';
import { User, UserSchema } from '../modules/user/user.schema';

// Creates a staff account for sdl-admin and manages it. Run on the server
// from the backend folder:
//
//   node dist/cli/create-admin.js ana@sdl.org.mk --permissions members,videos
//   node dist/cli/create-admin.js ana@sdl.org.mk --permissions all      (everything, now and later)
//   node dist/cli/create-admin.js ana@sdl.org.mk --permissions videos   (replaces the list)
//   node dist/cli/create-admin.js ana@sdl.org.mk --reset-password
//   node dist/cli/create-admin.js ana@sdl.org.mk --reset-2fa
//   node dist/cli/create-admin.js ana@sdl.org.mk --enable   (turned off in sdl-admin)
//
// A new account's random password is printed once; pass it to the person
// securely. At their first sign-in they add the account to Google
// Authenticator. --reset-2fa is for a lost or replaced phone.

const USAGE = `Usage: node dist/cli/create-admin.js <email> [--permissions <list> | --reset-password | --reset-2fa | --enable]
Permissions: ${PERMISSIONS.join(', ')} (comma-separated), or "${ALL_PERMISSIONS}" for everything`;

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: mongoConfig,
    }),
    MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
  ],
})
class CliModule {}

export function parsePermissions(
  value: string | undefined,
): (Permission | typeof ALL_PERMISSIONS)[] {
  const list = (value ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  // "all" covers every area, so nothing else needs listing next to it.
  if (list.includes(ALL_PERMISSIONS)) {
    return [ALL_PERMISSIONS];
  }
  const unknown = list.filter((item) => !isPermission(item));
  if (unknown.length) {
    throw new Error(
      `Unknown permission: ${unknown.join(', ')}. Use: ${PERMISSIONS.join(', ')} or ${ALL_PERMISSIONS}.`,
    );
  }
  if (!list.length) {
    throw new Error(`Give at least one permission: ${PERMISSIONS.join(', ')}.`);
  }
  return [...new Set(list)] as Permission[];
}

async function findStaff(users: Model<User>, email: string) {
  const existing = await users.findOne({ email }).exec();
  if (existing && existing.role !== Role.Staff) {
    throw new Error(
      `${email} already has an account with the role "${existing.role}". Use another email.`,
    );
  }
  return existing;
}

// Creates the account when it does not exist, otherwise replaces its
// permissions. A password is returned only for a new account.
export async function createOrUpdateAdmin(
  users: Model<User>,
  email: string,
  permissions: (Permission | typeof ALL_PERMISSIONS)[],
): Promise<{ action: 'created'; password: string } | { action: 'updated' }> {
  const existing = await findStaff(users, email);
  if (existing) {
    await users.updateOne(
      { _id: existing._id },
      { $set: { permissions, updatedAt: new Date() } },
    );
    return { action: 'updated' };
  }
  const password = randomBytes(12).toString('base64url');
  await users.create({
    email,
    password: await bcrypt.hash(password, 10),
    role: Role.Staff,
    permissions,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return { action: 'created', password };
}

export async function resetPassword(
  users: Model<User>,
  email: string,
): Promise<string> {
  const existing = await findStaff(users, email);
  if (!existing) {
    throw new Error(`${email} has no staff account.`);
  }
  const password = randomBytes(12).toString('base64url');
  await users.updateOne(
    { _id: existing._id },
    {
      $set: {
        password: await bcrypt.hash(password, 10),
        updatedAt: new Date(),
      },
      ...END_SESSIONS,
    },
  );
  return password;
}

export async function resetTwoFactor(
  users: Model<User>,
  email: string,
): Promise<void> {
  const result = await users.updateOne(
    { email, role: Role.Staff },
    {
      $set: { twoFactor: { enabled: false, failedAttempts: 0 } },
      ...END_SESSIONS,
    },
  );
  if (!result.matchedCount) {
    throw new Error(`${email} has no staff account.`);
  }
}

// Turns an account that an owner turned off in sdl-admin back on.
export async function enableAccount(
  users: Model<User>,
  email: string,
): Promise<void> {
  const result = await users.updateOne(
    { email, role: Role.Staff },
    { $unset: { disabledAt: 1 }, $set: { updatedAt: new Date() } },
  );
  if (!result.matchedCount) {
    throw new Error(`${email} has no staff account.`);
  }
}

// Accepts both "--permissions a,b" and "--permissions=a,b".
export function optionValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index >= 0) {
    return args[index + 1];
  }
  return args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
}

async function main() {
  const args = process.argv.slice(2);
  const email = args[0]?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error(USAGE);
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(CliModule, {
    logger: ['error'],
  });
  try {
    const users = app.get<Model<User>>(getModelToken(User.name));
    if (args.includes('--enable')) {
      await enableAccount(users, email);
      console.log(`${email} can sign in again.`);
    } else if (args.includes('--reset-2fa')) {
      await resetTwoFactor(users, email);
      console.log(
        `Two-factor sign-in reset for ${email}. They set up the authenticator app again at their next sign-in.`,
      );
    } else if (args.includes('--reset-password')) {
      const password = await resetPassword(users, email);
      console.log(`Reset password for ${email}\nPassword: ${password}`);
    } else {
      const permissions = parsePermissions(optionValue(args, '--permissions'));
      const result = await createOrUpdateAdmin(users, email, permissions);
      if (result.action === 'created') {
        console.log(
          `Created ${email} with permissions: ${permissions.join(', ')}\nPassword: ${result.password}\nAt first sign-in they will be asked to set up Google Authenticator.`,
        );
      } else {
        console.log(`${email} now has permissions: ${permissions.join(', ')}`);
      }
    }
  } catch (error) {
    console.error((error as Error).message);
    console.error(USAGE);
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  void main();
}
