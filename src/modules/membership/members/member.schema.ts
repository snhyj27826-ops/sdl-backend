import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type MemberSourceType = 'website' | 'paper' | 'manual';

// Where a member record came from. A member can have several sources once
// duplicates are merged (e.g. an online application and a paper form).
@Schema({ _id: false })
export class MemberSource {
  @Prop({ required: true, enum: ['website', 'paper', 'manual'] })
  type: MemberSourceType;

  // Set for type 'website': the applicationforms record.
  @Prop({ type: Types.ObjectId })
  applicationId?: Types.ObjectId;

  // Set for type 'paper': the scannedforms record.
  @Prop({ type: Types.ObjectId })
  scannedFormId?: Types.ObjectId;

  @Prop({ required: true })
  addedAt: Date;

  // Email of the admin who added it; empty for the automatic sync.
  @Prop()
  addedBy?: string;
}

export const MemberSourceSchema = SchemaFactory.createForClass(MemberSource);

@Schema({ _id: false })
export class DuplicateCandidate {
  @Prop({ type: Types.ObjectId, ref: 'Member', required: true })
  member: Types.ObjectId;

  // Which normalized values matched: 'embg', 'email', 'phone', 'name'.
  @Prop({ type: [String], default: [] })
  reasons: string[];
}

export const DuplicateCandidateSchema =
  SchemaFactory.createForClass(DuplicateCandidate);

// Normalized copies of the identifying fields, used only for duplicate
// matching. Recomputed whenever the fields change.
@Schema({ _id: false })
export class MatchKeys {
  @Prop() embg?: string;
  @Prop() email?: string;
  @Prop() phone?: string;
  @Prop() name?: string;
}

export const MatchKeysSchema = SchemaFactory.createForClass(MatchKeys);

export type MemberStatus = 'active' | 'inactive';

// A party member. Text fields hold the Cyrillic spelling, the official
// language of the party's documents; email, phone and ID numbers as written.
@Schema({ timestamps: true })
export class Member {
  // Human-readable number, e.g. SDL-000123. Assigned once, never reused.
  @Prop({ required: true, unique: true })
  memberNumber: string;

  @Prop({ required: true, enum: ['active', 'inactive'], default: 'active' })
  status: MemberStatus;

  // The date the person applied (the form's date, or the online submission).
  @Prop({ required: true })
  memberSince: Date;

  @Prop({ required: true }) firstName: string;
  @Prop() fathersName?: string;
  @Prop({ required: true }) lastName: string;
  @Prop({ match: /^[0-9]{13}$/ }) embg?: string;
  @Prop() idCardNumber?: string;
  @Prop() address?: string;
  // Display name of the municipality; for records imported before the fixed
  // list, the text as typed until an owner picks the municipality.
  @Prop() municipality?: string;
  // From the fixed list (common/municipalities). Decides which staff see the
  // member; missing on old records nobody has matched yet.
  @Prop({ index: true }) municipalityCode?: string;
  @Prop() phoneNumber?: string;
  @Prop() email?: string;
  @Prop() education?: string;
  @Prop() profession?: string;
  @Prop() employer?: string;
  @Prop() workPosition?: string;
  @Prop() employerCompanyName?: string;
  @Prop() nameDay?: string;
  @Prop() notes?: string;

  @Prop({ type: [MemberSourceSchema], default: [] })
  sources: MemberSource[];

  @Prop({ type: MatchKeysSchema, default: {} })
  match: MatchKeys;

  // Possible duplicates waiting for an admin to merge or dismiss.
  @Prop({ type: [DuplicateCandidateSchema], default: [] })
  duplicateCandidates: DuplicateCandidate[];

  // Members an admin confirmed are different people, so they are not
  // flagged again.
  @Prop({ type: [Types.ObjectId], default: [] })
  notDuplicateOf: Types.ObjectId[];

  createdAt: Date;
  updatedAt: Date;
}

export type MemberDocument = HydratedDocument<Member>;

export const MemberSchema = SchemaFactory.createForClass(Member);

// One member per application or scanned form, so the sync can never import
// the same application twice, even if two runs overlap.
MemberSchema.index(
  { 'sources.applicationId': 1 },
  {
    unique: true,
    partialFilterExpression: { 'sources.applicationId': { $exists: true } },
  },
);
MemberSchema.index(
  { 'sources.scannedFormId': 1 },
  {
    unique: true,
    partialFilterExpression: { 'sources.scannedFormId': { $exists: true } },
  },
);
MemberSchema.index({ 'match.embg': 1 });
MemberSchema.index({ 'match.email': 1 });
MemberSchema.index({ 'match.phone': 1 });
MemberSchema.index({ 'match.name': 1 });
MemberSchema.index({ 'duplicateCandidates.0': 1 });
