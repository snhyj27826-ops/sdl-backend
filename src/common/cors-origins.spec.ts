import { corsOrigins, DEV_ORIGINS, SDL_ORIGINS } from './cors-origins';

describe('corsOrigins', () => {
  it('allows only the SDL sites outside development', () => {
    expect(corsOrigins({})).toEqual(SDL_ORIGINS);
    expect(corsOrigins({ NODE_ENV: 'production' })).toEqual(SDL_ORIGINS);
  });

  it('adds localhost in development', () => {
    expect(corsOrigins({ NODE_ENV: 'development' })).toEqual([
      ...SDL_ORIGINS,
      ...DEV_ORIGINS,
    ]);
  });

  it('adds CORS_ORIGINS, trimmed and without repeats', () => {
    expect(
      corsOrigins({
        CORS_ORIGINS: ' https://a.example/ ,, https://sdl.org.mk',
      }),
    ).toEqual([...SDL_ORIGINS, 'https://a.example']);
  });
});
