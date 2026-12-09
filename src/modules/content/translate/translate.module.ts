import Anthropic from '@anthropic-ai/sdk';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TranslateController, TranslatorGuard } from './translate.controller';
import { ANTHROPIC_CLIENT, TranslateService } from './translate.service';

@Module({
  controllers: [TranslateController],
  providers: [
    TranslateService,
    TranslatorGuard,
    {
      provide: ANTHROPIC_CLIENT,
      inject: [ConfigService],
      // Without a key the feature is off and sdl-admin hides the button.
      useFactory: (config: ConfigService) => {
        const apiKey = config.get<string>('ANTHROPIC_API_KEY');
        return apiKey ? new Anthropic({ apiKey, timeout: 120_000 }) : null;
      },
    },
  ],
})
export class TranslateModule {}
