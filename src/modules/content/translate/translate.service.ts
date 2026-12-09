import Anthropic from '@anthropic-ai/sdk';
import {
  BadGatewayException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { TranslateFieldDto } from './dto/translate.dto';
import { TRANSLATE_SYSTEM_PROMPT } from './translate-prompt';

export const ANTHROPIC_CLIENT = Symbol('ANTHROPIC_CLIENT');

export const TRANSLATE_MODEL = 'claude-opus-5-5';

export type Translations = {
  sr: Record<string, string>;
  en: Record<string, string>;
};

// Translates public website content (bios, history, document titles) from
// Macedonian into Serbian and English. Never used for member data: that is
// special-category personal data and stays on the server.
@Injectable()
export class TranslateService {
  private readonly logger = new Logger(TranslateService.name);

  constructor(
    @Inject(ANTHROPIC_CLIENT) private readonly client: Anthropic | null,
  ) {}

  get enabled() {
    return this.client !== null;
  }

  async translate(fields: TranslateFieldDto[]): Promise<Translations> {
    if (!this.client) {
      throw new ServiceUnavailableException('Translation is not configured.');
    }
    const keys = fields.map((field) => field.key);
    const language = {
      type: 'object',
      additionalProperties: false,
      required: keys,
      properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])),
    };
    const input = fields.map(({ key, text, name, max }) => ({
      key,
      text,
      ...(name ? { name: true } : {}),
      ...(max ? { max } : {}),
    }));

    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await this.client.beta.messages.create({
        model: TRANSLATE_MODEL,
        max_tokens: 32_000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: {
          effort: 'low',
          format: {
            type: 'json_schema',
            schema: {
              type: 'object',
              additionalProperties: false,
              required: ['sr', 'en'],
              properties: { sr: language, en: language },
            },
          },
        },
        system: TRANSLATE_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: JSON.stringify(input) }],
      });
    } catch (error) {
      this.logger.error(
        `Translation request failed: ${error instanceof Error ? error.message : error}`,
      );
      throw new BadGatewayException('Translation failed.');
    }

    if (response.stop_reason !== 'end_turn') {
      this.logger.warn(`Translation stopped: ${response.stop_reason}`);
      throw new BadGatewayException('Translation failed.');
    }
    const text = response.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('');
    const result = parse(text, keys);
    if (!result) {
      this.logger.warn('Translation returned an unexpected shape.');
      throw new BadGatewayException('Translation failed.');
    }
    return result;
  }
}

function parse(text: string, keys: string[]): Translations | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const language = (part: unknown) => {
    if (typeof part !== 'object' || part === null) return null;
    const out: Record<string, string> = {};
    for (const key of keys) {
      const text = (part as Record<string, unknown>)[key];
      if (typeof text !== 'string') return null;
      out[key] = text.trim();
    }
    return out;
  };
  const sr = language((value as Translations)?.sr);
  const en = language((value as Translations)?.en);
  return sr && en ? { sr, en } : null;
}
