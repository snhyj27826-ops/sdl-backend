// Two-factor sign-in can be switched off for local development only, with
// TWO_FACTOR_DISABLED=true in the backend's .env. It works only when NODE_ENV
// is exactly "development": a server with NODE_ENV unset, misspelled or
// "production" keeps two-factor on, even with a copied local .env.
export function isTwoFactorDisabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.TWO_FACTOR_DISABLED === 'true' && env.NODE_ENV === 'development';
}
