// Wrong authenticator codes in a row before an account is locked, and for
// how long. In their own file so the audit alerts can use them without
// importing the 2FA service.
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;
