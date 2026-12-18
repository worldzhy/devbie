import type { ReactNode } from "react";

import type { SendCodeResult } from "../../lib/credential-form";
import type { LoginProviderId, LoginProviderLocale } from "../../lib/login-providers";

export type { LoginProviderId, LoginProviderLocale, SendCodeResult };

/**
 * Built-in credential methods the host may offer. The catalog is a closed set:
 * a new method is a registry change, not a host override.
 */
export type LoginMethod = "password" | "verificationCode";

/**
 * Every string the page renders. The host supplies translated copy; the module
 * owns no user-facing text of its own, so a host that follows the fewbie
 * i18n rule (display copy lives in the host message files) stays compliant.
 */
export interface LoginLabels {
  loginTitle: string;
  loginDescription: string;
  loginTabPassword: string;
  loginTabVerificationCode: string;
  loginEmail: string;
  loginPassword: string;
  /** Rendered as a link beside the password label when `onForgotPassword` is set. */
  loginForgotPassword?: string;
  loginSubmit: string;
  loginVerificationCode: string;
  loginGetCode: string;
  loginOrContinueWith: string;
  loginBack: string;
  loginClearEmail: string;
  loginClearPassword: string;
  loginHidePassword: string;
  loginShowPassword: string;
  loginClearCode: string;
  loginInvalidEmail: string;
  loginEmailRequired: string;
  loginPasswordMin: string;
  loginPasswordRequired: string;
  loginCodeDigits: string;
  loginCodeRequired: string;
  loginInvalidCredentials: string;
  loginFailed: string;
  loginTotpLabel: string;
  loginTotpHint: string;
  loginTotpSubmit: string;
}

/**
 * One third-party sign-in entry. The button itself belongs to the module: the
 * brand mark and the brand name come from the `loginProviders` catalog, so the
 * host only picks which providers it supports, in what order, and where each
 * one starts its handshake.
 */
export interface LoginOAuthProvider {
  id: LoginProviderId;
  /** Absolute URL of the provider's backend entry point. */
  href: string;
}

export interface LoginCredentials {
  account: string;
  password: string;
}

export interface LoginVerificationCode {
  account: string;
  verificationCode: string;
}

/** Second factor for a sign-in the backend already accepted. */
export interface LoginTotpChallenge {
  totpToken: string;
  code: string;
}

/**
 * Outcome of a sign-in attempt. Exactly one branch holds: a finished session, a
 * pending second factor, or a backend rejection. Transport failures throw and
 * never produce a branch, so the caller has one error channel.
 */
export type LoginResult =
  { status: "signedIn" } | { status: "multiFactorRequired"; totpToken: string } | { status: "rejected" };

/**
 * Host-owned transport and side effects. The module never calls fetch or the
 * router: the host decides how to reach its backend and where to navigate.
 */
export interface LoginPort {
  signIn(input: LoginCredentials | LoginVerificationCode | LoginTotpChallenge): Promise<LoginResult>;
  sendVerificationCode(email: string): Promise<SendCodeResult>;
}

interface LoginPageBaseProps {
  labels: LoginLabels;
  port: LoginPort;
  /** Persistent banners (pending approval, disabled account, ...), host-styled. */
  notices?: ReactNode;
  /** Host-rendered region above the method tabs (existing session, promos). */
  beforeMethods?: ReactNode;
  /** Language of the bundled provider brand names; defaults to "en". */
  locale?: LoginProviderLocale;
  /** Called after a successful sign-in; the host navigates. */
  onSignedIn?: () => void;
  /** Called after a verification code was sent; the host may toast. */
  onCodeSent?: () => void;
  /**
   * Hands failed requests to the host instead of rendering the inline error
   * paragraph. The host may toast, matching its own feedback conventions.
   */
  onError?: (message: string) => void;
  /** Navigates to the password-recovery flow, seeded with the typed email. */
  onForgotPassword?: (email: string) => void;
}

/** The default page: either method may be closed, the third-party list may be empty. */
interface LoginMethodsOptional {
  /** Built-in methods in tab order; omitted means both, `[]` means the page has none. */
  methods?: readonly [LoginMethod, ...LoginMethod[]];
  /** Third-party providers; the divider is hidden when empty. */
  oauthProviders?: readonly LoginOAuthProvider[];
}

/** A page with no built-in method still needs one working entry point. */
interface LoginMethodsEmpty {
  methods: readonly [];
  oauthProviders: readonly [LoginOAuthProvider, ...LoginOAuthProvider[]];
}

export type LoginPageProps = LoginPageBaseProps & (LoginMethodsOptional | LoginMethodsEmpty);
