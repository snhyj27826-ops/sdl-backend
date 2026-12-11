import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

// What a volunteer can help with; labels live in the website and sdl-admin.
export const VOLUNTEER_INTERESTS = [
  'field', // door-to-door, stands, getting out the vote
  'events', // organising meetings and events
  'social_media',
  'media', // photo, video, design
  'translation',
  'it',
  'other',
] as const;
export type VolunteerInterest = (typeof VOLUNTEER_INTERESTS)[number];

export const VOLUNTEER_STATUSES = ['new', 'contacted', 'archived'] as const;
export type VolunteerStatus = (typeof VOLUNTEER_STATUSES)[number];

// A sign-up from the website's "Volunteer" form. Wanting to help a party
// reveals a political opinion, so this is special-category personal data:
// only staff with the `volunteers` permission see it, every view is in the
// access log, and it never goes to an outside service.
@Schema({ collection: 'volunteers', timestamps: true, versionKey: false })
export class Volunteer {
  @Prop({ required: true, trim: true, maxlength: 100 })
  fullName: string;

  @Prop({ required: true, trim: true, maxlength: 100 })
  municipality: string;

  // From the fixed list; decides which staff see the sign-up. Missing when
  // the typed text matched no municipality.
  @Prop({ index: true })
  municipalityCode?: string;

  @Prop({ required: true, trim: true, maxlength: 40 })
  phone: string;

  @Prop({ required: true, trim: true, lowercase: true, maxlength: 254 })
  email: string;

  @Prop({ type: [String], enum: VOLUNTEER_INTERESTS, default: [] })
  interests: VolunteerInterest[];

  @Prop({ trim: true, maxlength: 2000 })
  message?: string;

  // The website language used, so staff can answer in it.
  @Prop({ trim: true })
  locale?: string;

  // When the person agreed to be contacted and to their data being kept.
  @Prop({ required: true })
  consentAt: Date;

  @Prop({
    type: String,
    enum: VOLUNTEER_STATUSES,
    default: 'new',
    index: true,
  })
  status: VolunteerStatus;

  // For staff only.
  @Prop({ trim: true, maxlength: 2000 })
  note?: string;

  createdAt?: Date;
  updatedAt?: Date;
}

// Sign-ups are kept for two years, as the website's privacy policy says,
// then MongoDB deletes them on its own.
export const VOLUNTEER_RETENTION_DAYS = 730;

export const VolunteerSchema = SchemaFactory.createForClass(Volunteer);
VolunteerSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: VOLUNTEER_RETENTION_DAYS * 24 * 60 * 60 },
);
