"use client";

import { useState, type FormEvent } from "react";
import { Check, Eye, EyeOff, LoaderCircle, X } from "lucide-react";

import { Button } from "@/fewbie/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/fewbie/ui/card";
import { Input } from "@/fewbie/ui/input";
import { Label } from "@/fewbie/ui/label";
import { DEFAULT_RESEND_SECONDS, isEmail, VERIFICATION_CODE_LENGTH } from "../../lib/credential-form";
import { checkPasswordPolicy, isStrongPassword } from "../../lib/password-policy";
import { useResendCountdown } from "../../lib/resend-countdown";
import type { ForgotPasswordLabels, ForgotPasswordProps } from "./types";

function PasswordChecklist({ password, labels }: { password: string; labels: ForgotPasswordLabels }) {
  // Show nothing until the user starts typing, to keep the form calm.
  if (!password) return null;

  const checks = checkPasswordPolicy(password);
  const rules = [
    { key: "length", label: labels.forgotPasswordRuleLength, met: checks.length },
    { key: "lowercase", label: labels.forgotPasswordRuleLowercase, met: checks.lowercase },
    { key: "uppercase", label: labels.forgotPasswordRuleUppercase, met: checks.uppercase },
    { key: "number", label: labels.forgotPasswordRuleNumber, met: checks.number },
    { key: "symbol", label: labels.forgotPasswordRuleSymbol, met: checks.symbol },
  ];

  return (
    <ul className="space-y-1.5 rounded-md border bg-muted/40 p-3" aria-label={labels.forgotPasswordRequirements}>
      {rules.map((rule) => (
        <li
          key={rule.key}
          className={`flex items-center gap-2 text-xs ${rule.met ? "text-success" : "text-muted-foreground"}`}
        >
          {rule.met ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
          {rule.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Page-level password reset module: email plus verification code plus a new
 * password, with a live strength checklist. Transport, navigation and toasts
 * belong to the host and enter through `port` and the `on*` callbacks.
 */
export function ForgotPasswordPage({
  labels,
  port,
  initialEmail = "",
  notices,
  onCodeSent,
  onReset,
  onBack,
  onError,
}: ForgotPasswordProps) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const { secondsLeft, startCooldown } = useResendCountdown();
  const [sendPending, setSendPending] = useState(false);
  const [resetPending, setResetPending] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; code?: string; newPassword?: string }>({});
  const [error, setError] = useState<string | null>(null);

  // A host that renders its own feedback owns the error; otherwise the page
  // keeps an inline paragraph so a bare install still reports failures.
  function reportError(message: string): void {
    if (onError) onError(message);
    else setError(message);
  }

  function validateEmail(value: string): string | undefined {
    if (!value.trim()) return labels.forgotEmailRequired;
    if (!isEmail(value)) return labels.forgotInvalidEmail;
    return undefined;
  }

  async function handleGetCode(): Promise<void> {
    if (secondsLeft > 0 || sendPending) return;
    const emailError = validateEmail(email);
    setErrors((prev) => ({ ...prev, email: emailError }));
    if (emailError) return;

    setSendPending(true);
    setError(null);
    try {
      const result = await port.sendVerificationCode(email);
      // Follow the resend cooldown returned by the backend.
      startCooldown(result.secondsOfCountdown ?? DEFAULT_RESEND_SECONDS);
      onCodeSent?.();
    } catch {
      reportError(labels.forgotRequestFailed);
    } finally {
      setSendPending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (resetPending) return;

    const nextErrors = {
      email: validateEmail(email),
      code: !code
        ? labels.forgotCodeRequired
        : code.length !== VERIFICATION_CODE_LENGTH
          ? labels.forgotCodeDigits
          : undefined,
      newPassword: !newPassword
        ? labels.forgotPasswordRequired
        : isStrongPassword(newPassword)
          ? undefined
          : labels.forgotPasswordRule,
    };
    setErrors(nextErrors);
    if (nextErrors.email || nextErrors.code || nextErrors.newPassword) return;

    setResetPending(true);
    setError(null);
    try {
      await port.resetPassword({ email, verificationCode: code, newPassword });
      onReset?.();
    } catch {
      reportError(labels.forgotResetFailed);
    } finally {
      setResetPending(false);
    }
  }

  return (
    <Card className="w-full shadow-sm">
      <CardHeader>
        <CardTitle className="text-xl">{labels.forgotTitle}</CardTitle>
        <CardDescription>{labels.forgotDescription}</CardDescription>
      </CardHeader>
      <CardContent>
        {notices}

        {/* method="post" keeps a native submit (before hydration) from
            serializing the new password into the query string. */}
        <form method="post" onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="forgot-password-email">{labels.forgotEmailLabel}</Label>
            <div className="relative">
              <Input
                id="forgot-password-email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="pr-10"
              />
              {email && (
                <button
                  type="button"
                  onClick={() => setEmail("")}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={labels.forgotClearEmail}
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
            <Label htmlFor="forgot-password-code">{labels.forgotCodeLabel}</Label>
            <div className="relative">
              <Input
                id="forgot-password-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, VERIFICATION_CODE_LENGTH))}
                className="pr-32"
              />
              <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-2">
                {code && (
                  <button
                    type="button"
                    onClick={() => setCode("")}
                    className="text-muted-foreground hover:text-foreground"
                    aria-label={labels.forgotClearCode}
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto p-0 text-xs font-normal"
                  onClick={() => void handleGetCode()}
                  disabled={secondsLeft > 0 || sendPending}
                  aria-busy={sendPending}
                  aria-label={labels.forgotGetCode}
                >
                  {sendPending ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : secondsLeft > 0 ? (
                    `${secondsLeft}s`
                  ) : (
                    labels.forgotGetCode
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

          <div className="space-y-2">
            <Label htmlFor="forgot-password-new-password">{labels.forgotNewPasswordLabel}</Label>
            <div className="relative">
              <Input
                id="forgot-password-new-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                className="pr-20"
              />
              <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
                {newPassword && (
                  <button
                    type="button"
                    onClick={() => setNewPassword("")}
                    className="text-muted-foreground hover:text-foreground"
                    aria-label={labels.forgotClearPassword}
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? labels.forgotHidePassword : labels.forgotShowPassword}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <PasswordChecklist password={newPassword} labels={labels} />
            {errors.newPassword && (
              <p role="alert" className="text-sm text-destructive">
                {errors.newPassword}
              </p>
            )}
          </div>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          {onBack && (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs font-normal"
                onClick={onBack}
              >
                {labels.forgotBack}
              </Button>
            </div>
          )}

          <Button
            type="submit"
            className="w-full"
            disabled={resetPending}
            aria-busy={resetPending}
            aria-label={labels.forgotResetButton}
          >
            {resetPending ? <LoaderCircle className="h-5 w-5 animate-spin" /> : labels.forgotResetButton}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
