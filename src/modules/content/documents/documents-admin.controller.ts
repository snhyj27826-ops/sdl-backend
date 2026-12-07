import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/permissions.guard';
import { Permission } from '../../auth/roles.enum';
import { MAX_DOCUMENT_BYTES, UploadedDocumentFile } from './document-files';
import { DocumentsAdminService } from './documents-admin.service';
import {
  AdminDocumentDto,
  UpdateAdminDocumentDto,
} from './dto/admin-document.dto';
import { Audited } from '../../audit/audited.decorator';

// No storage option: the file is kept in memory until it is checked.
const pdfUpload = FileInterceptor('file', {
  limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 },
  defParamCharset: 'utf8',
});

// sdl-admin: staff with the `documents` permission.
@Controller('admin/documents')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(Permission.Documents)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class DocumentsAdminController {
  constructor(private readonly documents: DocumentsAdminService) {}

  @Get()
  findAll() {
    return this.documents.findAll();
  }
  // The PDF, also while hidden from the website.
  @Get(':id/file')
  file(@Param('id') id: string) {
    return this.documents.file(id);
  }

  @Post()
  @Audited({
    area: 'documents',
    action: 'create',
    model: 'PublicDocument',
    target: 'result',
    label: (record) => (record.title as { mk?: string })?.mk,
    values: true,
  })
  @UseInterceptors(pdfUpload)
  create(
    @Body() dto: AdminDocumentDto,
    @UploadedFile() file?: UploadedDocumentFile,
  ) {
    return this.documents.create(dto, file);
  }

  @Patch(':id')
  @Audited({
    area: 'documents',
    action: 'update',
    model: 'PublicDocument',
    label: (record) => (record.title as { mk?: string })?.mk,
    values: true,
  })
  @UseInterceptors(pdfUpload)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateAdminDocumentDto,
    @UploadedFile() file?: UploadedDocumentFile,
  ) {
    return this.documents.update(id, dto, file);
  }

  @Delete(':id')
  @Audited({
    area: 'documents',
    action: 'delete',
    model: 'PublicDocument',
    label: (record) => (record.title as { mk?: string })?.mk,
    values: true,
  })
  remove(@Param('id') id: string) {
    return this.documents.remove(id);
  }
}
