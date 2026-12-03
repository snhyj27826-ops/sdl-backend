import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createReadStream } from 'fs';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Role } from '../auth/roles.enum';
import { RolesGuard } from '../auth/roles.guard';
import { AdminUser, CurrentAdmin } from './admin-user';
import {
  ListMembersQueryDto,
  MemberFieldsDto,
  MergeMembersDto,
  UpdateMemberDto,
} from './members/member.dto';
import {
  assertFileExists,
  MemberDocumentsService,
} from './members/member-documents.service';
import { MembersService } from './members/members.service';
import { ScannedFormStatus } from './scans/scanned-form.schema';
import {
  MAX_SCAN_BYTES,
  ScannedFormsService,
  UploadedPdf,
} from './scans/scanned-forms.service';
import { ChangePasswordDto, UpdateProfileDto } from './profile/profile.dto';
import { ProfileService } from './profile/profile.service';
import { MemberSyncService } from './sync/member-sync.service';

const SCAN_STATUSES: ScannedFormStatus[] = ['pending', 'confirmed'];

async function pdfStream(path: string, fileName: string) {
  await assertFileExists(path);
  return new StreamableFile(createReadStream(path), {
    type: 'application/pdf',
    disposition: `inline; filename="${fileName.replace(/[^\w.-]/g, '_')}"`,
  });
}

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.MembershipAdmin)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class MembershipController {
  constructor(
    private readonly members: MembersService,
    private readonly documents: MemberDocumentsService,
    private readonly scans: ScannedFormsService,
    private readonly sync: MemberSyncService,
    private readonly profile: ProfileService,
  ) {}

  // ---- The signed-in admin ----

  @Get('me')
  me(@CurrentAdmin() admin: AdminUser) {
    return this.profile.get(admin.userId);
  }

  @Patch('me')
  updateMe(@CurrentAdmin() admin: AdminUser, @Body() dto: UpdateProfileDto) {
    return this.profile.update(admin.userId, dto);
  }

  @Post('me/password')
  @HttpCode(204)
  changePassword(
    @CurrentAdmin() admin: AdminUser,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.profile.changePassword(admin.userId, dto);
  }

  @Get('municipalities')
  municipalities() {
    return this.profile.municipalitySuggestions();
  }

  // ---- Members ----

  @Get('members')
  listMembers(@Query() query: ListMembersQueryDto) {
    return this.members.list(query);
  }

  @Get('members/stats')
  stats() {
    return this.members.stats();
  }

  @Get('members/duplicates')
  duplicates() {
    return this.members.listDuplicates();
  }

  @Get('members/sync')
  syncStatus() {
    return this.sync.status();
  }

  @Post('members/sync')
  runSync() {
    return this.sync.sync();
  }

  @Post('members')
  createMember(@Body() dto: MemberFieldsDto, @CurrentAdmin() admin: AdminUser) {
    return this.members
      .createManual(dto, admin.email)
      .then((member) => this.members.findById(member._id.toString()));
  }

  @Get('members/:id')
  getMember(@Param('id') id: string) {
    return this.members.findById(id);
  }

  @Patch('members/:id')
  updateMember(@Param('id') id: string, @Body() dto: UpdateMemberDto) {
    return this.members.update(id, dto);
  }

  @Get('members/:id/documents')
  memberDocuments(@Param('id') id: string) {
    return this.documents.listForMember(id);
  }

  @Post('members/:id/merge')
  merge(@Param('id') id: string, @Body() dto: MergeMembersDto) {
    return this.members.merge(id, dto.intoId);
  }

  @Post('members/:id/duplicates/:otherId/dismiss')
  dismissDuplicate(@Param('id') id: string, @Param('otherId') otherId: string) {
    return this.members.dismissDuplicate(id, otherId);
  }

  // ---- Website application PDFs ----

  @Get('applications/:applicationId/files/:index')
  async applicationFile(
    @Param('applicationId') applicationId: string,
    @Param('index', ParseIntPipe) index: number,
  ) {
    const path = await this.documents.applicationFilePath(applicationId, index);
    return pdfStream(path, path.split('/').pop());
  }

  // ---- Scanned paper forms ----

  @Post('scans')
  @UseInterceptors(
    // No storage option: the file is kept in memory until it is checked.
    FileInterceptor('file', {
      limits: { fileSize: MAX_SCAN_BYTES, files: 1 },
      // Browsers send the file name as UTF-8; multer's default (latin1)
      // garbles Cyrillic names.
      defParamCharset: 'utf8',
    }),
  )
  upload(@UploadedFile() file: UploadedPdf, @CurrentAdmin() admin: AdminUser) {
    return this.scans.upload(file, admin.email);
  }

  @Get('scans')
  listScans(@Query('status') status?: string) {
    return this.scans.list(
      SCAN_STATUSES.includes(status as ScannedFormStatus)
        ? (status as ScannedFormStatus)
        : undefined,
    );
  }

  @Get('scans/:id')
  getScan(@Param('id') id: string) {
    return this.scans.findById(id);
  }

  @Get('scans/:id/file')
  @Header('Cache-Control', 'private, no-store')
  async scanFile(@Param('id') id: string) {
    return pdfStream(await this.scans.filePath(id), `scan-${id}.pdf`);
  }

  @Post('scans/:id/confirm')
  confirmScan(
    @Param('id') id: string,
    @Body() dto: MemberFieldsDto,
    @CurrentAdmin() admin: AdminUser,
  ) {
    return this.scans.confirm(id, dto, admin.email);
  }

  @Delete('scans/:id')
  deleteScan(@Param('id') id: string) {
    return this.scans.remove(id);
  }
}
