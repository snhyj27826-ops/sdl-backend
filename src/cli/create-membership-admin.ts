import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { Model } from 'mongoose';
import { mongoConfig } from '../common/mongo-config';
import { Role } from '../modules/auth/roles.enum';
import { User, UserSchema } from '../modules/user/user.schema';

// Creates an admin for the membership app, or gives an existing one a new
// password. Run on the server from the backend folder:
//
//   node dist/cli/create-membership-admin.js ana@sdl.org.mk
//   node dist/cli/create-membership-admin.js ana@sdl.org.mk --reset-password
//   node dist/cli/create-membership-admin.js ana@sdl.org.mk --reset-2fa
//
// A random password is printed once; pass it to the admin securely. At their
// first sign-in they add the account to Google Authenticator. --reset-2fa is
// for a lost or replaced phone: they set the app up again at next sign-in.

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

export async function createMembershipAdmin(
  users: Model<User>,
  email: string,
  resetPassword: boolean,
): Promise<{ action: 'created' | 'reset'; password: string }> {
  const password = randomBytes(12).toString('base64url');
  const hash = await bcrypt.hash(password, 10);
  const existing = await users.findOne({ email }).exec();

  if (!existing) {
    await users.create({
      email,
      password: hash,
      role: Role.MembershipAdmin,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    return { action: 'created', password };
  }
  if (existing.role !== Role.MembershipAdmin) {
    throw new Error(
      `${email} already has an account with the role "${existing.role}". Use another email.`,
    );
  }
  if (!resetPassword) {
    throw new Error(
      `${email} is already a membership admin. Add --reset-password to give them a new password.`,
    );
  }
  await users.updateOne(
    { _id: existing._id },
    { $set: { password: hash, updatedAt: new Date() } },
  );
  return { action: 'reset', password };
}

export async function resetTwoFactor(
  users: Model<User>,
  email: string,
): Promise<void> {
  const result = await users.updateOne(
    { email, role: Role.MembershipAdmin },
    { $set: { twoFactor: { enabled: false, failedAttempts: 0 } } },
  );
  if (!result.matchedCount) {
    throw new Error(`${email} is not a membership admin.`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const email = args
    .find((arg) => !arg.startsWith('--'))
    ?.trim()
    .toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error(
      'Usage: node dist/cli/create-membership-admin.js <email> [--reset-password | --reset-2fa]',
    );
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(CliModule, {
    logger: ['error'],
  });
  try {
    const users = app.get<Model<User>>(getModelToken(User.name));
    if (args.includes('--reset-2fa')) {
      await resetTwoFactor(users, email);
      console.log(
        `Two-factor sign-in reset for ${email}. They set up the authenticator app again at their next sign-in.`,
      );
      return;
    }
    const result = await createMembershipAdmin(
      users,
      email,
      args.includes('--reset-password'),
    );
    console.log(
      `${result.action === 'created' ? 'Created' : 'Reset password for'} ${email}\nPassword: ${result.password}\nAt first sign-in they will be asked to set up Google Authenticator.`,
    );
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  void main();
}
