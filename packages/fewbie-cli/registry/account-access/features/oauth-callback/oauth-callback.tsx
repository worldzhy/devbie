"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { LoadingState } from "@/fewbie/framework/states/loading-state";
import { Button } from "@/fewbie/ui/button";
import { clearOAuthProofCookie, parseOAuthCallback } from "../../lib/oauth-callback";
import { TotpChallenge } from "../../components/totp-challenge";
import type { OAuthCallbackProps } from "./types";

function subscribeToHashChange(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("hashchange", onStoreChange);
  return () => window.removeEventListener("hashchange", onStoreChange);
}

/**
 * Consumes the host backend's OAuth redirect without exposing the upstream OIDC
 * token to the browser. The captured hash is frozen, then removed from the
 * address bar before any session port runs, so errors cannot flash or leak it.
 */
export function OAuthCallback({
  mode,
  labels,
  port,
  defaultRedirect,
  navigation,
  notice,
  shell,
  onSessionEstablished,
}: OAuthCallbackProps) {
  const capturedHashRef = useRef<string | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const getSnapshot = useCallback(() => {
    capturedHashRef.current ??= window.location.hash;
    return capturedHashRef.current;
  }, []);
  const hash = useSyncExternalStore<string | null>(subscribeToHashChange, getSnapshot, () => null);
  const callback = useMemo(
    () => (hash === null ? null : parseOAuthCallback(hash, document.cookie, defaultRedirect)),
    [hash, defaultRedirect],
  );
  const verified = callback?.status === "verified" ? callback : null;
  const sessionToken = verified?.token ?? null;
  const sessionExpiresIn = verified?.expiresIn;
  const sessionRedirectUrl = verified?.redirectUrl ?? defaultRedirect;

  useEffect(() => {
    if (hash === null) return;
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`);
  }, [hash]);

  const finishLogin = useCallback(
    (redirectUrl: string) => {
      onSessionEstablished?.();
      clearOAuthProofCookie();
      notice.success(labels.oauthLoginSuccess);
      navigation.replace(redirectUrl);
    },
    [labels.oauthLoginSuccess, navigation, notice, onSessionEstablished],
  );

  useEffect(() => {
    if (mode !== "session" || !sessionToken) return;
    let cancelled = false;

    void (async () => {
      try {
        port.adoptSession({ token: sessionToken, expiresIn: sessionExpiresIn });
        await port.validateSession();
        if (cancelled) return;
        finishLogin(sessionRedirectUrl);
      } catch {
        port.discardSession();
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [finishLogin, mode, port, sessionExpiresIn, sessionRedirectUrl, sessionToken]);

  if (hash === null) return <LoadingState className="min-h-screen" />;

  if (mode === "totp") {
    const challengeToken = verified?.totpToken ?? null;
    const errorMessage =
      callback?.status === "unverified" ? labels.oauthProofMismatch : challengeToken ? null : labels.mfaMissing;

    if (errorMessage) return <CallbackError message={errorMessage} labels={labels} navigation={navigation} />;

    async function submitTotp(code: string): Promise<void> {
      if (!challengeToken) return;
      setPending(true);
      setFailed(false);
      try {
        const session = await port.completeTotp({ token: challengeToken, code });
        if (!session?.token) throw new Error("TOTP completion returned no session");
        port.adoptSession(session);
        finishLogin(sessionRedirectUrl);
      } catch {
        port.discardSession();
        setFailed(true);
      } finally {
        setPending(false);
      }
    }

    return shell(
      <div className="rounded-lg border bg-card p-6">
        <TotpChallenge
          onSubmit={(code) => void submitTotp(code)}
          pending={pending}
          labels={{
            totpLabel: labels.oauthTotpLabel,
            totpHint: labels.oauthTotpHint,
            totpSubmit: labels.oauthTotpSubmit,
            back: labels.oauthBack,
          }}
          onBack={() => navigation.replace(navigation.loginPath)}
        />
        {failed && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {labels.oauthLoginFailed}
          </p>
        )}
      </div>,
    );
  }

  const errorMessage =
    callback?.status === "unverified"
      ? labels.oauthProofMismatch
      : failed
        ? labels.oauthLoginFailed
        : !verified?.token
          ? labels.oauthMissingToken
          : null;
  if (errorMessage) return <CallbackError message={errorMessage} labels={labels} navigation={navigation} />;

  return <LoadingState className="min-h-screen" />;
}

function CallbackError({
  message,
  labels,
  navigation,
}: Pick<OAuthCallbackProps, "labels" | "navigation"> & { message: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4">
      <p role="alert" className="text-sm text-destructive">
        {message}
      </p>
      <Button variant="link" asChild>
        <a href={navigation.loginPath}>{labels.oauthBack}</a>
      </Button>
    </div>
  );
}
