import Anthropic from '@anthropic-ai/sdk';
import {
  BadGatewayException,
  ExecutionContext,
  ServiceUnavailableException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Permission, Role } from '../../auth/roles.enum';
import { TranslateDto } from './dto/translate.dto';
import { TranslateController, TranslatorGuard } from './translate.controller';
import { TRANSLATE_MODEL, TranslateService } from './translate.service';

const fields = [
  { key: 'fullName', text: 'Саша Богдановиќ', name: true, max: 120 },
  { key: 'biography', text: 'Био **мк**' },
];

const reply = (
  body: unknown,
  stop_reason: string = 'end_turn',
): Partial<Anthropic.Beta.BetaMessage> => ({
  stop_reason: stop_reason as Anthropic.Beta.BetaMessage['stop_reason'],
  content: [
    { type: 'text', text: JSON.stringify(body), citations: null },
  ] as Anthropic.Beta.BetaMessage['content'],
});

const fakeClient = (result: unknown) => {
  const create = jest.fn(() =>
    result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
  );
  return {
    create,
    client: { beta: { messages: { create } } } as unknown as Anthropic,
  };
};

describe('TranslateDto', () => {
  const errors = (body: unknown) =>
    validateSync(plainToInstance(TranslateDto, body) as object, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

  it('accepts a list of named fields', () => {
    expect(errors({ fields })).toEqual([]);
  });

  it('refuses empty, oversized, duplicate or oddly named fields', () => {
    expect(errors({ fields: [] })).not.toEqual([]);
    expect(errors({ fields: [{ key: 'title', text: '  ' }] })).not.toEqual([]);
    expect(
      errors({ fields: [{ key: 'title', text: 'x'.repeat(10_001) }] }),
    ).not.toEqual([]);
    expect(errors({ fields: [fields[1], fields[1]] })).not.toEqual([]);
    expect(errors({ fields: [{ key: 'a.b', text: 'x' }] })).not.toEqual([]);
    expect(
      errors({
        fields: Array.from({ length: 6 }, (_, i) => ({
          key: `k${'x'.repeat(i)}`,
          text: 'x',
        })),
      }),
    ).not.toEqual([]);
    expect(
      errors({ fields: [{ key: 'title', text: 'x', extra: 1 }] }),
    ).not.toEqual([]);
  });
});

describe('TranslatorGuard', () => {
  const allows = (user: unknown) =>
    new TranslatorGuard().canActivate({
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as ExecutionContext);

  it('lets in staff who edit website content', () => {
    for (const permissions of [
      [Permission.Documents],
      [Permission.Organization],
      [Permission.History],
      ['all'],
    ]) {
      expect(allows({ role: Role.Staff, permissions })).toBe(true);
    }
  });

  it('keeps out members-only staff and website users', () => {
    expect(
      allows({ role: Role.Staff, permissions: [Permission.Members] }),
    ).toBe(false);
    expect(allows({ role: Role.User, permissions: [Permission.History] })).toBe(
      false,
    );
    expect(allows(undefined)).toBe(false);
  });
});

describe('TranslateService', () => {
  const translations = {
    sr: { fullName: 'Саша Богдановић', biography: 'Био **ср** ' },
    en: { fullName: 'Sasha Bogdanovic', biography: 'Bio **en**' },
  };

  it('is off without an API key', async () => {
    const service = new TranslateService(null);
    expect(service.enabled).toBe(false);
    await expect(service.translate(fields)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('asks for every field in Serbian and English and returns them trimmed', async () => {
    const { client, create } = fakeClient(reply(translations));
    const service = new TranslateService(client);

    expect(await service.translate(fields)).toEqual({
      sr: { fullName: 'Саша Богдановић', biography: 'Био **ср**' },
      en: translations.en,
    });

    const params = (create.mock.calls[0] as unknown[])[0] as Record<
      string,
      any
    >;
    expect(params.model).toBe(TRANSLATE_MODEL);
    expect(params.fallbacks).toBe('default');
    expect(params.output_config.format.schema.properties.sr.required).toEqual([
      'fullName',
      'biography',
    ]);
    expect(JSON.parse(params.messages[0].content)).toEqual([
      { key: 'fullName', text: 'Саша Богдановиќ', name: true, max: 120 },
      { key: 'biography', text: 'Био **мк**' },
    ]);
  });

  it('fails cleanly on an API error, a refusal or a missing field', async () => {
    for (const result of [
      new Error('network'),
      reply(translations, 'refusal'),
      reply(translations, 'max_tokens'),
      reply({ sr: translations.sr, en: { fullName: 'x' } }),
    ]) {
      const service = new TranslateService(fakeClient(result).client);
      await expect(service.translate(fields)).rejects.toThrow(
        BadGatewayException,
      );
    }
  });
});

describe('TranslateController', () => {
  it('reports whether translation is on and passes the fields on', async () => {
    const { client, create } = fakeClient(
      reply({ sr: { title: 'ср' }, en: { title: 'en' } }),
    );
    const controller = new TranslateController(new TranslateService(client));
    expect(controller.status()).toEqual({ enabled: true });
    expect(
      await controller.translate({ fields: [{ key: 'title', text: 'мк' }] }),
    ).toEqual({ sr: { title: 'ср' }, en: { title: 'en' } });
    expect(create).toHaveBeenCalledTimes(1);
    expect(
      new TranslateController(new TranslateService(null)).status(),
    ).toEqual({ enabled: false });
  });
});
