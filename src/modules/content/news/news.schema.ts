import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import {
  LocalizedText,
  LocalizedTextValue,
} from '../../../common/localization/localization';

// The website's news filter tabs.
export const NEWS_CATEGORIES = [
  'general',
  'announcements',
  'press',
  'events',
] as const;
export type NewsCategory = (typeof NEWS_CATEGORIES)[number];

export const DEFAULT_AUTHOR = 'Српска демократска лига';

const LocalizedTextSchema = SchemaFactory.createForClass(LocalizedText);

// One picture, saved in two sizes (see news-images.ts).
@Schema()
export class NewsImage {
  _id: Types.ObjectId;

  @Prop({ required: true }) url: string;
  @Prop({ required: true }) thumb: string;
  @Prop({ required: true }) width: number;
  @Prop({ required: true }) height: number;
  @Prop({ required: true }) size: number;
  @Prop({ required: true }) thumbSize: number;
}

export const NewsImageSchema = SchemaFactory.createForClass(NewsImage);

// A news article, written in sdl-admin by staff with the `news` permission.
// Replaced the Strapi CMS (cms.sdl.org.mk) in December 2026.
@Schema({ collection: 'news_articles', timestamps: true })
export class NewsArticle {
  // In the article's address: /news/<slug>. Made from the Macedonian title.
  @Prop({ required: true, unique: true, trim: true })
  slug: string;

  @Prop({ type: LocalizedTextSchema, required: true })
  title: LocalizedTextValue;

  // The short summary on news cards and above the article.
  @Prop({ type: LocalizedTextSchema, required: true })
  excerpt: LocalizedTextValue;

  // Plain text; an empty line starts a new paragraph.
  @Prop({ type: LocalizedTextSchema, required: true })
  content: LocalizedTextValue;

  @Prop({ type: String, enum: NEWS_CATEGORIES, default: 'general' })
  category: NewsCategory;

  @Prop({ trim: true, default: DEFAULT_AUTHOR })
  author: string;

  // Shown under the article; YouTube links become embedded players.
  @Prop({ type: [String], default: [] })
  externalLinks: string[];

  @Prop({ type: NewsImageSchema })
  cover?: NewsImage;

  @Prop({ type: [NewsImageSchema], default: [] })
  gallery: NewsImage[];

  @Prop({ default: false, index: true })
  isPublished: boolean;

  // The date shown on the website and used for ordering. Set when the
  // article is first published; staff may change it.
  @Prop({ index: true })
  publishedAt?: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export type NewsArticleDocument = NewsArticle & { _id: Types.ObjectId };

export const NewsArticleSchema = SchemaFactory.createForClass(NewsArticle);
