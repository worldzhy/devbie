"use client";

import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { Fragment } from "react";
import { ChevronDown, ChevronsUpDown, ChevronUp } from "lucide-react";

import { PaginationBar, type PaginationBarLabels } from "@/fewbie/modules/console-kit/components/pagination-bar";
import {
  TableShell,
  type TableShellLabels,
  type TableShellState,
} from "@/fewbie/modules/console-kit/components/table-shell";
import { Table as TablePrimitive, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/fewbie/ui/table";
import { cn } from "@/lib/utils";

export type TableSortDirection = "asc" | "desc";

export interface TableSort {
  columnId: string;
  direction: TableSortDirection;
}

interface TableColumnBase<Row> {
  id: string;
  header: ReactNode;
  cell: (row: Row, index: number) => ReactNode;
  headClassName?: string;
  cellClassName?: string | ((row: Row, index: number) => string | undefined);
  headStyle?: CSSProperties;
}

export type TableColumn<Row> = TableColumnBase<Row> &
  ({ sortable?: false; initialSortDirection?: never } | { sortable: true; initialSortDirection?: TableSortDirection });

export interface TablePagination {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  labels: PaginationBarLabels;
  className?: string;
}

export interface TableSorting {
  sort: TableSort;
  onSortChange: (sort: TableSort) => void;
}

interface TableCommonProps<Row> {
  columns: readonly TableColumn<Row>[];
  rows: readonly Row[];
  getRowKey: (row: Row, index: number) => string | number;
  state: TableShellState;
  labels: TableShellLabels;
  errorMessage?: string;
  onRetry?: () => void;
  emptyAction?: ReactNode;
  className?: string;
  tableClassName?: string;
  headerClassName?: string;
  headerRowClassName?: string;
  bodyClassName?: string;
  wrapChildren?: boolean;
  getRowProps?: (row: Row, index: number) => Omit<ComponentProps<typeof TableRow>, "children">;
  renderDetails?: (row: Row, index: number) => ReactNode;
  detailsRowClassName?: string;
  detailsCellClassName?: string;
}

export type TableProps<Row> = TableCommonProps<Row> &
  ({ pagination: TablePagination } | { pagination?: undefined }) &
  ({ sorting: TableSorting } | { sorting?: undefined });

/** Column-driven table with caller-owned data, sorting and pagination state. */
export function Table<Row>(props: TableProps<Row>) {
  const {
    columns,
    rows,
    getRowKey,
    labels,
    errorMessage,
    onRetry,
    emptyAction,
    className,
    tableClassName,
    headerClassName,
    headerRowClassName,
    bodyClassName,
    wrapChildren,
    getRowProps,
    renderDetails,
    detailsRowClassName,
    detailsCellClassName,
    pagination,
    sorting,
  } = props;
  const state = props.state === "ready" && rows.length === 0 ? "empty" : props.state;

  return (
    <>
      <TableShell
        state={state}
        labels={labels}
        errorMessage={errorMessage}
        onRetry={onRetry}
        emptyAction={emptyAction}
        className={className}
        wrapChildren={wrapChildren}
      >
        <TablePrimitive className={tableClassName}>
          <TableHeader className={headerClassName}>
            <TableRow className={cn("bg-muted/40 hover:bg-muted/40", headerRowClassName)}>
              {columns.map((column) => {
                const active = column.sortable && sorting?.sort.columnId === column.id;
                const direction = active ? sorting.sort.direction : undefined;
                return (
                  <TableHead
                    key={column.id}
                    className={column.headClassName}
                    style={column.headStyle}
                    aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : undefined}
                  >
                    {column.sortable && sorting ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 font-medium hover:text-foreground"
                        onClick={() => {
                          const nextDirection = active
                            ? sorting.sort.direction === "asc"
                              ? "desc"
                              : "asc"
                            : (column.initialSortDirection ?? "asc");
                          sorting.onSortChange({ columnId: column.id, direction: nextDirection });
                        }}
                      >
                        {column.header}
                        {active ? (
                          sorting.sort.direction === "asc" ? (
                            <ChevronUp className="size-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="size-3.5" aria-hidden="true" />
                          )
                        ) : (
                          <ChevronsUpDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      column.header
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody className={bodyClassName}>
            {rows.map((row, index) => {
              const details = renderDetails?.(row, index);
              return (
                <Fragment key={getRowKey(row, index)}>
                  <TableRow {...getRowProps?.(row, index)}>
                    {columns.map((column) => (
                      <TableCell
                        key={column.id}
                        className={
                          typeof column.cellClassName === "function"
                            ? column.cellClassName(row, index)
                            : column.cellClassName
                        }
                      >
                        {column.cell(row, index)}
                      </TableCell>
                    ))}
                  </TableRow>
                  {details !== null && details !== undefined && details !== false ? (
                    <TableRow className={detailsRowClassName}>
                      <TableCell colSpan={columns.length} className={detailsCellClassName}>
                        {details}
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              );
            })}
          </TableBody>
        </TablePrimitive>
      </TableShell>
      {pagination ? (
        <PaginationBar
          page={pagination.page}
          pageSize={pagination.pageSize}
          total={pagination.total}
          onPageChange={pagination.onPageChange}
          labels={pagination.labels}
          className={pagination.className}
        />
      ) : null}
    </>
  );
}
