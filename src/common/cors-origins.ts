// Browser origins allowed to call the API from another site.
//
// In production nothing needs this: the website, internal-dev and sdl-admin
// all reach the API as /api on their own domain, through nginx. The SDL
// domains are listed anyway, in case a page ever calls the API by its full
// address. Local development is cross-origin (Angular on any port, as some
// editors pick a random one; the API on :3000), so localhost on any port is
// allowed only when NODE_ENV is "development". CORS_ORIGINS adds more,
// comma-separated.
export const SDL_ORIGINS = [
  'https://sdl.org.mk',
  'https://www.sdl.org.mk',
  'https://internal-dev.sdl.org.mk',
  'https://admin.sdl.org.mk',
];
export const DEV_ORIGINS = [/^http:\/\/(localhost|127\.0\.0\.1):\d+$/];

export function corsOrigins(
  env: Record<string, string | undefined> = process.env,
): (string | RegExp)[] {
  const extra = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const dev = env.NODE_ENV === 'development' ? DEV_ORIGINS : [];
  return [...new Set([...SDL_ORIGINS, ...dev, ...extra])];
}
