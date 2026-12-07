import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { VIDEO_SOURCES, VideoSource } from './video-url';

export const VIDEO_CATEGORIES = [
  'press_conference',
  'interview',
  'campaign',
  'event',
  'other',
] as const;

export type VideoCategory = (typeof VIDEO_CATEGORIES)[number];

export type VideoDocument = HydratedDocument<Video>;

// A video shown on the website, newest first. Added by staff with the
// `videos` permission in sdl-admin.
@Schema({ collection: 'videos', timestamps: true })
export class Video {
  @Prop({ required: true, trim: true, maxlength: 200 })
  title: string;

  // The link as the admin pasted it.
  @Prop({ required: true, trim: true })
  url: string;

  // Worked out from `url` by the server, never sent by the client.
  @Prop({ type: String, enum: VIDEO_SOURCES, required: true })
  source: VideoSource;

  @Prop({ required: true })
  externalId: string;

  @Prop({
    type: String,
    enum: VIDEO_CATEGORIES,
    default: 'other',
    index: true,
  })
  category: VideoCategory;

  createdAt: Date;
  updatedAt: Date;
}

export const VideoSchema = SchemaFactory.createForClass(Video);
// The same video cannot be added twice.
VideoSchema.index({ source: 1, externalId: 1 }, { unique: true });
VideoSchema.index({ createdAt: -1 });
