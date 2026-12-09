"use client";

import { ArrowDown, ArrowUp, Pencil, Settings2, Trash2 } from "lucide-react";

import { Badge } from "@/fewbie/ui/badge";
import { Button } from "@/fewbie/ui/button";
import { Table, type TableColumn } from "@/fewbie/modules/data-table/components/table";

import type { IamPermissionGroup } from "../../lib/iam-types";
import type { IamPermissionGroupsLabels } from "./types";

interface GroupsTableProps {
  labels: IamPermissionGroupsLabels;
  groups: IamPermissionGroup[];
  onReorder: (ids: number[]) => void;
  onManage?: (groupId: number) => void;
  onEdit: (group: IamPermissionGroup) => void;
  onDelete: (group: IamPermissionGroup) => void;
}

/**
 * Ready-state table. Header-visible groups get up/down controls that submit the
 * whole ordered id list, matching the backend's transactional reorder.
 */
export function GroupsTable({ labels, groups, onReorder, onManage, onEdit, onDelete }: GroupsTableProps) {
  const headerIds = groups.filter((group) => group.navPlacement === "HEADER_NAVIGATION").map((group) => group.id);

  const move = (group: IamPermissionGroup, direction: -1 | 1) => {
    const index = headerIds.indexOf(group.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= headerIds.length) return;
    const ids = [...headerIds];
    [ids[index], ids[target]] = [ids[target], ids[index]];
    onReorder(ids);
  };

  const columns: TableColumn<IamPermissionGroup>[] = [
    {
      id: "name",
      header: labels.groupColName,
      headClassName: "w-1/5",
      cell: (group) => (
        <>
          <p className="font-medium text-foreground">{group.name}</p>
          {group.description ? <p className="text-xs text-muted-foreground">{group.description}</p> : null}
        </>
      ),
    },
    {
      id: "route",
      header: labels.groupColRoute,
      cell: (group) => group.routePath,
      cellClassName: "font-mono text-xs text-muted-foreground",
    },
    {
      id: "navigation",
      header: labels.groupColNav,
      cell: (group) =>
        group.navPlacement === "NONE" ? (
          <span className="text-muted-foreground">{labels.groupPlacementNone}</span>
        ) : (
          `${group.navLabel} · #${group.navOrder}`
        ),
      cellClassName: "text-sm",
    },
    {
      id: "type",
      header: labels.groupColType,
      cell: (group) => (
        <Badge variant={group.isBuiltin ? "secondary" : "outline"}>
          {group.isBuiltin ? labels.groupBuiltin : labels.groupCustom}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: labels.groupColActions,
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (group) => {
        const position = headerIds.indexOf(group.id);
        return (
          <div className="flex items-center justify-end gap-1">
            {position >= 0 ? (
              <>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={labels.groupMoveUp}
                  title={labels.groupMoveUp}
                  disabled={position === 0}
                  onClick={() => move(group, -1)}
                >
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={labels.groupMoveDown}
                  title={labels.groupMoveDown}
                  disabled={position === headerIds.length - 1}
                  onClick={() => move(group, 1)}
                >
                  <ArrowDown className="size-4" />
                </Button>
              </>
            ) : null}
            {onManage ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={labels.groupManage}
                title={labels.groupManage}
                onClick={() => onManage(group.id)}
              >
                <Settings2 className="size-4" />
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={labels.groupEdit}
              title={labels.groupEdit}
              onClick={() => onEdit(group)}
            >
              <Pencil className="size-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={labels.groupDelete}
              title={group.isBuiltin ? labels.groupBuiltinNoDelete : labels.groupDelete}
              disabled={group.isBuiltin}
              onClick={() => onDelete(group)}
            >
              <Trash2 className="size-4 text-destructive" />
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <Table
      columns={columns}
      rows={groups}
      getRowKey={(group) => group.id}
      state="ready"
      labels={{
        emptyTitle: labels.groupEmptyTitle,
        emptyDescription: labels.groupEmptyDescription,
        errorTitle: labels.groupErrorTitle,
      }}
      wrapChildren={false}
    />
  );
}
