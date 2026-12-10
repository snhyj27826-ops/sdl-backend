import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator';
import { Audited } from '../../audit/audited.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/permissions.guard';
import { Permission } from '../../auth/roles.enum';
import { AdminBranchDto, FindBranchesDto } from './branch.dto';
import { BranchesService } from './branches.service';

const validation = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

const label = (record: Record<string, unknown>) =>
  (record.name as { mk?: string })?.mk;

// The website's "Local organisations" page.
@Controller('branches')
@UsePipes(validation)
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  findPublished(@Query() query: FindBranchesDto) {
    return this.branches.findPublished(query.locale);
  }
}

// sdl-admin: staff with the `branches` permission. Public content, so the
// audit log keeps old and new values.
@Controller('admin/branches')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(Permission.Branches)
@UsePipes(validation)
export class BranchesAdminController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  findAll() {
    return this.branches.findAll();
  }

  @Post()
  @Audited({
    area: 'branches',
    action: 'create',
    model: 'Branch',
    target: 'result',
    label,
    values: true,
  })
  create(@Body() dto: AdminBranchDto) {
    return this.branches.create(dto);
  }

  @Patch(':id')
  @Audited({
    area: 'branches',
    action: 'update',
    model: 'Branch',
    label,
    values: true,
  })
  update(@Param('id') id: string, @Body() dto: AdminBranchDto) {
    return this.branches.update(id, dto);
  }

  @Delete(':id')
  @Audited({
    area: 'branches',
    action: 'delete',
    model: 'Branch',
    label,
    values: true,
  })
  remove(@Param('id') id: string) {
    return this.branches.remove(id);
  }
}
