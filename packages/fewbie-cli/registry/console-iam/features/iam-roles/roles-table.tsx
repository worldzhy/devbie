"use client";

import { Pencil, Trash2 } from "lucide-react";

import { Badge } from "@/fewbie/ui/badge";
import { Button } from "@/fewbie/ui/button";
import { Table, type TableColumn } from "@/fewbie/modules/data-table/components/table";

import type { IamRole } from "../../lib/iam-types";
import type { IamRolesLabels } from "./types";

interface RolesTableProps {
  labels: IamRolesLabels;
  roles: IamRole[];
  onEdit: (role: IamRole) => void;
  onDelete: (role: IamRole) => void;
}

/**
 * Ready-state table. The surrounding `TableShell` owns the border and the
 * non-ready states, so this renders only rows.
 */
export function RolesTable({ labels, roles, onEdit, onDelete }: RolesTableProps) {
  const columns: TableColumn<IamRole>[] = [
    {
      id: "name",
      header: labels.rolesColName,
      headClassName: "w-1/4",
      cell: (role) => role.name,
      cellClassName: "font-medium text-foreground",
    },
    {
      id: "description",
      header: labels.rolesColDescription,
      headClassName: "w-1/3",
      cell: (role) => role.description || "—",
      cellClassName: "text-sm text-muted-foreground",
    },
    {
      id: "users",
      header: labels.rolesColUsers,
      cell: (role) => role.userCount,
      cellClassName: "text-muted-foreground",
    },
    {
      id: "type",
      header: labels.rolesColType,
      cell: (role) =>
        role.isBuiltin ? (
          <Badge variant="outline">{labels.rolesBuiltin}</Badge>
        ) : (
          <span className="text-sm text-muted-foreground">{labels.rolesCustom}</span>
        ),
    },
    {
      id: "actions",
      header: labels.rolesColActions,
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (role) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={labels.rolesEdit}
            title={labels.rolesEdit}
            onClick={() => onEdit(role)}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={labels.rolesDelete}
            title={role.isBuiltin ? labels.rolesBuiltinNoDelete : labels.rolesDelete}
            disabled={role.isBuiltin}
            onClick={() => onDelete(role)}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <Table
      columns={columns}
      rows={roles}
      getRowKey={(role) => role.id}
      state="ready"
      labels={{
        emptyTitle: labels.rolesEmptyTitle,
        emptyDescription: labels.rolesEmptyDescription,
        errorTitle: labels.rolesErrorTitle,
      }}
      wrapChildren={false}
    />
  );
}
