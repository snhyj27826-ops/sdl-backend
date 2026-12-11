import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  NotFoundException,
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
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AllMunicipalitiesGuard } from '../auth/all-municipalities.guard';
import { PermissionsGuard } from '../auth/permissions.guard';
import { Permission } from '../auth/roles.enum';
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
import { MemberSyncService } from './sync/member-sync.service';
import { Audited } from '../audit/audited.decorator';
import {
  AccessContext,
  Accessed,
  numbersOf,
} from '../audit/accessed.decorator';
import { isValidObjectId, Types } from 'mongoose';

// Internal bookkeeping on member records, not edited by people.
const MEMBER_SKIP = [
  'match',
  'duplicateCandidates',
  'notDuplicateOf',
  'sources',
];
const memberNumber = (record: { memberNumber?: unknown }) =>
  record.memberNumber;

// Members whose `sources` hold this id. The id is converted by hand: Mongoose
// does not cast ids inside the `sources` array in a filter.
const membersFrom =
  (field: 'applicationId' | 'scannedFormId', param: string) =>
  ({ params, memberNumbers }: AccessContext) =>
    isValidObjectId(params[param])
      ? memberNumbers({
          [`sources.${field}`]: new Types.ObjectId(params[param]),
        })
      : [];

// The member a scanned form was saved as, if it was.
const scanMember = (scan: unknown) =>
  numbersOf([(scan as { member?: unknown } | null)?.member]);

const SCAN_STATUSES: ScannedFormStatus[] = ['pending', 'confirmed'];

async function pdfStream(path: string, fileName: string) {
  await assertFileExists(path);
  return new StreamableFile(createReadStream(path), {
    type: 'application/pdf',
    disposition: `inline; filename="${fileName.replace(/[^\w.-]/g, '_')}"`,
  });
}

// Personal data of party members: staff with the `members` permission only,
// and of those only the members in their municipalities (admin.scope).
// Screens that span municipalities need AllMunicipalitiesGuard.
@Controller('admin')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(Permission.Members)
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
  ) {}

  // ---- Members ----

  @Get('members')
  @Accessed({
    // The search text itself is not kept: it can be an EMBG or a phone.
    action: ({ query }) =>
      typeof query.search === 'string' && query.search.trim()
        ? 'search'
        : 'list',
    members: ({ result }) => numbersOf(result?.items),
  })
  listMembers(
    @Query() query: ListMembersQueryDto,
    @CurrentAdmin() admin: AdminUser,
  ) {
    return this.members.list(query, admin.scope);
  }

  @Get('members/stats')
  stats(@CurrentAdmin() admin: AdminUser) {
    return this.members.stats(admin.scope);
  }

  @Get('members/stats/monthly')
  monthlyJoins(@CurrentAdmin() admin: AdminUser) {
    return this.members.monthlyJoins(admin.scope);
  }

  @Get('members/duplicates')
  @UseGuards(AllMunicipalitiesGuard)
  @Accessed({
    action: 'duplicates',
    members: ({ result }) =>
      numbersOf(
        (Array.isArray(result) ? result : []).flatMap((member) => [
          member,
          ...(member?.duplicateCandidates ?? []).map(
            (candidate: { member?: unknown }) => candidate?.member,
          ),
        ]),
      ),
  })
  duplicates() {
    return this.members.listDuplicates();
  }

  @Get('members/sync')
  syncStatus() {
    return this.sync.status();
  }

  @Post('members/sync')
  @UseGuards(AllMunicipalitiesGuard)
  @Audited({
    area: 'members',
    action: 'sync',
    meta: ({ result }) => ({
      imported: result?.imported,
      failed: result?.failed,
    }),
  })
  runSync() {
    return this.sync.sync();
  }

  @Post('members')
  @Audited({
    area: 'members',
    action: 'create',
    model: 'Member',
    target: 'result',
    label: memberNumber,
  })
  createMember(@Body() dto: MemberFieldsDto, @CurrentAdmin() admin: AdminUser) {
    return this.members
      .createManual(dto, admin.email, admin.scope)
      .then((member) =>
        this.members.findById(member._id.toString(), admin.scope),
      );
  }

  @Get('members/:id')
  @Accessed({
    action: 'member',
    // The possible duplicates are shown on the same page.
    members: ({ result }) =>
      numbersOf([
        result,
        ...(result?.duplicateCandidates ?? []).map(
          (candidate: { member?: unknown }) => candidate?.member,
        ),
      ]),
  })
  getMember(@Param('id') id: string, @CurrentAdmin() admin: AdminUser) {
    return this.members.findById(id, admin.scope);
  }

  @Patch('members/:id')
  @Audited({
    area: 'members',
    action: 'update',
    model: 'Member',
    label: memberNumber,
    skip: MEMBER_SKIP,
  })
  updateMember(
    @Param('id') id: string,
    @Body() dto: UpdateMemberDto,
    @CurrentAdmin() admin: AdminUser,
  ) {
    return this.members.update(id, dto, admin.scope);
  }

  @Get('members/:id/documents')
  memberDocuments(@Param('id') id: string, @CurrentAdmin() admin: AdminUser) {
    return this.documents.listForMember(id, admin.scope);
  }

  @Post('members/:id/merge')
  @UseGuards(AllMunicipalitiesGuard)
  @Audited({
    area: 'members',
    action: 'merge',
    model: 'Member',
    label: memberNumber,
    meta: ({ result }) => ({ into: result?.memberNumber }),
  })
  merge(@Param('id') id: string, @Body() dto: MergeMembersDto) {
    return this.members.merge(id, dto.intoId);
  }

  @Post('members/:id/duplicates/:otherId/dismiss')
  @UseGuards(AllMunicipalitiesGuard)
  @Audited({
    area: 'members',
    action: 'dismiss-duplicate',
    model: 'Member',
    label: memberNumber,
    skip: MEMBER_SKIP,
    meta: async ({ params, load }) => ({
      other: (await load('Member', params.otherId))?.memberNumber as string,
    }),
  })
  dismissDuplicate(@Param('id') id: string, @Param('otherId') otherId: string) {
    return this.members.dismissDuplicate(id, otherId);
  }

  // ---- Website application PDFs ----

  @Get('applications/:applicationId/files/:index')
  @Accessed({
    action: 'application-file',
    members: membersFrom('applicationId', 'applicationId'),
  })
  async applicationFile(
    @Param('applicationId') applicationId: string,
    @Param('index', ParseIntPipe) index: number,
    @CurrentAdmin() admin: AdminUser,
  ) {
    const path = await this.documents.applicationFilePath(
      applicationId,
      index,
      admin.scope,
    );
    return pdfStream(path, path.split('/').pop());
  }

  // ---- Scanned paper forms ----

  @Post('scans')
  @UseGuards(AllMunicipalitiesGuard)
  @Audited({ area: 'scans', action: 'upload', target: 'result' })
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
  @UseGuards(AllMunicipalitiesGuard)
  @Accessed({
    action: 'scans',
    members: ({ result }) =>
      (Array.isArray(result) ? result : []).flatMap(scanMember),
  })
  listScans(@Query('status') status?: string) {
    return this.scans.list(
      SCAN_STATUSES.includes(status as ScannedFormStatus)
        ? (status as ScannedFormStatus)
        : undefined,
    );
  }

  @Get('scans/:id')
  @UseGuards(AllMunicipalitiesGuard)
  @Accessed({
    action: 'scan',
    members: ({ result }) => scanMember(result),
    scanId: ({ params }) => params.id,
  })
  getScan(@Param('id') id: string) {
    return this.scans.findById(id);
  }

  // Also linked from a member's page, so open to staff whose municipalities
  // include that member; a scan not yet saved as a member needs all.
  @Get('scans/:id/file')
  @Header('Cache-Control', 'private, no-store')
  @Accessed({
    action: 'scan-file',
    members: membersFrom('scannedFormId', 'id'),
    scanId: ({ params }) => params.id,
  })
  async scanFile(@Param('id') id: string, @CurrentAdmin() admin: AdminUser) {
    if (
      !admin.scope.all &&
      !(
        isValidObjectId(id) &&
        (await this.members.anyInScope(
          { 'sources.scannedFormId': new Types.ObjectId(id) },
          admin.scope,
        ))
      )
    ) {
      throw new NotFoundException('File not found');
    }
    return pdfStream(await this.scans.filePath(id), `scan-${id}.pdf`);
  }

  @Post('scans/:id/confirm')
  @UseGuards(AllMunicipalitiesGuard)
  @Audited({
    area: 'scans',
    action: 'confirm',
    meta: ({ result }) => ({ member: result?.memberNumber }),
  })
  confirmScan(
    @Param('id') id: string,
    @Body() dto: MemberFieldsDto,
    @CurrentAdmin() admin: AdminUser,
  ) {
    return this.scans.confirm(id, dto, admin.email);
  }

  @Delete('scans/:id')
  @UseGuards(AllMunicipalitiesGuard)
  @Audited({ area: 'scans', action: 'delete' })
  deleteScan(@Param('id') id: string) {
    return this.scans.remove(id);
  }
}
