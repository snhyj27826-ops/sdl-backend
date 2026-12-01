import { BadRequestException, Logger, StreamableFile } from '@nestjs/common';
import { ApplicationEmailRetryService } from './application-email-retry.service';
import { ApplicationController } from './application-form.controller';

describe('ApplicationController', () => {
  const applicationService = {
    create: jest.fn().mockResolvedValue({ ok: true }),
  };
  const partyRulesPdfService = { generatePartyRulesPreview: jest.fn() };
  const controller = new ApplicationController(
    applicationService as never,
    partyRulesPdfService as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  it('create delegates to the service', async () => {
    await expect(
      controller.create({ firstName: 'A' } as never),
    ).resolves.toEqual({ ok: true });
  });

  it('streams the preview PDF', async () => {
    partyRulesPdfService.generatePartyRulesPreview.mockResolvedValue(
      Buffer.from('%PDF'),
    );

    const file = await controller.previewPartyRules({ firstName: 'A' });

    expect(file).toBeInstanceOf(StreamableFile);
    expect(file.getHeaders().type).toBe('application/pdf');
  });

  it('treats a missing body as an empty form', async () => {
    partyRulesPdfService.generatePartyRulesPreview.mockResolvedValue(
      Buffer.from('%PDF'),
    );
    await controller.previewPartyRules(undefined as never);
    expect(partyRulesPdfService.generatePartyRulesPreview).toHaveBeenCalledWith(
      {},
    );
  });

  it('surfaces signature errors to the client', async () => {
    partyRulesPdfService.generatePartyRulesPreview.mockRejectedValue(
      new Error('Invalid signature data URL.'),
    );
    await expect(controller.previewPartyRules({})).rejects.toThrow(
      new BadRequestException('Invalid signature data URL.'),
    );
  });

  it('hides other errors behind a generic message', async () => {
    partyRulesPdfService.generatePartyRulesPreview.mockRejectedValue(
      new Error('ENOENT template'),
    );
    await expect(controller.previewPartyRules({})).rejects.toThrow(
      'Could not generate the party rules preview.',
    );

    partyRulesPdfService.generatePartyRulesPreview.mockRejectedValue('weird');
    await expect(controller.previewPartyRules({})).rejects.toThrow(
      'Could not generate the party rules preview.',
    );
  });
});

describe('ApplicationEmailRetryService', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.useRealTimers());

  const FIVE_MINUTES = 5 * 60 * 1000;

  it('retries pending emails every five minutes until destroyed', async () => {
    const applicationService = {
      retryPendingEmails: jest.fn().mockResolvedValue(undefined),
    };
    const service = new ApplicationEmailRetryService(
      applicationService as never,
    );

    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(FIVE_MINUTES);
    expect(applicationService.retryPendingEmails).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(FIVE_MINUTES);
    expect(applicationService.retryPendingEmails).toHaveBeenCalledTimes(2);

    service.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(FIVE_MINUTES * 3);
    expect(applicationService.retryPendingEmails).toHaveBeenCalledTimes(2);
  });

  it('skips a tick while the previous run is still going', async () => {
    let finish!: () => void;
    const applicationService = {
      retryPendingEmails: jest
        .fn()
        .mockImplementation(
          () => new Promise<void>((resolve) => (finish = resolve)),
        ),
    };
    const service = new ApplicationEmailRetryService(
      applicationService as never,
    );

    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(FIVE_MINUTES * 2);
    expect(applicationService.retryPendingEmails).toHaveBeenCalledTimes(1);

    finish();
    await jest.advanceTimersByTimeAsync(FIVE_MINUTES);
    expect(applicationService.retryPendingEmails).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
  });

  it('logs failures and keeps running', async () => {
    const applicationService = {
      retryPendingEmails: jest
        .fn()
        .mockRejectedValueOnce(new Error('db down'))
        .mockResolvedValue(undefined),
    };
    const service = new ApplicationEmailRetryService(
      applicationService as never,
    );

    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(FIVE_MINUTES);
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      'Email retry run failed',
      expect.any(Error),
    );

    await jest.advanceTimersByTimeAsync(FIVE_MINUTES);
    expect(applicationService.retryPendingEmails).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
  });
});
