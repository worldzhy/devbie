"use client";

import { useState, type FormEvent } from "react";
import { Eye, EyeOff, LoaderCircle, X } from "lucide-react";

import { Button } from "@/fewbie/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/fewbie/ui/card";
import { Input } from "@/fewbie/ui/input";
import { Label } from "@/fewbie/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/fewbie/ui/tabs";
import { TotpChallenge } from "../../components/totp-challenge";
import { isEmail, VERIFICATION_CODE_LENGTH, DEFAULT_RESEND_SECONDS } from "../../lib/credential-form";
import { loginProviders } from "../../lib/login-providers";
import { MIN_PASSWORD_LENGTH } from "../../lib/password-policy";
import { useResendCountdown } from "../../lib/resend-countdown";
import type { LoginMethod, LoginPageProps, LoginResult } from "./types";

/** Both methods in tab order; the host opts out by passing its own list. */
const DEFAULT_METHODS = ["password", "verificationCode"] as const satisfies readonly LoginMethod[];

interface LoginFormErrors {
  email?: string;
  password?: string;
  code?: string;
}

/**
 * Page-level login module: the built-in methods the host offers, an inline TOTP
 * challenge, and third-party entries. Transport, navigation, toasts and brand
 * shell belong to the host and enter through `port`, `oauthProviders` and the
 * `onSignedIn`/`onCodeSent` callbacks.
 */
export function LoginPage({
  labels,
  port,
  notices,
  beforeMethods,
  oauthProviders,
  locale = "en",
  methods: offeredMethods,
  onSignedIn,
  onCodeSent,
  onError,
  onForgotPassword,
}: LoginPageProps) {
  const methods: readonly LoginMethod[] = offeredMethods ?? DEFAULT_METHODS;
  const [method, setMethod] = useState<LoginMethod>(methods[0] ?? "password");
  const [showPassword, setShowPassword] = useState(false);
  const { secondsLeft, startCooldown } = useResendCountdown();
  // When set, the primary factor was accepted and the user must finish login
  // with a TOTP code from their authenticator app.
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<LoginFormErrors>({});

  const [passwordEmail, setPasswordEmail] = useState("");
  const [password, setPassword] = useState("");
  const [codeEmail, setCodeEmail] = useState("");
  const [code, setCode] = useState("");

  const [signInPending, setSignInPending] = useState(false);
  const [sendPending, setSendPending] = useState(false);

  // A host that wants its own feedback (toasts) owns the error; otherwise the
  // page keeps an inline paragraph so a bare install still reports failures.
  function reportError(message: string): void {
    if (onError) onError(message);
    else setError(message);
  }

  function complete(result: LoginResult): void {
    if (result.status === "multiFactorRequired") {
      setMfaToken(result.totpToken);
      return;
    }
    if (result.status === "rejected") {
      reportError(labels.loginInvalidCredentials);
      return;
    }
    onSignedIn?.();
  }

  async function submit(input: Parameters<LoginPageProps["port"]["signIn"]>[0]): Promise<void> {
    setSignInPending(true);
    setError(null);
    try {
      complete(await port.signIn(input));
    } catch {
      reportError(labels.loginFailed);
    } finally {
      setSignInPending(false);
    }
  }

  function validateEmail(value: string): string | undefined {
    if (!value.trim()) return labels.loginEmailRequired;
    if (!isEmail(value)) return labels.loginInvalidEmail;
    return undefined;
  }

  function onPasswordSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const nextErrors: LoginFormErrors = {
      email: validateEmail(passwordEmail),
      password: !password
        ? labels.loginPasswordRequired
        : password.length < MIN_PASSWORD_LENGTH
          ? labels.loginPasswordMin
          : undefined,
    };
    setErrors(nextErrors);
    if (nextErrors.email || nextErrors.password) return;
    void submit({ account: passwordEmail, password });
  }

  function onCodeSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const nextErrors: LoginFormErrors = {
      email: validateEmail(codeEmail),
      code: !code
        ? labels.loginCodeRequired
        : code.length !== VERIFICATION_CODE_LENGTH
          ? labels.loginCodeDigits
          : undefined,
    };
    setErrors(nextErrors);
    if (nextErrors.email || nextErrors.code) return;
    void submit({ account: codeEmail, verificationCode: code });
  }

  async function handleSendCode(): Promise<void> {
    if (secondsLeft > 0 || sendPending) return;
    const emailError = validateEmail(codeEmail);
    setErrors((prev) => ({ ...prev, email: emailError }));
    if (emailError) return;

    setSendPending(true);
    try {
      const result = await port.sendVerificationCode(codeEmail);
      // Follow the resend cooldown returned by the backend.
      startCooldown(result.secondsOfCountdown ?? DEFAULT_RESEND_SECONDS);
      onCodeSent?.();
    } catch {
      reportError(labels.loginFailed);
    } finally {
      setSendPending(false);
    }
  }

  // Switch method while carrying the typed email between the two forms.
  function handleMethodChange(value: LoginMethod): void {
    if (value === "verificationCode") {
      if (passwordEmail) setCodeEmail(passwordEmail);
    } else if (codeEmail) {
      setPasswordEmail(codeEmail);
    }
    setError(null);
    setErrors({});
    setMethod(value);
  }

  const showTabs = methods.length > 1 && mfaToken === null;
  const showPasswordForm = mfaToken === null && method === "password" && methods.includes("password");
  const showCodeForm = mfaToken === null && method === "verificationCode" && methods.includes("verificationCode");
  const showOAuth = (oauthProviders?.length ?? 0) > 0;
  const showOAuthDivider = showOAuth && methods.length > 0;

  return (
    <Card className="w-full shadow-sm">
      <CardHeader>
        <CardTitle className="text-xl">{labels.loginTitle}</CardTitle>
        <CardDescription>{labels.loginDescription}</CardDescription>
      </CardHeader>
      <CardContent>
        {notices}
        {beforeMethods}

        {showTabs && (
          <Tabs value={method} onValueChange={(value) => handleMethodChange(value as LoginMethod)} className="mb-6">
            <TabsList className="w-full">
              {methods.map((entry) => (
                <TabsTrigger key={entry} value={entry}>
                  {entry === "password" ? labels.loginTabPassword : labels.loginTabVerificationCode}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}

        {/* MFA challenge — primary factor accepted, TOTP code still required */}
        {mfaToken && (
          <TotpChallenge
            labels={{
              totpLabel: labels.loginTotpLabel,
              totpHint: labels.loginTotpHint,
              totpSubmit: labels.loginTotpSubmit,
              back: labels.loginBack,
            }}
            pending={signInPending}
            onSubmit={(totpCode) => void submit({ totpToken: mfaToken, code: totpCode })}
            onBack={() => {
              setError(null);
              setMfaToken(null);
            }}
          />
        )}

        {/* Password login form. method="post" keeps a native submit (before
            hydration) from serializing credentials into the query string. */}
        {showPasswordForm && (
          <form method="post" onSubmit={onPasswordSubmit} noValidate className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="login-page-email">{labels.loginEmail}</Label>
              <div className="relative">
                <Input
                  id="login-page-email"
                  autoComplete="email"
                  value={passwordEmail}
                  onChange={(event) => setPasswordEmail(event.target.value)}
                  className="pr-10"
                />
                {passwordEmail && (
                  <button
                    type="button"
                    onClick={() => setPasswordEmail("")}
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label={labels.loginClearEmail}
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              {errors.email && (
                <p role="alert" className="text-sm text-destructive">
                  {errors.email}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="login-page-password">{labels.loginPassword}</Label>
                {labels.loginForgotPassword && onForgotPassword && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-xs leading-none font-normal"
                    onClick={() => onForgotPassword(passwordEmail)}
                  >
                    {labels.loginForgotPassword}
                  </Button>
                )}
              </div>
              <div className="relative">
                <Input
                  id="login-page-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="pr-20"
                />
                <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
                  {password && (
                    <button
                      type="button"
                      onClick={() => setPassword("")}
                      className="text-muted-foreground hover:text-foreground"
                      aria-label={labels.loginClearPassword}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="text-muted-foreground hover:text-foreground"
                    aria-label={showPassword ? labels.loginHidePassword : labels.loginShowPassword}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              {errors.password && (
                <p role="alert" className="text-sm text-destructive">
                  {errors.password}
                </p>
              )}
            </div>

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}

            <Button
              type="submit"
              className="w-full"
              disabled={signInPending}
              aria-busy={signInPending}
              aria-label={labels.loginSubmit}
            >
              {signInPending ? <LoaderCircle className="h-5 w-5 animate-spin" /> : labels.loginSubmit}
            </Button>
          </form>
        )}

        {/* Verification code login form */}
        {showCodeForm && (
          <form method="post" onSubmit={onCodeSubmit} noValidate className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="login-page-code-email">{labels.loginEmail}</Label>
              <div className="relative">
                <Input
                  id="login-page-code-email"
                  autoComplete="email"
                  value={codeEmail}
                  onChange={(event) => setCodeEmail(event.target.value)}
                  className="pr-10"
                />
                {codeEmail && (
                  <button
                    type="button"
                    onClick={() => setCodeEmail("")}
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label={labels.loginClearEmail}
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              {errors.email && (
                <p role="alert" className="text-sm text-destructive">
                  {errors.email}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="login-page-code">{labels.loginVerificationCode}</Label>
              <div className="relative">
                <Input
                  id="login-page-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(event) =>
                    setCode(event.target.value.replace(/\D/g, "").slice(0, VERIFICATION_CODE_LENGTH))
                  }
                  className="pr-32"
                />
                <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-2">
                  {code && (
                    <button
                      type="button"
                      onClick={() => setCode("")}
                      className="text-muted-foreground hover:text-foreground"
                      aria-label={labels.loginClearCode}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-xs font-normal"
                    onClick={() => void handleSendCode()}
                    disabled={secondsLeft > 0 || sendPending}
                    aria-busy={sendPending}
                    aria-label={labels.loginGetCode}
                  >
                    {sendPending ? (
                      <LoaderCircle className="h-4 w-4 animate-spin" />
                    ) : secondsLeft > 0 ? (
                      `${secondsLeft}s`
                    ) : (
                      labels.loginGetCode
                    )}
                  </Button>
                </div>
              </div>
              {errors.code && (
                <p role="alert" className="text-sm text-destructive">
                  {errors.code}
                </p>
              )}
            </div>

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}

            <Button
              type="submit"
              className="w-full"
              disabled={signInPending}
              aria-busy={signInPending}
              aria-label={labels.loginSubmit}
            >
              {signInPending ? <LoaderCircle className="h-5 w-5 animate-spin" /> : labels.loginSubmit}
            </Button>
          </form>
        )}

        {/* Third-party entries */}
        {showOAuth && (
          <div className={methods.length > 0 ? "mt-6" : undefined}>
            {showOAuthDivider && (
              <div className="relative mb-4">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-card px-2 text-muted-foreground">{labels.loginOrContinueWith}</span>
                </div>
              </div>
            )}
            {oauthProviders?.map((provider, index) => {
              // Brand mark and brand name come from the catalog, so the button
              // looks the same on every host that enables this provider.
              const { mark: Mark, names } = loginProviders[provider.id];
              return (
                <Button key={provider.id} asChild variant="outline" className={index === 0 ? "w-full" : "mt-3 w-full"}>
                  <a href={provider.href}>
                    <Mark className="mr-2 h-4 w-4" />
                    {names[locale]}
                  </a>
                </Button>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
