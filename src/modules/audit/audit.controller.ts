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
import { AuditService } from './audit.service';
import { ListAuditQueryDto } from './dto/list-audit-query.dto';

// Who changed what. Only for staff with the `all` permission: it shows the
// work of every other admin, including on members.
@Controller('admin/audit')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(ALL_PERMISSIONS)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(@Query() query: ListAuditQueryDto) {
    return this.audit.list(query);
  }

  @Get('actors')
  actors() {
    return this.audit.actors();
  }
}
