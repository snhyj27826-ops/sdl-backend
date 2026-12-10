import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { AUDIT_RETENTION_DAYS } from './audit.schema';

// What was opened. Each one is a GET endpoint that returns member data.
export const ACCESS_ACTIONS = [
  'list', // a page of the member list
  'search', // a page of the member list, filtered by a search
  'member', // one member record
  'duplicates', // the possible-duplicates list
  'application-file', // a PDF sent with a website application
  'scans', // the list of scanned paper forms
  'scan', // one scanned paper form
  'scan-file', // the PDF of a scanned paper form
  'volunteers', // the list of website volunteer sign-ups
] as const;
export type AccessAction = (typeof ACCESS_ACTIONS)[number];

// One time a staff member saw member data: who, when, from where, and which
// members (by member number). Never the data itself, and never the search
// text, which can be an EMBG or a phone number.
@Schema({ collection: 'access_log', versionKey: false })
export class AccessEntry {
  @Prop({ required: true })
  at: Date;

  @Prop()
  actorId?: string;

  @Prop()
  actorEmail?: string;

  @Prop({ type: String, required: true, enum: ACCESS_ACTIONS })
  action: AccessAction;

  // Member numbers of every member whose data was in the answer.
  @Prop({ type: [String], default: [] })
  members: string[];

  // A scanned form not yet saved as a member has no member number.
  @Prop()
  scanId?: string;

  @Prop()
  ip?: string;
}

export const AccessEntrySchema = SchemaFactory.createForClass(AccessEntry);
// Kept as long as the audit log.
AccessEntrySchema.index(
  { at: 1 },
  { expireAfterSeconds: AUDIT_RETENTION_DAYS * 24 * 60 * 60 },
);
AccessEntrySchema.index({ actorEmail: 1, at: -1 });
AccessEntrySchema.index({ members: 1, at: -1 });
