import {
  Controller,
  Get,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../auth/permissions.guard';
import { ALL_PERMISSIONS } from '../auth/roles.enum';
import { AccessLogService } from './access.service';
import { ListAccessQueryDto } from './dto/list-access-query.dto';

// Who saw which member's data. Only for staff with the `all` permission,
// like the audit log.
@Controller('admin/access-log')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(ALL_PERMISSIONS)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class AccessLogController {
  constructor(private readonly access: AccessLogService) {}

  @Get()
  list(@Query() query: ListAccessQueryDto) {
    return this.access.list(query);
  }

  @Get('actors')
  actors() {
    return this.access.actors();
  }
}
