import { Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { EmailService } from './email.service';

jest.mock('nodemailer');

const validEnv: Record<string, string> = {
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
  SMTP_USER: 'user',
  SMTP_PASSWORD: 'pass',
  SMTP_FROM: 'noreply@example.com',
};

describe('EmailService', () => {
  const transporter = {
    verify: jest.fn().mockResolvedValue(true),
    sendMail: jest.fn().mockResolvedValue({}),
  };

  const build = (env: Record<string, string | undefined> = validEnv) => {
    const config = {
      get: jest.fn((key: string) => env[key]),
      getOrThrow: jest.fn((key: string) => {
        if (env[key] === undefined) throw new Error(`Missing ${key}`);
        return env[key];
      }),
    };
    return new EmailService(config as never);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (nodemailer.createTransport as jest.Mock).mockReturnValue(transporter);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  describe('onModuleInit', () => {
    it('logs SMTP ready when verify succeeds', async () => {
      await build().onModuleInit();
      expect(nodemailer.createTransport).toHaveBeenCalledWith({
        host: 'smtp.example.com',
        port: 587,
        secure: false,
        auth: { user: 'user', pass: 'pass' },
      });
      expect(Logger.prototype.log).toHaveBeenCalledWith(
        'SMTP ready (smtp.example.com:587)',
      );
    });

    it('logs but does not throw when verify fails', async () => {
      transporter.verify.mockRejectedValueOnce(
        Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }),
      );
      await expect(build().onModuleInit()).resolves.toBeUndefined();
      expect(Logger.prototype.error).toHaveBeenCalledWith(
        expect.stringContaining('ECONNREFUSED refused'),
      );
    });

    it('logs non-Error rejections', async () => {
      transporter.verify.mockRejectedValueOnce({});
      await build().onModuleInit();
      expect(Logger.prototype.error).toHaveBeenCalledWith(
        expect.stringContaining('[object Object]'),
      );
    });

    it.each([
      [{ SMTP_PORT: 'abc' }, 'SMTP_PORT must be a valid TCP port'],
      [{ SMTP_PORT: '0' }, 'SMTP_PORT must be a valid TCP port'],
      [{ SMTP_PORT: '70000' }, 'SMTP_PORT must be a valid TCP port'],
      [{ SMTP_SECURE: 'yes' }, 'SMTP_SECURE must be either true or false'],
      [{ SMTP_HOST: undefined }, 'Missing SMTP_HOST'],
    ])('reports invalid config %p', async (override, message) => {
      await build({ ...validEnv, ...override }).onModuleInit();
      expect(Logger.prototype.error).toHaveBeenCalledWith(
        expect.stringContaining(message),
      );
      expect(nodemailer.createTransport).not.toHaveBeenCalled();
    });
  });

  it('enables TLS when SMTP_SECURE is true and reuses the transporter', async () => {
    const service = build({
      ...validEnv,
      SMTP_SECURE: 'true',
      SMTP_PORT: '465',
    });
    await service.sendContactEmail({
      name: 'a',
      email: 'a@b.c',
      subject: 'general',
      message: 'm',
    });
    await service.sendContactEmail({
      name: 'a',
      email: 'a@b.c',
      subject: 'general',
      message: 'm',
    });

    expect(nodemailer.createTransport).toHaveBeenCalledTimes(1);
    expect(
      (nodemailer.createTransport as jest.Mock).mock.calls[0][0],
    ).toMatchObject({
      secure: true,
      port: 465,
    });
  });

  describe('sendApplicationEmail', () => {
    it('sends a single PDF', async () => {
      await build().sendApplicationEmail(
        'party@example.com',
        Buffer.from('a'),
        'a.pdf',
      );

      const mail = transporter.sendMail.mock.calls[0][0];
      expect(mail).toMatchObject({
        from: 'noreply@example.com',
        to: 'party@example.com',
        subject: 'Application',
        text: 'Please find the application attached.',
      });
      expect(mail.attachments).toEqual([
        {
          filename: 'a.pdf',
          content: Buffer.from('a'),
          contentType: 'application/pdf',
        },
      ]);
    });

    it('mentions the party rules when there are extra PDFs', async () => {
      await build().sendApplicationEmail('p@e.com', Buffer.from('a'), 'a.pdf', [
        { filename: 'rules.pdf', content: Buffer.from('r') },
      ]);

      const mail = transporter.sendMail.mock.calls[0][0];
      expect(mail.text).toContain('signed party rules');
      expect(
        mail.attachments.map((a: { filename: string }) => a.filename),
      ).toEqual(['a.pdf', 'rules.pdf']);
    });
  });

  describe('sendApplicantCopyEmail', () => {
    it('uses the single-attachment text', async () => {
      await build().sendApplicantCopyEmail('me@e.com', [
        { filename: 'a.pdf', content: Buffer.from('a') },
      ]);
      const mail = transporter.sendMail.mock.calls[0][0];
      expect(mail.to).toBe('me@e.com');
      expect(mail.text).toContain('Во прилог е Вашата пристапница.');
    });

    it('uses the multi-attachment text', async () => {
      await build().sendApplicantCopyEmail('me@e.com', [
        { filename: 'a.pdf', content: Buffer.from('a') },
        { filename: 'b.pdf', content: Buffer.from('b') },
      ]);
      const mail = transporter.sendMail.mock.calls[0][0];
      expect(mail.text).toContain('согласност со Статутот');
      expect(mail.attachments).toHaveLength(2);
    });
  });

  it('sendSecurityAlertEmail sends the given text to every recipient', async () => {
    await build().sendSecurityAlertEmail(
      ['a@sdl.mk', 'b@sdl.mk'],
      'СДЛ: заклучена сметка',
      'текст',
    );
    expect(transporter.sendMail).toHaveBeenCalledWith({
      from: 'noreply@example.com',
      to: ['a@sdl.mk', 'b@sdl.mk'],
      subject: 'СДЛ: заклучена сметка',
      text: 'текст',
    });
  });

  it('sendStaffInviteEmail sends the link in Macedonian and Serbian', async () => {
    const link = 'https://admin.sdl.org.mk/invite#abc';
    await build().sendStaffInviteEmail(
      'ana@sdl.mk',
      link,
      new Date('2026-12-09T17:30:00Z'),
    );
    const mail = transporter.sendMail.mock.calls[0][0];
    expect(mail.to).toBe('ana@sdl.mk');
    expect(mail.subject).toBe('Покана за СДЛ Администрација');
    expect(mail.text.split(link)).toHaveLength(3);
    // Skopje time, in both languages.
    expect(mail.text).toContain('Врската важи до 09.12.2026');
    expect(mail.text).toContain('18:30');
    expect(mail.text).toContain('Веза важи до');
  });

  it('sendVolunteerNotice sends the office only a link, no personal data', async () => {
    await build().sendVolunteerNotice('https://admin.sdl.org.mk/volunteers');

    const mail = transporter.sendMail.mock.calls[0][0];
    expect(mail.to).toBe('info@sdl.org.mk');
    expect(mail.replyTo).toBeUndefined();
    expect(mail.text).toContain('https://admin.sdl.org.mk/volunteers');
  });

  it('sendContactEmail sends to the party inbox with reply-to', async () => {
    await build().sendContactEmail({
      name: 'Ana',
      email: 'ana@example.com',
      subject: 'support',
      message: 'Hello',
    });

    const mail = transporter.sendMail.mock.calls[0][0];
    expect(mail).toMatchObject({
      to: 'info@sdl.org.mk',
      replyTo: 'ana@example.com',
      subject: 'Contact form: Technical support',
    });
    expect(mail.text).toBe(
      'Name: Ana\nEmail: ana@example.com\nSubject: Technical support\n\nMessage:\nHello',
    );
  });

  it('propagates send failures', async () => {
    transporter.sendMail.mockRejectedValueOnce(new Error('smtp down'));
    await expect(
      build().sendContactEmail({
        name: 'a',
        email: 'a@b.c',
        subject: 'general',
        message: 'm',
      }),
    ).rejects.toThrow('smtp down');
  });
});
