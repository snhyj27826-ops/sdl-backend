import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { mergeMap, Observable } from 'rxjs';
import { AccessLogService } from './access.service';
import {
  ACCESS_KEY,
  AccessContext,
  AccessOptions,
  numbersOf,
} from './accessed.decorator';

interface AccessedRequest {
  params?: Record<string, string>;
  query?: Record<string, unknown>;
  ip?: string;
  user?: { userId?: string; email?: string };
}

// Records the endpoints marked with @Accessed. Runs after the guards, so the
// admin is known, and only when the endpoint succeeded.
@Injectable()
export class AccessInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AccessInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly access: AccessLogService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const options = this.reflector.get<AccessOptions | undefined>(
      ACCESS_KEY,
      context.getHandler(),
    );
    if (!options) {
      return next.handle();
    }
    const request = context.switchToHttp().getRequest<AccessedRequest>();
    return next.handle().pipe(
      mergeMap(async (result) => {
        await this.write(options, request, result).catch((error: Error) =>
          this.logger.error(
            `Access log of ${context.getHandler().name} failed`,
            error.stack,
          ),
        );
        return result;
      }),
    );
  }

  private async write(
    options: AccessOptions,
    request: AccessedRequest,
    result: unknown,
  ) {
    const context: AccessContext = {
      params: request.params ?? {},
      query: request.query ?? {},
      result,
      memberNumbers: (filter: Record<string, unknown>) =>
        this.memberNumbers(filter),
    };
    const members = await options.members(context);
    const action =
      typeof options.action === 'function'
        ? options.action(context)
        : options.action;
    await this.access.record({
      actorId: request.user?.userId,
      actorEmail: request.user?.email,
      action,
      members: [...new Set(members)],
      scanId: options.scanId?.(context),
      ip: request.ip,
    });
  }

  private async memberNumbers(filter: Record<string, unknown>) {
    const model = this.connection.models.Member;
    if (!model) {
      return [];
    }
    return numbersOf(
      await model.find(filter).select('memberNumber').lean().exec(),
    );
  }
}
