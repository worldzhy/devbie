"use client";

import { Badge } from "@/fewbie/ui/badge";
import { Button } from "@/fewbie/ui/button";
import { Table, type TableColumn } from "@/fewbie/modules/data-table/components/table";

import type { AuditLogRecord } from "../../lib/types";
import type { AuditLogLabels } from "./types";

interface AuditTableProps {
  labels: AuditLogLabels;
  records: AuditLogRecord[];
  formatTime: (iso: string) => string;
  onViewDetail: (record: AuditLogRecord) => void;
}

/**
 * Ready-state table. The surrounding `TableShell` owns the border and the
 * non-ready states, so this renders only rows.
 */
export function AuditTable({ labels, records, formatTime, onViewDetail }: AuditTableProps) {
  const columns: TableColumn<AuditLogRecord>[] = [
    {
      id: "time",
      header: labels.colTime,
      cell: (record) => formatTime(record.createdAt),
      cellClassName: "whitespace-nowrap text-muted-foreground",
    },
    {
      id: "actor",
      header: labels.colActor,
      cell: (record) => record.actorId || "-",
      cellClassName: "font-mono text-xs text-muted-foreground",
    },
    { id: "event", header: labels.colEvent, cell: (record) => record.event, cellClassName: "font-medium" },
    {
      id: "action",
      header: labels.colAction,
      cell: (record) => record.action || "-",
      cellClassName: "text-muted-foreground",
    },
    {
      id: "resourceType",
      header: labels.colResourceType,
      cell: (record) => record.resourceType || "-",
      cellClassName: "text-muted-foreground",
    },
    {
      id: "resourceId",
      header: labels.colResourceId,
      cell: (record) => record.resourceId || "-",
      cellClassName: "text-muted-foreground",
    },
    {
      id: "result",
      header: labels.colResult,
      cell: (record) => (
        <Badge variant={record.result === "success" ? "default" : "destructive"}>
          {record.result === "success" ? labels.resultSuccess : labels.resultFailure}
        </Badge>
      ),
    },
    {
      id: "detail",
      header: labels.colDetail,
      cell: (record) => (
        <Button type="button" variant="ghost" size="sm" onClick={() => onViewDetail(record)}>
          {labels.viewDetail}
        </Button>
      ),
    },
  ];

  return (
    <Table
      columns={columns}
      rows={records}
      getRowKey={(record) => record.id}
      state="ready"
      labels={{
        emptyTitle: labels.emptyTitle,
        emptyDescription: labels.emptyDescription,
        errorTitle: labels.errorTitle,
      }}
      wrapChildren={false}
    />
  );
}
