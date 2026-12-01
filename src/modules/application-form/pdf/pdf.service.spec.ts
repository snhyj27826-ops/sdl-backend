import { PDFDocument } from 'pdf-lib';
import { promises as fs } from 'fs';
import { join } from 'path';
import { UPLOADS_DIR } from '../../../common/paths';
import { PdfService } from './pdf.service';

// 1x1 transparent PNG.
const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('PdfService', () => {
  const service = new PdfService();
  const createdAt = new Date(Date.UTC(2026, 10, 19, 12));

  const application = {
    firstName: 'Jovan',
    fathersName: 'Marko',
    lastName: 'Petrovic',
    embg: '0101990450001',
    idCardNumber: 'A1234567',
    address: 'Ilindenska 1',
    municipality: 'Centar',
    phoneNumber: '+38970123456',
    email: 'jovan@example.com',
    education: 'Faculty',
    profession: 'Engineer',
    employer: 'Firm',
    workPosition: 'Dev',
    employerCompanyName: 'Firm DOO',
    nameDay: 'Jovanden',
    handwrittenSignature: { type: 'drawn' as const, dataUrl: PNG_DATA_URL },
    consent: true,
  };

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('fills the application template in Cyrillic and embeds the signature', async () => {
    const { buffer, filename } = await service.generateApplicationPdf(
      application as never,
      createdAt,
    );

    const doc = await PDFDocument.load(buffer);
    const form = doc.getForm();
    expect(form.getTextField('firstName').getText()).toBe('Јован');
    expect(form.getTextField('lastName').getText()).toBe('Петровиќ');
    expect(form.getTextField('email').getText()).toBe('jovan@example.com');
    expect(form.getTextField('phone').getText()).toBe('+38970123456');
    expect(form.getTextField('idCardNumber').getText()).toBe('A1234567');
    expect(form.getTextField('embg_0').getText()).toBe('0');
    expect(form.getTextField('embg_12').getText()).toBe('1');
    expect(form.getTextField('date').getText()).toContain('2026');
    expect(filename).toMatch(/^Jovan-Petrovic-2026-11-19-[0-9a-f-]{36}\.pdf$/);
  });

  it('leaves EMБГ cells empty when it is missing', async () => {
    const { buffer } = await service.generateApplicationPdf(
      { ...application, embg: undefined } as never,
      createdAt,
    );
    const form = (await PDFDocument.load(buffer)).getForm();
    expect(form.getTextField('embg_0').getText() ?? '').toBe('');
  });

  it('sanitizes unsafe characters in the filename', async () => {
    const { filename } = await service.generateApplicationPdf(
      {
        ...application,
        firstName: ' A/B:C ',
        lastName: 'Van  Der*Berg',
      } as never,
      createdAt,
    );
    expect(filename.startsWith('ABC-Van-DerBerg-2026-11-19-')).toBe(true);
  });

  it('rejects a signature without base64 data', async () => {
    await expect(
      service.generateApplicationPdf(
        {
          ...application,
          handwrittenSignature: { type: 'drawn', dataUrl: 'nope' },
        } as never,
        createdAt,
      ),
    ).rejects.toThrow('Invalid signature data URL.');
    expect(console.error).toHaveBeenCalled();
  });

  it('rejects a JPEG data URL with invalid bytes', async () => {
    await expect(
      service.generateApplicationPdf(
        {
          ...application,
          handwrittenSignature: {
            type: 'image',
            dataUrl: 'data:image/jpeg;base64,AAAA',
          },
        } as never,
        createdAt,
      ),
    ).rejects.toThrow();
  });

  describe('saveApplicationPdf', () => {
    const folder = `pdf-service-spec-${Date.now()}`;
    afterAll(() =>
      fs.rm(join(UPLOADS_DIR, 'applications', folder), {
        recursive: true,
        force: true,
      }),
    );

    it('writes into the given application folder', async () => {
      const { filePath, publicUrl } = await service.saveApplicationPdf(
        Buffer.from('pdf'),
        'a.pdf',
        folder,
      );
      expect(filePath).toBe(join(UPLOADS_DIR, 'applications', folder, 'a.pdf'));
      expect(publicUrl).toBe(`/uploads/applications/${folder}/a.pdf`);
      expect(await fs.readFile(filePath, 'utf8')).toBe('pdf');
    });

    it('writes into the applications root without a folder', async () => {
      const name = `${folder}.pdf`;
      const { filePath, publicUrl } = await service.saveApplicationPdf(
        Buffer.from('pdf'),
        name,
      );
      try {
        expect(publicUrl).toBe(`/uploads/applications/${name}`);
      } finally {
        await fs.rm(filePath, { force: true });
      }
    });
  });
});
