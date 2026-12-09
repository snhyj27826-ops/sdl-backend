import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ALL_PERMISSIONS, Role } from '../auth/roles.enum';
import { LOCK_MINUTES, MAX_FAILED_ATTEMPTS } from '../auth/lockout';
import { EmailService } from '../email/email.service';
import { User } from '../user/user.schema';
import { AuditEntry } from './audit.schema';
import type { NewAuditEntry } from './audit.service';

// Sign-in events that count as a failure.
export const FAILURE_ACTIONS = [
  'wrong-password',
  'wrong-code',
  'disabled-account',
] as const;

// More failures than this within ALERT_WINDOW_MINUTES, across all staff
// accounts, send one alert. After that, at most one such alert per window.
export const FAILURE_THRESHOLD = 10;
export const ALERT_WINDOW_MINUTES = 60;

const DEFAULT_ADMIN_URL = 'https://admin.sdl.org.mk';

// Emails every owner (`all` permission, account on) about a locked account,
// or about many failed sign-ins in the last hour. Never throws: an alert
// that cannot be sent is only logged, and sign-in goes on as usual.
@Injectable()
export class SignInAlertsService {
  private readonly logger = new Logger(SignInAlertsService.name);
  private lastThresholdAlertAt = 0;

  constructor(
    @InjectModel(AuditEntry.name) private readonly entries: Model<AuditEntry>,
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly email: EmailService,
    private readonly config: ConfigService,
  ) {}

  async onSignInEvent(entry: NewAuditEntry): Promise<void> {
    try {
      if (entry.action === 'locked') {
        await this.send(this.lockedMessage(entry));
      } else if (
        (FAILURE_ACTIONS as readonly string[]).includes(entry.action)
      ) {
        await this.checkThreshold();
      }
    } catch (error) {
      this.logger.error(
        `Could not send sign-in alert for ${entry.action}`,
        (error as Error).stack,
      );
    }
  }

  private async checkThreshold() {
    const windowMs = ALERT_WINDOW_MINUTES * 60_000;
    const now = Date.now();
    if (now - this.lastThresholdAlertAt < windowMs) {
      return;
    }
    const failures = await this.entries
      .find({
        area: 'sign-in',
        action: { $in: FAILURE_ACTIONS },
        at: { $gte: new Date(now - windowMs) },
      })
      .select('actorEmail ip')
      .lean()
      .exec();
    if (failures.length <= FAILURE_THRESHOLD) {
      return;
    }
    // Set before sending, so failures arriving meanwhile do not send twice.
    this.lastThresholdAlertAt = now;
    await this.send(this.thresholdMessage(failures));
  }

  private async send(message: { subject: string; text: string }) {
    const owners = await this.users
      .find({
        role: Role.Staff,
        permissions: ALL_PERMISSIONS,
        disabledAt: { $exists: false },
      })
      .select('email')
      .lean()
      .exec();
    const to = owners.map((owner) => owner.email).filter(Boolean);
    if (!to.length) {
      this.logger.warn(`No owner to alert: ${message.subject}`);
      return;
    }
    await this.email.sendSecurityAlertEmail(to, message.subject, message.text);
  }

  private lockedMessage(entry: NewAuditEntry) {
    const account = entry.actorEmail ?? '?';
    const ip = entry.ip ?? '?';
    const at = skopjeTime(new Date());
    return {
      subject: `СДЛ: заклучена сметка ${account}`,
      text: [
        `Сметката ${account} е заклучена ${LOCK_MINUTES} минути по ${MAX_FAILED_ATTEMPTS} погрешни кодови од апликацијата за потврда.`,
        `Време: ${at}`,
        `IP-адреса: ${ip}`,
        '',
        'Кодот се бара дури по точна лозинка. Ако тоа не бил сопственикот на сметката,',
        'некој ја знае лозинката: испратете нова покана за лозинка од „Администратори“',
        'или исклучете ја сметката.',
        '',
        `Дневник на промени: ${this.auditLink()}`,
        '',
        '---',
        '',
        `Налог ${account} је закључан ${LOCK_MINUTES} минута после ${MAX_FAILED_ATTEMPTS} погрешних кодова из апликације за потврду.`,
        `Време: ${at}`,
        `IP адреса: ${ip}`,
        '',
        'Код се тражи тек после тачне лозинке. Ако то није био власник налога,',
        'неко зна лозинку: пошаљите нову позивницу за лозинку из „Администратори“',
        'или искључите налог.',
        '',
        `Дневник промена: ${this.auditLink()}`,
      ].join('\n'),
    };
  }

  private thresholdMessage(failures: { actorEmail?: string; ip?: string }[]) {
    const accounts = tally(failures.map((f) => f.actorEmail ?? '?'));
    const ips = tally(failures.map((f) => f.ip ?? '?'));
    const at = skopjeTime(new Date());
    return {
      subject: `СДЛ: ${failures.length} неуспешни најави за ${ALERT_WINDOW_MINUTES} минути`,
      text: [
        `Во последните ${ALERT_WINDOW_MINUTES} минути (до ${at}) имало ${failures.length} неуспешни најави на администраторски сметки.`,
        '',
        'Сметки:',
        ...accounts,
        '',
        'IP-адреси:',
        ...ips,
        '',
        `Следна ваква порака најрано за ${ALERT_WINDOW_MINUTES} минути.`,
        `Дневник на промени: ${this.auditLink()}`,
        '',
        '---',
        '',
        `У последњих ${ALERT_WINDOW_MINUTES} минута (до ${at}) било је ${failures.length} неуспешних пријава на администраторске налоге.`,
        '',
        'Налози:',
        ...accounts,
        '',
        'IP адресе:',
        ...ips,
        '',
        `Следећа оваква порука најраније за ${ALERT_WINDOW_MINUTES} минута.`,
        `Дневник промена: ${this.auditLink()}`,
      ].join('\n'),
    };
  }

  private auditLink() {
    const base = (
      this.config.get<string>('ADMIN_URL') ?? DEFAULT_ADMIN_URL
    ).replace(/\/+$/, '');
    return `${base}/audit`;
  }
}

// "  a@sdl.mk: 7" lines, most frequent first, at most 10.
function tally(values: string[]): string[] {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  const lines = sorted.slice(0, 10).map(([value, n]) => `  ${value}: ${n}`);
  if (sorted.length > 10) {
    lines.push(`  … +${sorted.length - 10}`);
  }
  return lines;
}

function skopjeTime(date: Date) {
  return date.toLocaleString('mk-MK', {
    timeZone: 'Europe/Skopje',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
