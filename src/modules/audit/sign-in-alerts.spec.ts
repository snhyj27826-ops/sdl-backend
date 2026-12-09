import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { createMongoTestingModule } from '../../test-utils/mongo-memory';
import { EmailService } from '../email/email.service';
import { User, UserSchema } from '../user/user.schema';
import { AuditEntry, AuditEntrySchema } from './audit.schema';
import { AuditService, NewAuditEntry } from './audit.service';
import {
  ALERT_WINDOW_MINUTES,
  FAILURE_THRESHOLD,
  SignInAlertsService,
} from './sign-in-alerts.service';

jest.setTimeout(120_000);

describe('SignInAlertsService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let audit: AuditService;
  let alerts: SignInAlertsService;
  let users: Model<User>;
  let entries: Model<AuditEntry>;
  const email = { sendSecurityAlertEmail: jest.fn() };

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: AuditEntry.name, schema: AuditEntrySchema },
        { name: User.name, schema: UserSchema },
      ],
      [
        AuditService,
        SignInAlertsService,
        { provide: EmailService, useValue: email },
        {
          provide: ConfigService,
          useValue: { get: () => 'https://admin.example.test/' },
        },
      ],
    );
    audit = db.module.get(AuditService);
    alerts = db.module.get(SignInAlertsService);
    users = db.module.get(getModelToken(User.name));
    entries = db.module.get(getModelToken(AuditEntry.name));
  });

  beforeEach(async () => {
    email.sendSecurityAlertEmail.mockReset().mockResolvedValue(undefined);
    (
      alerts as unknown as { lastThresholdAlertAt: number }
    ).lastThresholdAlertAt = 0;
    const staff = (email: string, permissions: string[], extra = {}) =>
      users.create({
        email,
        password: 'hash',
        role: 'staff',
        permissions,
        ...extra,
      });
    await Promise.all([
      staff('owner@sdl.test', ['all']),
      staff('owner2@sdl.test', ['all']),
      staff('off@sdl.test', ['all'], { disabledAt: new Date() }),
      staff('editor@sdl.test', ['videos']),
      users.create({
        email: 'member@sdl.test',
        password: 'hash',
        role: 'user',
      }),
    ]);
  });
  afterEach(() => db.clear());
  afterAll(() => db.close());

  const event = (action: string, extra: Partial<NewAuditEntry> = {}) =>
    audit
      .record({
        area: 'sign-in',
        action,
        actorEmail: 'editor@sdl.test',
        ip: '203.0.113.7',
        ...extra,
      })
      .then(() => audit.lastAlert);

  const sent = () =>
    email.sendSecurityAlertEmail.mock.calls.map(([to, subject, text]) => ({
      to: [...(to as string[])].sort(),
      subject: subject as string,
      text: text as string,
    }));

  it('emails every active owner when an account locks', async () => {
    await event('locked');

    expect(sent()).toHaveLength(1);
    const [mail] = sent();
    expect(mail.to).toEqual(['owner2@sdl.test', 'owner@sdl.test']);
    expect(mail.subject).toBe('СДЛ: заклучена сметка editor@sdl.test');
    expect(mail.text).toContain('203.0.113.7');
    expect(mail.text).toContain('Налог editor@sdl.test је закључан');
    expect(mail.text).toContain('https://admin.example.test/audit');
  });

  it(`alerts once when failures pass ${FAILURE_THRESHOLD} in ${ALERT_WINDOW_MINUTES} minutes`, async () => {
    for (let i = 0; i < FAILURE_THRESHOLD; i++) {
      await event(i % 2 ? 'wrong-password' : 'wrong-code');
    }
    expect(sent()).toHaveLength(0);

    await event('disabled-account', {
      actorEmail: 'off@sdl.test',
      ip: '198.51.100.1',
    });
    expect(sent()).toHaveLength(1);
    const [mail] = sent();
    expect(mail.subject).toBe(
      `СДЛ: ${FAILURE_THRESHOLD + 1} неуспешни најави за ${ALERT_WINDOW_MINUTES} минути`,
    );
    expect(mail.text).toContain(`  editor@sdl.test: ${FAILURE_THRESHOLD}`);
    expect(mail.text).toContain('  off@sdl.test: 1');
    expect(mail.text).toContain(`  203.0.113.7: ${FAILURE_THRESHOLD}`);
    expect(mail.text).toContain('  198.51.100.1: 1');

    // Further failures within the hour do not send again.
    await event('wrong-password');
    await event('wrong-password');
    expect(sent()).toHaveLength(1);
  });

  it('counts only failures from the last hour', async () => {
    const old = new Date(Date.now() - (ALERT_WINDOW_MINUTES + 1) * 60_000);
    await entries.insertMany(
      Array.from({ length: FAILURE_THRESHOLD }, () => ({
        at: old,
        area: 'sign-in',
        action: 'wrong-password',
      })),
    );
    await event('wrong-password');
    expect(sent()).toHaveLength(0);
  });

  it('ignores successful sign-ins and other areas', async () => {
    for (let i = 0; i <= FAILURE_THRESHOLD; i++) {
      await event('signed-in');
    }
    await audit.record({ area: 'videos', action: 'locked' });
    await audit.lastAlert;
    expect(sent()).toHaveLength(0);
  });

  it('never fails the sign-in when the mail cannot be sent', async () => {
    const log = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    email.sendSecurityAlertEmail.mockRejectedValue(new Error('SMTP down'));

    await expect(event('locked')).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(
      'Could not send sign-in alert for locked',
      expect.stringContaining('SMTP down'),
    );
    expect(await entries.countDocuments({ action: 'locked' })).toBe(1);
    log.mockRestore();
  });

  it('only logs when there is no owner to tell', async () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    await users.deleteMany({ permissions: 'all' });

    await event('locked');
    expect(sent()).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith(
      'No owner to alert: СДЛ: заклучена сметка editor@sdl.test',
    );
    warn.mockRestore();
  });
});
