import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DocumentsAdminController } from './documents-admin.controller';
import { DocumentsAdminService } from './documents-admin.service';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { PublicDocument, PublicDocumentSchema } from './document.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PublicDocument.name, schema: PublicDocumentSchema },
    ]),
  ],
  controllers: [DocumentsController, DocumentsAdminController],
  providers: [DocumentsService, DocumentsAdminService],
  exports: [DocumentsService],
})
export class DocumentsModule {}
