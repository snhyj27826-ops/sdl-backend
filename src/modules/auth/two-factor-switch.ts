// Two-factor sign-in can be switched off for local development only, with
// TWO_FACTOR_DISABLED=true in the backend's .env. It is ignored whenever
// NODE_ENV is "production", so a copied .env cannot turn it off on a server.
export function isTwoFactorDisabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.TWO_FACTOR_DISABLED === 'true' && env.NODE_ENV !== 'production';
}
