import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { LocalizedTextValue } from '../../../common/localization/localization';

// Like LocalizedText, but every language may be empty (an optional text).
@Schema({ _id: false })
export class OptionalLocalizedText {
  @Prop({ trim: true, default: '' })
  mk: string;

  @Prop({ trim: true, default: '' })
  sr: string;

  @Prop({ trim: true, default: '' })
  en: string;
}
const OptionalLocalizedTextSchema = SchemaFactory.createForClass(
  OptionalLocalizedText,
);

// A local (municipal) organisation of the party, listed on the website.
@Schema({ collection: 'branches', timestamps: true, versionKey: false })
export class Branch {
  // e.g. "Општински одбор Куманово".
  @Prop({ type: OptionalLocalizedTextSchema, required: true })
  name: LocalizedTextValue;

  @Prop({ type: OptionalLocalizedTextSchema, default: () => ({}) })
  address: LocalizedTextValue;

  // The branch president or contact person, as published.
  @Prop({ type: OptionalLocalizedTextSchema, default: () => ({}) })
  contactName: LocalizedTextValue;

  @Prop({ trim: true })
  phone?: string;

  @Prop({ trim: true, lowercase: true })
  email?: string;

  @Prop({ default: 0, index: true })
  sortOrder: number;

  @Prop({ default: true, index: true })
  isPublished: boolean;
}

export const BranchSchema = SchemaFactory.createForClass(Branch);
