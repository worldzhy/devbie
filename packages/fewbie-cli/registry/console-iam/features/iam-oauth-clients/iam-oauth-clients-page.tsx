"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw } from "lucide-react";

import { useConfirm } from "@/fewbie/framework/feedback/confirm-dialog";
import SectionTabs from "@/fewbie/framework/page/section-tabs";
import { ErrorState } from "@/fewbie/framework/states/error-state";
import { LoadingState } from "@/fewbie/framework/states/loading-state";
import { Badge } from "@/fewbie/ui/badge";
import { Button } from "@/fewbie/ui/button";
import { Table, type TableColumn } from "@/fewbie/modules/data-table/components/table";

import { iamKeys } from "../../lib/iam-query";
import type { IamOAuthClient } from "../../lib/iam-types";
import { OAuthClientDialog } from "./oauth-client-dialog";
import { OAuthClientSecretBanner } from "./oauth-client-secret-banner";
import type { IamOAuthClientsProps } from "./types";

/**
 * Admin-only management of OAuth clients (ADR-081). Clients are created and
 * revoked by an admin; end users never self-register. The plaintext secret is
 * returned exactly once at creation and shown in a resident banner (never a
 * transient toast, per the result-type rule) until the admin dismisses it.
 */
export function IamOAuthClientsPage(props: IamOAuthClientsProps) {
  const { labels, port, tabs, onError, onSuccess } = props;
  const queryClient = useQueryClient();
  const confirm = useConfirm();

  const [creating, setCreating] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<{ clientId: string; secret: string } | null>(null);

  const clientsQuery = useQuery({
    queryKey: iamKeys.oauthClients.all,
    queryFn: () => port.listClients(),
  });

  const callbacks = useRef({ onError });
  useEffect(() => {
    callbacks.current = { onError };
  });

  const reportedError = useRef<unknown>(null);
  useEffect(() => {
    if (clientsQuery.error != null && clientsQuery.error !== reportedError.current) {
      reportedError.current = clientsQuery.error;
      callbacks.current.onError?.(clientsQuery.error);
    }
  }, [clientsQuery.error]);

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: iamKeys.oauthClients.all });
  };

  const handleCreated = (clientId: string, secret: string) => {
    setCreating(false);
    setRevealedSecret({ clientId, secret });
    void invalidate();
    onSuccess?.("oauthClientCreated");
  };

  const handleRevoke = (client: IamOAuthClient) => {
    void confirm({
      title: labels.oauthClientsRevokeTitle,
      description: labels.oauthClientsRevokeDescription(client.clientId),
      destructive: true,
      confirmationText: labels.oauthClientsRevoke,
      cancellationText: labels.oauthClientsCancel,
    })
      .then(async () => {
        try {
          await port.revokeClient(client.clientId);
          await invalidate();
          onSuccess?.("oauthClientRevoked");
        } catch (error) {
          callbacks.current.onError?.(error);
        }
      })
      .catch(() => {});
  };

  if (clientsQuery.isPending) return <LoadingState label={labels.oauthClientsLoading} />;
  if (clientsQuery.isError)
    return (
      <ErrorState
        title={labels.oauthClientsErrorTitle}
        description={String(
          clientsQuery.error instanceof Error ? clientsQuery.error.message : labels.oauthClientsActionFailed,
        )}
        retryLabel={labels.oauthClientsRetry}
        onRetry={() => void clientsQuery.refetch()}
      />
    );

  const clients = clientsQuery.data;
  const columns: TableColumn<IamOAuthClient>[] = [
    {
      id: "clientId",
      header: labels.oauthClientsColClientId,
      cell: (client) => client.clientId,
      cellClassName: "font-mono text-xs",
    },
    {
      id: "description",
      header: labels.oauthClientsColDescription,
      cell: (client) => client.description ?? "—",
      cellClassName: "max-w-[24ch] truncate text-sm",
    },
    {
      id: "scopes",
      header: labels.oauthClientsColScopes,
      cell: (client) => (
        <div className="flex flex-wrap gap-1">
          {client.scopes.map((scope) => (
            <Badge key={scope} variant="secondary" className="font-mono text-xs">
              {scope}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      id: "redirectUris",
      header: labels.oauthClientsColRedirectUris,
      cell: (client) => (
        <div className="flex flex-wrap gap-1">
          {client.redirectUris.map((uri) => (
            <span key={uri} className="font-mono text-xs text-muted-foreground">
              {uri}
            </span>
          ))}
        </div>
      ),
    },
    {
      id: "actions",
      header: labels.oauthClientsColActions,
      cell: (client) =>
        client.revokedAt ? (
          <Badge variant="destructive">{labels.oauthClientsRevoked}</Badge>
        ) : (
          <div className="flex items-center gap-2">
            <Badge variant="secondary">{labels.oauthClientsActive}</Badge>
            <Button type="button" variant="ghost" size="sm" onClick={() => handleRevoke(client)}>
              {labels.oauthClientsRevoke}
            </Button>
          </div>
        ),
    },
  ];

  return (
    <>
      {tabs ? <SectionTabs items={tabs} className="mb-4" /> : null}

      {revealedSecret ? (
        <OAuthClientSecretBanner
          labels={labels}
          clientId={revealedSecret.clientId}
          secret={revealedSecret.secret}
          onDismiss={() => setRevealedSecret(null)}
        />
      ) : null}

      <div className="mb-4 flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => void clientsQuery.refetch()}>
          <RefreshCw className="size-4" />
          {labels.oauthClientsRetry}
        </Button>
        <Button type="button" size="sm" onClick={() => setCreating(true)}>
          <Plus className="size-4" />
          {labels.oauthClientsCreate}
        </Button>
      </div>

      {clients.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          {labels.oauthClientsEmptyDescription}
        </p>
      ) : (
        <div className="rounded-lg border">
          <Table
            columns={columns}
            rows={clients}
            getRowKey={(client) => client.clientId}
            state="ready"
            labels={{
              emptyTitle: labels.oauthClientsEmptyTitle,
              emptyDescription: labels.oauthClientsEmptyDescription,
              errorTitle: labels.oauthClientsErrorTitle,
            }}
            wrapChildren={false}
          />
        </div>
      )}

      <p className="mt-4 text-xs text-muted-foreground">{labels.oauthClientsRecordCount(clients.length)}</p>

      {creating ? (
        <OAuthClientDialog
          labels={labels}
          port={port}
          onClose={() => setCreating(false)}
          onCreated={handleCreated}
          onError={(error) => callbacks.current.onError?.(error)}
        />
      ) : null}
    </>
  );
}
