import type { SectionTabItem } from "@/fewbie/framework/page/section-tabs";

import type { IamOAuthClient, IamOAuthClientInput } from "../../lib/iam-types";

export type { IamOAuthClient, IamOAuthClientInput };

/** What a successful write did, so the host owns the toast copy. */
export type IamOAuthClientAction = "oauthClientCreated" | "oauthClientRevoked";

/** Every string the OAuth-clients screen renders; the host supplies translated copy. */
export interface IamOAuthClientsLabels {
  oauthClientsLoading: string;
  oauthClientsErrorTitle: string;
  oauthClientsRetry: string;
  oauthClientsEmptyTitle: string;
  oauthClientsEmptyDescription: string;
  oauthClientsCreate: string;
  oauthClientsCreateTitle: string;
  oauthClientsCreateDescription: string;
  oauthClientsColClientId: string;
  oauthClientsColDescription: string;
  oauthClientsColScopes: string;
  oauthClientsColRedirectUris: string;
  oauthClientsColActions: string;
  oauthClientsActive: string;
  oauthClientsRevoked: string;
  oauthClientsClientId: string;
  oauthClientsClientIdPlaceholder: string;
  oauthClientsDescription: string;
  oauthClientsDescriptionPlaceholder: string;
  oauthClientsScopes: string;
  oauthClientsScopesPlaceholder: string;
  oauthClientsRedirectUris: string;
  oauthClientsRedirectUrisPlaceholder: string;
  oauthClientsValidationClientIdRequired: string;
  oauthClientsCancel: string;
  oauthClientsSave: string;
  oauthClientsRevoke: string;
  oauthClientsRevokeTitle: string;
  oauthClientsRevokeDescription: (clientId: string) => string;
  /** Banner title for the one-time plaintext secret revealed at creation. */
  oauthClientsSecretTitle: (clientId: string) => string;
  oauthClientsSecretDescription: string;
  oauthClientsSecretCopy: string;
  oauthClientsSecretCopied: string;
  /** Shown instead of a secret for public PKCE clients that carry none. */
  oauthClientsSecretPublicClient: string;
  oauthClientsSecretDismiss: string;
  /** Fallback shown when a write fails without a message. */
  oauthClientsActionFailed: string;
  /** 1-based record summary, e.g. `3 clients`. */
  oauthClientsRecordCount: (total: number) => string;
}

/**
 * Host-owned transport for OAuth clients. The module never imports the host's
 * fetch client, router or query keys; errors surface through `onError`. The
 * plaintext secret returned by `createClient` is a host concern — it reaches
 * the module only as a string the page renders once.
 */
export interface IamOAuthClientsPort {
  listClients(): Promise<IamOAuthClient[]>;
  /** Creates a client and resolves with the generated plaintext secret, shown exactly once. */
  createClient(input: IamOAuthClientInput): Promise<{ clientSecret: string | null }>;
  /** Soft-revokes a client; already-revoking is idempotent. */
  revokeClient(clientId: string): Promise<void>;
}

export interface IamOAuthClientsProps {
  labels: IamOAuthClientsLabels;
  port: IamOAuthClientsPort;
  /** Section tabs the host wants above the table. */
  tabs?: readonly SectionTabItem[];
  /** Called once per new transport error so the host can toast or log it. */
  onError?: (error: unknown) => void;
  /** Called after a write succeeds, so the host owns the toast copy. */
  onSuccess?: (action: IamOAuthClientAction) => void;
}
