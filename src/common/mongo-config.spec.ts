import { ConfigService } from '@nestjs/config';
import { mongoConfig } from './mongo-config';

const config = (values: Record<string, string>) =>
  ({
    get: (key: string, fallback?: string) => values[key] ?? fallback,
    getOrThrow: (key: string) => {
      if (!values[key]) throw new Error(`${key} missing`);
      return values[key];
    },
  }) as unknown as ConfigService;

describe('mongoConfig', () => {
  it('uses the cloud URI in production', () => {
    expect(
      mongoConfig(
        config({
          NODE_ENV: 'production',
          MONGO_URI: 'mongodb://cloud',
          DB_NAME: 'sdl',
        }),
      ),
    ).toEqual({ uri: 'mongodb://cloud', dbName: 'sdl' });
    expect(() => mongoConfig(config({ NODE_ENV: 'production' }))).toThrow();
  });

  it('uses the local URI otherwise', () => {
    expect(mongoConfig(config({}))).toEqual({
      uri: 'mongodb://localhost:27017',
      dbName: undefined,
    });
    expect(mongoConfig(config({ MONGO_URI_LOCAL: 'mongodb://x' })).uri).toBe(
      'mongodb://x',
    );
  });
});
