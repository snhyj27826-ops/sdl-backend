import { corsOrigins, DEV_ORIGINS, SDL_ORIGINS } from './cors-origins';

describe('corsOrigins', () => {
  it('allows only the SDL sites outside development', () => {
    expect(corsOrigins({})).toEqual(SDL_ORIGINS);
    expect(corsOrigins({ NODE_ENV: 'production' })).toEqual(SDL_ORIGINS);
  });

  it('adds localhost on any port in development', () => {
    expect(corsOrigins({ NODE_ENV: 'development' })).toEqual([
      ...SDL_ORIGINS,
      ...DEV_ORIGINS,
    ]);
    const [localhost] = DEV_ORIGINS;
    for (const origin of [
      'http://localhost:4200',
      'http://localhost:55252',
      'http://127.0.0.1:4300',
    ]) {
      expect(localhost.test(origin)).toBe(true);
    }
    for (const origin of [
      'https://localhost:4200',
      'http://localhost',
      'http://localhost:4200.evil.example',
      'http://evil.example/localhost:4200',
    ]) {
      expect(localhost.test(origin)).toBe(false);
    }
  });

  it('adds CORS_ORIGINS, trimmed and without repeats', () => {
    expect(
      corsOrigins({
        CORS_ORIGINS: ' https://a.example/ ,, https://sdl.org.mk',
      }),
    ).toEqual([...SDL_ORIGINS, 'https://a.example']);
  });
});
