import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { MemberDocumentsService } from './members/member-documents.service';
import { MembersService } from './members/members.service';
import { MembershipController } from './membership.controller';
import { ProfileService } from './profile/profile.service';
import { ScannedFormsService } from './scans/scanned-forms.service';
import { MemberSyncService } from './sync/member-sync.service';

// Goes through the real upload handling (multer), which unit tests skip.
describe('Scan upload over HTTP', () => {
  let app: INestApplication;
  const scans = { upload: jest.fn().mockResolvedValue({ ok: true }) };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [MembershipController],
      providers: [
        { provide: ScannedFormsService, useValue: scans },
        { provide: MembersService, useValue: {} },
        { provide: MemberDocumentsService, useValue: {} },
        { provide: MemberSyncService, useValue: {} },
        { provide: ProfileService, useValue: {} },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context) => {
          context.switchToHttp().getRequest().user = { email: 'a@sdl.mk' };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());

  it('keeps Cyrillic file names intact', async () => {
    await request(app.getHttpServer())
      .post('/admin/scans')
      .attach('file', Buffer.from('%PDF-1.4'), {
        filename: 'Бојан-Антић пристапница.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    expect(scans.upload.mock.calls[0][0].originalname).toBe(
      'Бојан-Антић пристапница.pdf',
    );
  });
});
