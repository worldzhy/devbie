import type { ReactNode } from "react";

export interface OAuthCallbackLabels {
  oauthBack: string;
  oauthLoginFailed: string;
  oauthLoginSuccess: string;
  mfaMissing: string;
  oauthMissingToken: string;
  oauthProofMismatch: string;
  oauthTotpLabel: string;
  oauthTotpHint: string;
  oauthTotpSubmit: string;
}

export interface OAuthCallbackSession {
  token: string;
  expiresIn?: number;
}

export interface OAuthCallbackTotpInput {
  token: string;
  code: string;
}

/** Host-owned session transport; the module never calls a generated API directly. */
export interface OAuthCallbackPort {
  adoptSession(session: OAuthCallbackSession): void;
  validateSession(): Promise<unknown>;
  completeTotp(input: OAuthCallbackTotpInput): Promise<OAuthCallbackSession | null>;
  discardSession(): void;
}

export interface OAuthCallbackNavigation {
  replace(path: string): void;
  loginPath: string;
}

export interface OAuthCallbackNotice {
  success(message: string): void;
}

export interface OAuthCallbackProps {
  mode: "session" | "totp";
  labels: OAuthCallbackLabels;
  port: OAuthCallbackPort;
  /** Safe same-origin fallback used when the callback's redirectUrl is absent or unsafe. */
  defaultRedirect: string;
  navigation: OAuthCallbackNavigation;
  notice: OAuthCallbackNotice;
  /** Host authentication chrome around the TOTP challenge. */
  shell(children: ReactNode): ReactNode;
  /** Host cleanup such as clearing cached account queries after a session is established. */
  onSessionEstablished?: () => void;
}
