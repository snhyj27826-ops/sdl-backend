import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

// pending:   uploaded; an admin still has to type the fields in
// confirmed: an admin saved it as a member
export type ScannedFormStatus = 'pending' | 'confirmed';

// A handwritten application form uploaded by an admin.
@Schema({ timestamps: true })
export class ScannedForm {
  // Path relative to the uploads folder, e.g. applications/paper/2026/<id>.pdf
  @Prop({ required: true })
  filePath: string;

  @Prop({ required: true })
  originalName: string;

  @Prop({ required: true })
  size: number;

  @Prop({ required: true })
  uploadedBy: string;

  @Prop({
    required: true,
    enum: ['pending', 'confirmed'],
    default: 'pending',
  })
  status: ScannedFormStatus;

  @Prop({ type: Types.ObjectId, ref: 'Member' })
  member?: Types.ObjectId;

  @Prop()
  confirmedBy?: string;

  @Prop()
  confirmedAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}

export type ScannedFormDocument = HydratedDocument<ScannedForm>;

export const ScannedFormSchema = SchemaFactory.createForClass(ScannedForm);

ScannedFormSchema.index({ status: 1, createdAt: -1 });
