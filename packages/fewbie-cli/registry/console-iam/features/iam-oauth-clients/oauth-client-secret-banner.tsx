"use client";

import { useState } from "react";
import { AlertTriangle, Check, Copy, X } from "lucide-react";

import { Button } from "@/fewbie/ui/button";

import type { IamOAuthClientsLabels } from "./types";

interface OAuthClientSecretBannerProps {
  labels: IamOAuthClientsLabels;
  clientId: string;
  /** Empty string for public PKCE clients that carry no secret. */
  secret: string;
  onDismiss: () => void;
}

/**
 * Resident (non-toast) banner showing the one-time plaintext secret right after
 * a client is created. The result-type rule forbids transient toasts for
 * copy-required values, so this stays until the admin dismisses it.
 */
export function OAuthClientSecretBanner({ labels, clientId, secret, onDismiss }: OAuthClientSecretBannerProps) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable (e.g. non-secure context); the value is still
      // visible for manual selection.
    }
  };

  return (
    <div className="mb-4 rounded-lg border border-warning/50 bg-warning/10 p-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-medium">{labels.oauthClientsSecretTitle(clientId)}</p>
          <p className="text-xs text-muted-foreground">{labels.oauthClientsSecretDescription}</p>
          {secret ? (
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto rounded bg-background px-2 py-1.5 font-mono text-xs">
                {secret}
              </code>
              <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied ? labels.oauthClientsSecretCopied : labels.oauthClientsSecretCopy}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{labels.oauthClientsSecretPublicClient}</p>
          )}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onDismiss}>
          <X className="size-4" />
        </Button>
      </div>
    </div>
  );
}
