import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema } from 'mongoose';
import { AuditValue } from './audit-diff';

export const AUDIT_AREAS = [
  'members',
  'scans',
  'videos',
  'documents',
  'organization',
  'history',
  'volunteers',
  'branches',
  'news',
  'account',
  'staff',
  'sign-in',
] as const;
export type AuditArea = (typeof AUDIT_AREAS)[number];

// Entries are deleted automatically after two years.
export const AUDIT_RETENTION_DAYS = 730;

// One change made in sdl-admin, or one sign-in event. For members only the
// names of changed fields are kept, never their values (personal data). For
// website content, which is public anyway, the old and new values are kept.
@Schema({ collection: 'audit_log', versionKey: false })
export class AuditEntry {
  @Prop({ required: true })
  at: Date;

  @Prop()
  actorId?: string;

  @Prop()
  actorEmail?: string;

  @Prop({ type: String, required: true, enum: AUDIT_AREAS })
  area: AuditArea;

  @Prop({ required: true })
  action: string;

  @Prop()
  targetId?: string;

  // What the record is called: a member number, a video title.
  @Prop()
  label?: string;

  @Prop({ type: [String], default: undefined })
  fields?: string[];

  @Prop({
    type: [
      {
        _id: false,
        field: String,
        from: MongooseSchema.Types.Mixed,
        to: MongooseSchema.Types.Mixed,
      },
    ],
    default: undefined,
  })
  changes?: { field: string; from: AuditValue; to: AuditValue }[];

  // Facts the page turns into a sentence, e.g. { into: 'SDL-000045' }.
  @Prop({ type: MongooseSchema.Types.Mixed })
  meta?: Record<string, string | number>;

  @Prop()
  ip?: string;
}

export const AuditEntrySchema = SchemaFactory.createForClass(AuditEntry);
AuditEntrySchema.index(
  { at: 1 },
  { expireAfterSeconds: AUDIT_RETENTION_DAYS * 24 * 60 * 60 },
);
AuditEntrySchema.index({ area: 1, at: -1 });
AuditEntrySchema.index({ actorEmail: 1, at: -1 });
