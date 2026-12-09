"use client";

import { Trash2 } from "lucide-react";

import { Badge } from "@/fewbie/ui/badge";
import { Button } from "@/fewbie/ui/button";
import { Table, type TableColumn } from "@/fewbie/modules/data-table/components/table";

import type { IamPermission, IamRole } from "../../lib/iam-types";
import type { IamPermissionsLabels } from "./types";

interface PermissionsTableProps {
  labels: IamPermissionsLabels;
  permissions: IamPermission[];
  roles: IamRole[];
  formatDateTime: (iso: string) => string;
  onDelete: (permission: IamPermission) => void;
}

/**
 * Ready-state table. The surrounding `TableShell` owns the border and the
 * non-ready states, so this renders only rows.
 */
export function PermissionsTable({ labels, permissions, roles, formatDateTime, onDelete }: PermissionsTableProps) {
  const roleName = (roleId?: number | null) =>
    roleId ? (roles.find((role) => role.id === roleId)?.name ?? `#${roleId}`) : null;
  const columns: TableColumn<IamPermission>[] = [
    {
      id: "resource",
      header: labels.permColResource,
      headClassName: "w-1/4",
      cell: (permission) => permission.resource,
      cellClassName: "font-mono text-xs text-foreground",
    },
    {
      id: "action",
      header: labels.permColAction,
      cell: (permission) => <Badge variant="secondary">{permission.action}</Badge>,
    },
    {
      id: "scope",
      header: labels.permColScope,
      cell: (permission) => {
        const role = roleName(permission.roleId);
        return role
          ? labels.permGrantedToRole(role)
          : permission.trustedUserId
            ? labels.permGrantedToUser(permission.trustedUserId)
            : "—";
      },
      cellClassName: "text-sm text-muted-foreground",
    },
    {
      id: "createdAt",
      header: labels.permColCreatedAt,
      cell: (permission) => (permission.createdAt ? formatDateTime(permission.createdAt) : "—"),
      cellClassName: "whitespace-nowrap text-sm text-muted-foreground",
    },
    {
      id: "actions",
      header: labels.permColActions,
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (permission) => (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={labels.permDelete}
          title={labels.permDelete}
          onClick={() => onDelete(permission)}
        >
          <Trash2 className="size-4 text-destructive" />
        </Button>
      ),
    },
  ];

  return (
    <Table
      columns={columns}
      rows={permissions}
      getRowKey={(permission) => permission.id}
      state="ready"
      labels={{
        emptyTitle: labels.permEmptyTitle,
        emptyDescription: labels.permEmptyDescription,
        errorTitle: labels.permErrorTitle,
      }}
      wrapChildren={false}
    />
  );
}
