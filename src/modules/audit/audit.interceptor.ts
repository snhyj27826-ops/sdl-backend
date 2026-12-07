import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, isValidObjectId } from 'mongoose';
import { from, mergeMap, Observable, switchMap } from 'rxjs';
import { diff, Plain } from './audit-diff';
import { AUDIT_KEY, AuditOptions } from './audited.decorator';
import { AuditService } from './audit.service';

interface AuditedRequest {
  params?: Record<string, string>;
  ip?: string;
  user?: { userId?: string; email?: string };
}

// Records the endpoints marked with @Audited. Runs after the guards, so the
// admin is known, and only when the endpoint succeeded.
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const options = this.reflector.get<AuditOptions | undefined>(
      AUDIT_KEY,
      context.getHandler(),
    );
    if (!options) {
      return next.handle();
    }
    const request = context.switchToHttp().getRequest<AuditedRequest>();
    const id = this.targetId(options, request);
    const loadBefore =
      options.model && id
        ? this.load(options.model, id)
        : Promise.resolve(null);

    return from(loadBefore).pipe(
      switchMap((before) =>
        next.handle().pipe(
          mergeMap(async (result) => {
            await this.write(options, request, id, before, result).catch(
              (error: Error) =>
                this.logger.error(
                  `Audit of ${options.area}/${options.action} failed`,
                  error.stack,
                ),
            );
            return result;
          }),
        ),
      ),
    );
  }

  private targetId(options: AuditOptions, request: AuditedRequest) {
    if (options.target === 'self') {
      return request.user?.userId;
    }
    if (options.target === 'result') {
      return undefined;
    }
    return request.params?.id;
  }

  async load(model: string, id: string): Promise<Plain | null> {
    const found = this.connection.models[model];
    if (!found || !isValidObjectId(id)) {
      return null;
    }
    return (await found.findById(id).lean().exec()) as Plain | null;
  }

  private async write(
    options: AuditOptions,
    request: AuditedRequest,
    paramId: string | undefined,
    before: Plain | null,
    result: any,
  ) {
    const resultId = result?._id ? String(result._id) : undefined;
    const targetId = paramId ?? resultId;
    const after =
      options.model && targetId && options.action !== 'delete'
        ? await this.load(options.model, targetId)
        : null;

    let fields: string[] | undefined;
    let changes: ReturnType<typeof diff> | undefined;
    if (options.model && (before || after)) {
      const changed = diff(before, after, options.skip);
      if (options.values) {
        changes = changed.length ? changed : undefined;
      } else if (options.action === 'update') {
        fields = changed.map((change) => change.field);
      }
    }

    const record = before ?? after ?? (result as Plain | null);
    const label = record && options.label ? options.label(record) : undefined;
    const meta = await options.meta?.({
      params: request.params ?? {},
      result,
      before,
      after,
      load: (model, id) => this.load(model, id),
    });
    const cleanMeta = meta
      ? Object.fromEntries(
          Object.entries(meta).filter(([, value]) => value !== undefined),
        )
      : undefined;

    await this.audit.record({
      actorId: request.user?.userId,
      actorEmail: request.user?.email,
      area: options.area,
      action: options.action,
      targetId,
      label: label ? String(label) : undefined,
      fields,
      changes,
      meta:
        cleanMeta && Object.keys(cleanMeta).length
          ? (cleanMeta as Record<string, string | number>)
          : undefined,
      ip: request.ip,
    });
  }
}
