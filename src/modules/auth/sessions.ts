// Every login token carries the account's session version (`sv`), and each
// request checks it against the database. Raising the version ends every
// open session of the account at its next request: on sign-out, a new
// password, a new password link, a 2FA reset, or turning the account off.

// Add to an update document, next to its $set: `{ $set: …, ...END_SESSIONS }`.
export const END_SESSIONS = { $inc: { sessionVersion: 1 } } as const;

// Accounts from before session versions count as version 0.
export function sessionVersion(
  user: { sessionVersion?: number } | null | undefined,
): number {
  return user?.sessionVersion ?? 0;
}
