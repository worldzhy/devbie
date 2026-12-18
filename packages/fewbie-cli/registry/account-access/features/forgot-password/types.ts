import type { ReactNode } from "react";

import type { SendCodeResult } from "../../lib/credential-form";

export type { SendCodeResult };

/**
 * Every string the page renders. The host supplies translated copy; the module
 * owns no user-facing text of its own.
 */
export interface ForgotPasswordLabels {
  forgotTitle: string;
  forgotDescription: string;
  forgotEmailLabel: string;
  forgotCodeLabel: string;
  forgotNewPasswordLabel: string;
  forgotGetCode: string;
  forgotResetButton: string;
  forgotBack: string;
  forgotClearEmail: string;
  forgotClearCode: string;
  forgotClearPassword: string;
  forgotShowPassword: string;
  forgotHidePassword: string;
  forgotInvalidEmail: string;
  forgotEmailRequired: string;
  forgotCodeDigits: string;
  forgotCodeRequired: string;
  forgotPasswordRule: string;
  forgotPasswordRequired: string;
  forgotRequestFailed: string;
  forgotResetFailed: string;
  forgotPasswordRequirements: string;
  forgotPasswordRuleLength: string;
  forgotPasswordRuleLowercase: string;
  forgotPasswordRuleUppercase: string;
  forgotPasswordRuleNumber: string;
  forgotPasswordRuleSymbol: string;
}

export interface ForgotPasswordInput {
  email: string;
  verificationCode: string;
  newPassword: string;
}

/**
 * Host-owned transport. The module never calls fetch, a router or a toast
 * library: the host decides how to reach its backend and what to do after a
 * successful reset. Failures throw, so the page and its host share one error
 * channel.
 */
export interface ForgotPasswordPort {
  sendVerificationCode(email: string): Promise<SendCodeResult>;
  resetPassword(input: ForgotPasswordInput): Promise<void>;
}

export interface ForgotPasswordProps {
  labels: ForgotPasswordLabels;
  port: ForgotPasswordPort;
  /** Email carried over from the sign-in page, used to seed the form. */
  initialEmail?: string;
  /** Persistent banners, host-styled. */
  notices?: ReactNode;
  /** Called after a verification code was sent; the host may toast. */
  onCodeSent?: () => void;
  /** Called after a successful reset; the host navigates. */
  onReset?: () => void;
  /** Renders the back link when provided; the host navigates. */
  onBack?: () => void;
  /** Hands failed requests to the host instead of rendering the inline error. */
  onError?: (message: string) => void;
}
