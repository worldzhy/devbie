"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { LoaderCircle } from "lucide-react";

import { Button } from "@/fewbie/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/fewbie/ui/dialog";
import { Input } from "@/fewbie/ui/input";
import { Label } from "@/fewbie/ui/label";
import { Textarea } from "@/fewbie/ui/textarea";

import type { IamOAuthClientInput, IamOAuthClientsLabels, IamOAuthClientsPort } from "./types";

function splitLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

interface OAuthClientDialogProps {
  labels: IamOAuthClientsLabels;
  port: IamOAuthClientsPort;
  onClose: () => void;
  /** Called with the generated secret (empty for public PKCE clients) after a successful create. */
  onCreated: (clientId: string, secret: string) => void;
  onError?: (error: unknown) => void;
}

/**
 * Create-oauth-client dialog (ADR-081). `redirectUris` and `scopes` are entered
 * as newline-separated text and split on submit. The plaintext secret comes
 * back from the port exactly once; it is handed to the page for the resident
 * banner (never auto-logged, never re-fetched).
 */
export function OAuthClientDialog({ labels, port, onClose, onCreated, onError }: OAuthClientDialogProps) {
  const [clientId, setClientId] = useState("");
  const [description, setDescription] = useState("");
  const [redirectUrisText, setRedirectUrisText] = useState("");
  const [scopesText, setScopesText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid =
    clientId.trim().length > 0 && splitLines(redirectUrisText).length > 0 && splitLines(scopesText).length > 0;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      const input: IamOAuthClientInput = {
        clientId: clientId.trim(),
        description: description.trim() || undefined,
        redirectUris: splitLines(redirectUrisText),
        scopes: splitLines(scopesText),
      };
      // Public clients (PKCE-only, e.g. desktop) carry no secret; the banner
      // then shows only the clientId.
      const { clientSecret } = await port.createClient(input);
      onCreated(input.clientId, clientSecret ?? "");
      onClose();
    } catch (failure) {
      setError(messageOf(failure, labels.oauthClientsActionFailed));
      onError?.(failure);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !submitting && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels.oauthClientsCreateTitle}</DialogTitle>
          <DialogDescription>{labels.oauthClientsCreateDescription}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} noValidate className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="oauth-client-id">{labels.oauthClientsClientId}</Label>
            <Input
              id="oauth-client-id"
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              placeholder={labels.oauthClientsClientIdPlaceholder}
              className="font-mono"
              disabled={submitting}
            />
            {!clientId.trim() && error ? (
              <p className="text-xs text-destructive">{labels.oauthClientsValidationClientIdRequired}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="oauth-client-desc">{labels.oauthClientsDescription}</Label>
            <Input
              id="oauth-client-desc"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={labels.oauthClientsDescriptionPlaceholder}
              disabled={submitting}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="oauth-client-redirects">{labels.oauthClientsRedirectUris}</Label>
            <Textarea
              id="oauth-client-redirects"
              value={redirectUrisText}
              onChange={(event) => setRedirectUrisText(event.target.value)}
              placeholder={labels.oauthClientsRedirectUrisPlaceholder}
              rows={3}
              className="font-mono text-xs"
              disabled={submitting}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="oauth-client-scopes">{labels.oauthClientsScopes}</Label>
            <Textarea
              id="oauth-client-scopes"
              value={scopesText}
              onChange={(event) => setScopesText(event.target.value)}
              placeholder={labels.oauthClientsScopesPlaceholder}
              rows={2}
              className="font-mono text-xs"
              disabled={submitting}
            />
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              {labels.oauthClientsCancel}
            </Button>
            <Button type="submit" disabled={!valid || submitting}>
              {submitting ? <LoaderCircle className="size-4 animate-spin" /> : null}
              {labels.oauthClientsSave}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
