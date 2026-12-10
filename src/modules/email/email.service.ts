import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

@Injectable()
export class EmailService implements OnModuleInit {
  private readonly logger = new Logger(EmailService.name);
  private transporter?: ReturnType<typeof nodemailer.createTransport>;

  constructor(private readonly configService: ConfigService) {}

  // Surfaces SMTP misconfiguration (missing env, blocked port, bad login) at
  // startup instead of only when an applicant submits. Never blocks startup.
  async onModuleInit(): Promise<void> {
    const host = this.configService.get<string>('SMTP_HOST');
    const port = this.configService.get<string>('SMTP_PORT');
    try {
      await this.getTransporter().verify();
      this.logger.log(`SMTP ready (${host}:${port})`);
    } catch (error) {
      const { code, message } = error as { code?: string; message?: string };
      this.logger.error(
        `SMTP check failed (${host}:${port}): ${code ?? ''} ${message ?? String(error)}`,
      );
    }
  }

  private getTransporter() {
    if (!this.transporter) {
      const port = Number(this.configService.getOrThrow<string>('SMTP_PORT'));
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('SMTP_PORT must be a valid TCP port');
      }

      const secureValue = this.configService.getOrThrow<string>('SMTP_SECURE');
      if (secureValue !== 'true' && secureValue !== 'false') {
        throw new Error('SMTP_SECURE must be either true or false');
      }

      this.transporter = nodemailer.createTransport({
        host: this.configService.getOrThrow<string>('SMTP_HOST'),
        port,
        secure: secureValue === 'true',
        auth: {
          user: this.configService.getOrThrow<string>('SMTP_USER'),
          pass: this.configService.getOrThrow<string>('SMTP_PASSWORD'),
        },
      });
    }

    return this.transporter;
  }

  private getFromAddress(): string {
    return this.configService.getOrThrow<string>('SMTP_FROM');
  }

  async sendApplicationEmail(
    to: string,
    pdfBuffer: Buffer,
    filename: string,
    additionalPdfs: { filename: string; content: Buffer }[] = [],
  ): Promise<void> {
    const pdfs = [{ filename, content: pdfBuffer }, ...additionalPdfs];

    await this.getTransporter().sendMail({
      from: this.getFromAddress(),
      to,
      subject: 'Application',
      text:
        pdfs.length > 1
          ? 'Please find the application and the signed party rules agreement attached.'
          : 'Please find the application attached.',
      attachments: pdfs.map((pdf) => ({
        filename: pdf.filename,
        content: pdf.content,
        contentType: 'application/pdf',
      })),
    });
  }

  // Confirmation copy for the applicant, with the same PDFs the party receives.
  async sendApplicantCopyEmail(
    to: string,
    pdfs: { filename: string; content: Buffer }[],
  ): Promise<void> {
    await this.getTransporter().sendMail({
      from: this.getFromAddress(),
      to,
      subject: 'Вашата пристапница во СДЛ',
      text: [
        'Ви благодариме за поднесената пристапница.',
        '',
        pdfs.length > 1
          ? 'Во прилог се Вашата пристапница и потпишаната согласност со Статутот на партијата.'
          : 'Во прилог е Вашата пристапница.',
      ].join('\n'),
      attachments: pdfs.map((pdf) => ({
        filename: pdf.filename,
        content: pdf.content,
        contentType: 'application/pdf',
      })),
    });
  }

  // Invitation to sdl-admin: a link to choose a password. In Macedonian,
  // then Serbian, like the rest of sdl-admin.
  async sendStaffInviteEmail(
    to: string,
    link: string,
    expiresAt: Date,
  ): Promise<void> {
    const until = expiresAt.toLocaleString('mk-MK', {
      timeZone: 'Europe/Skopje',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    await this.getTransporter().sendMail({
      from: this.getFromAddress(),
      to,
      subject: 'Покана за СДЛ Администрација',
      text: [
        'Добивте пристап до СДЛ Администрација.',
        'Отворете ја врската за да ја изберете Вашата лозинка:',
        '',
        link,
        '',
        `Врската важи до ${until} и може да се искористи само еднаш.`,
        'Потоа најавете се и поставете Google Authenticator на телефонот.',
        'Ако не ја очекувавте оваа порака, не правете ништо.',
        '',
        '---',
        '',
        'Добили сте приступ СДЛ Администрацији.',
        'Отворите везу да бисте изабрали своју лозинку:',
        '',
        link,
        '',
        `Веза важи до ${until} и може се искористити само једном.`,
        'Затим се пријавите и подесите Google Authenticator на телефону.',
        'Ако нисте очекивали ову поруку, не радите ништа.',
      ].join('\n'),
    });
  }

  // Security alert for the owners, e.g. a locked account. Already written
  // in Macedonian and Serbian by the caller.
  async sendSecurityAlertEmail(
    to: string[],
    subject: string,
    text: string,
  ): Promise<void> {
    await this.getTransporter().sendMail({
      from: this.getFromAddress(),
      to,
      subject,
      text,
    });
  }

  // Only a link: the sign-up itself is personal data and stays in sdl-admin.
  async sendVolunteerNotice(adminLink: string): Promise<void> {
    await this.getTransporter().sendMail({
      from: this.getFromAddress(),
      to: 'info@sdl.org.mk',
      subject: 'Нов волонтер / New volunteer sign-up',
      text: [
        'Некој се пријави како волонтер преку веб-страницата.',
        `Погледнете ја пријавата во sdl-admin: ${adminLink}`,
        '',
        'Someone signed up as a volunteer on the website.',
        `See the sign-up in sdl-admin: ${adminLink}`,
      ].join('\n'),
    });
  }

  async sendContactEmail(data: {
    name: string;
    email: string;
    subject: string;
    message: string;
  }): Promise<void> {
    const subjectLabels: Record<string, string> = {
      general: 'General questions',
      support: 'Technical support',
      collaboration: 'Collaboration',
      feedback: 'Feedback',
    };

    await this.getTransporter().sendMail({
      from: this.getFromAddress(),
      to: 'info@sdl.org.mk',
      replyTo: data.email,
      subject: `Contact form: ${subjectLabels[data.subject]}`,
      text: [
        `Name: ${data.name}`,
        `Email: ${data.email}`,
        `Subject: ${subjectLabels[data.subject]}`,
        '',
        'Message:',
        data.message,
      ].join('\n'),
    });
  }
}
