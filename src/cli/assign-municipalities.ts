import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { mongoConfig } from '../common/mongo-config';
import { matchMunicipality } from '../common/municipalities/municipalities';
import { buildMatchKeys } from '../modules/membership/members/member-matching';
import {
  Member,
  MemberSchema,
} from '../modules/membership/members/member.schema';
import { User, UserSchema } from '../modules/user/user.schema';
import {
  Volunteer,
  VolunteerSchema,
} from '../modules/volunteers/volunteer.schema';

// Gives members and volunteers saved before the municipality dropdown a
// municipality from the fixed list, by matching the text that was typed.
// Text that matches no municipality, or more than one (e.g. just "Скопје"),
// is left alone and listed, for an owner to set in sdl-admin.
//
// Also removes the municipalities staff used to type on their own profile:
// they never decided access, and owners now assign it.
//
// Without --apply nothing is changed, it only reports.
//
//   node dist/cli/assign-municipalities.js
//   node dist/cli/assign-municipalities.js --apply

export interface AssignResult {
  matched: number;
  // Typed text with how many records have it.
  unmatched: Map<string, number>;
}

type Log = (line: string) => void;

async function assign(
  model: Model<Member> | Model<Volunteer>,
  apply: boolean,
  withMatchKeys: boolean,
): Promise<AssignResult> {
  const records = await (model as Model<Member>)
    .find({ municipalityCode: { $exists: false } })
    .lean()
    .exec();
  const result: AssignResult = { matched: 0, unmatched: new Map() };
  for (const record of records) {
    const text = (record.municipality ?? '').trim();
    const municipality = matchMunicipality(text);
    if (!municipality) {
      const key = text || '(празно)';
      result.unmatched.set(key, (result.unmatched.get(key) ?? 0) + 1);
      continue;
    }
    result.matched++;
    if (apply) {
      const set: Record<string, unknown> = {
        municipalityCode: municipality.code,
        municipality: municipality.mk,
      };
      if (withMatchKeys) {
        set.match = buildMatchKeys({
          ...record,
          municipality: municipality.mk,
        });
      }
      await model.collection.updateOne({ _id: record._id }, { $set: set });
    }
  }
  return result;
}

export async function assignMunicipalities(
  models: {
    members: Model<Member>;
    volunteers: Model<Volunteer>;
    users: Model<User>;
  },
  apply: boolean,
  log: Log,
) {
  const members = await assign(models.members, apply, true);
  const volunteers = await assign(models.volunteers, apply, false);
  const staff = await models.users
    .countDocuments({ municipalities: { $exists: true } })
    .exec();
  if (apply && staff) {
    await models.users.collection.updateMany(
      { municipalities: { $exists: true } },
      { $unset: { municipalities: '' } },
    );
  }

  const report = (name: string, result: AssignResult) => {
    const left = [...result.unmatched.values()].reduce((a, b) => a + b, 0);
    log(`${name}: ${result.matched} matched, ${left} left for an owner.`);
    [...result.unmatched]
      .sort((a, b) => b[1] - a[1])
      .forEach(([text, count]) => log(`  ${count} × ${text}`));
  };
  report('Members', members);
  report('Volunteers', volunteers);
  log(`Staff profiles with self-typed municipalities: ${staff}.`);
  if (!apply) log('Nothing was changed. Run again with --apply to save.');
  return { members, volunteers, staff };
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: mongoConfig,
    }),
    MongooseModule.forFeature([
      { name: Member.name, schema: MemberSchema },
      { name: Volunteer.name, schema: VolunteerSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
})
class CliModule {}

async function main() {
  const apply = process.argv.includes('--apply');
  const app = await NestFactory.createApplicationContext(CliModule, {
    logger: ['error'],
  });
  try {
    const members = app.get<Model<Member>>(getModelToken(Member.name));
    await members.syncIndexes();
    const volunteers = app.get<Model<Volunteer>>(getModelToken(Volunteer.name));
    await volunteers.syncIndexes();
    await assignMunicipalities(
      {
        members,
        volunteers,
        users: app.get<Model<User>>(getModelToken(User.name)),
      },
      apply,
      console.log,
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
