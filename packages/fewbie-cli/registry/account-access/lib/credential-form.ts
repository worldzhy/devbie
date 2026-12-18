/**
 * Field rules shared by the sign-in and password-recovery pages, so the email
 * pattern, the verification-code length and the resend cooldown have one copy.
 */

/** Address shape both pages accept before calling the host. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Digits a verification code carries. */
export const VERIFICATION_CODE_LENGTH = 6;

/** Resend cooldown when the backend reports none. */
export const DEFAULT_RESEND_SECONDS = 60;

export function isEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value);
}

/**
 * Outcome of a verification-code request. Only the cooldown is transport
 * specific: failures throw, so the caller reports one error channel.
 */
export interface SendCodeResult {
  /** Resend cooldown reported by the backend; defaults to 60 seconds. */
  secondsOfCountdown?: number;
}
