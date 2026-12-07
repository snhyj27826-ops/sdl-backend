import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import {
  CreateVideoDto,
  ListVideosQueryDto,
  UpdateVideoDto,
} from './dto/video.dto';
import { parseVideoUrl } from './video-url';
import { Video, VideoCategory } from './video.schema';

export interface VideoView {
  _id: string;
  title: string;
  url: string;
  source: Video['source'];
  externalId: string;
  category: VideoCategory;
  createdAt: Date;
}

export interface VideoPage {
  data: VideoView[];
  total: number;
  hasMore: boolean;
}

const NEWEST_FIRST = { createdAt: -1, _id: -1 } as const;

@Injectable()
export class VideosService {
  constructor(@InjectModel(Video.name) private readonly videos: Model<Video>) {}

  async list({
    page = 1,
    limit = 12,
    category,
  }: ListVideosQueryDto): Promise<VideoPage> {
    const filter = category ? { category } : {};
    const skip = (page - 1) * limit;
    const [docs, total] = await Promise.all([
      this.videos
        .find(filter)
        .sort(NEWEST_FIRST)
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      this.videos.countDocuments(filter).exec(),
    ]);
    return {
      data: docs.map(toView),
      total,
      hasMore: skip + docs.length < total,
    };
  }

  async findAll(): Promise<VideoView[]> {
    const docs = await this.videos.find().sort(NEWEST_FIRST).lean().exec();
    return docs.map(toView);
  }

  async create(dto: CreateVideoDto): Promise<VideoView> {
    const parsed = parseUrl(dto.url);
    try {
      const doc = await this.videos.create({
        title: dto.title,
        url: dto.url.trim(),
        category: dto.category,
        ...parsed,
      });
      return toView(doc.toObject());
    } catch (error) {
      throw duplicateOr(error);
    }
  }

  async update(id: string, dto: UpdateVideoDto): Promise<VideoView> {
    const set: Partial<Video> = {};
    if (dto.title !== undefined) set.title = dto.title;
    if (dto.category !== undefined) set.category = dto.category;
    if (dto.url !== undefined) {
      Object.assign(set, { url: dto.url.trim(), ...parseUrl(dto.url) });
    }
    try {
      const doc = await this.videos
        .findOneAndUpdate(
          { _id: checkId(id) },
          { $set: set },
          {
            returnDocument: 'after',
            runValidators: true,
          },
        )
        .lean()
        .exec();
      if (!doc) throw new NotFoundException('Video not found');
      return toView(doc);
    } catch (error) {
      throw duplicateOr(error);
    }
  }

  async remove(id: string): Promise<{ deleted: true }> {
    const doc = await this.videos.findByIdAndDelete(checkId(id)).lean().exec();
    if (!doc) throw new NotFoundException('Video not found');
    return { deleted: true };
  }
}

function parseUrl(url: string) {
  const parsed = parseVideoUrl(url);
  if (!parsed) {
    throw new BadRequestException({
      reason: 'unsupported-url',
      message: 'Paste a link to a YouTube or TikTok video.',
    });
  }
  return parsed;
}

function checkId(id: string) {
  if (!isValidObjectId(id)) throw new NotFoundException('Video not found');
  return id;
}

function duplicateOr(error: unknown) {
  if ((error as { code?: number })?.code === 11000) {
    return new ConflictException({
      reason: 'duplicate',
      message: 'This video has already been added.',
    });
  }
  return error;
}

function toView(doc: Video & { _id: unknown }): VideoView {
  return {
    _id: String(doc._id),
    title: doc.title,
    url: doc.url,
    source: doc.source,
    externalId: doc.externalId,
    category: doc.category,
    createdAt: doc.createdAt,
  };
}
