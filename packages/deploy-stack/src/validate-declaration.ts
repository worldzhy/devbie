/**
 * `validateDeclaration`: turn the declaration text into a value the renderer and
 * the planner accept (devbie ADR-097 D3/D5).
 *
 * Shape is decided by the schema the caller passes in: unknown columns,
 * disallowed enum values and per-environment maps missing an environment are
 * rejected there, so the column list has exactly one home (ADR-097 D5). What a
 * schema cannot state — rules that span rows — is implemented here.
 */

import Ajv from "ajv";
import { parse } from "yaml";

import { isOneShot, type Relation, type RuntimeImage, type StackRow, type ValidatedDeclaration } from "./declaration";

/** One problem, addressed by its path inside the declaration text. */
export interface DeclarationIssue {
  /** Dotted path into the declaration, e.g. `services.backend.healthcheck`. */
  path: string;
  message: string;
}

/** Validation is total: a rejected declaration carries every issue found. */
export type DeclarationValidation =
  { ok: true; declaration: ValidatedDeclaration } | { ok: false; issues: DeclarationIssue[] };

/** The slice of ajv's error object this module reads (ajv 6, draft-07 `dataPath`). */
interface SchemaError {
  dataPath: string;
  message?: string;
  params: Record<string, unknown>;
}

type SchemaValidator = ((data: unknown) => boolean) & { errors?: SchemaError[] | null };

function parseDeclaration(text: string): { ok: true; data: unknown } | { ok: false; issues: DeclarationIssue[] } {
  try {
    return { ok: true, data: parse(text) };
  } catch (error) {
    // Duplicate row names and broken YAML both land here; the parser's message
    // already carries the line and column.
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, issues: [{ path: "", message }] };
  }
}

/**
 * ajv 6 spells a path `services['backend'].image[0]`; readers of a CI log want
 * `services.backend.image.0`, the same notation the issues of the cross-row
 * invariants use.
 */
function normalizePath(dataPath: string): string {
  return dataPath
    .replace(/^\$/, "")
    .replace(/\[(\d+)\]/g, ".$1")
    .replace(/[[]['"](.+?)['"]]/g, ".$1")
    .replace(/^\./, "");
}

/**
 * One `oneOf` cell failure arrives as every branch's error plus the branch
 * summary. Keep the summary: the cell is what the author has to fix, and nine
 * lines about which branches did not match bury it.
 */
function collapseBranchErrors(issues: DeclarationIssue[]): DeclarationIssue[] {
  const summary = /exactly one schema in oneOf/;
  const summaryPaths = [...new Set(issues.filter((issue) => summary.test(issue.message)).map((issue) => issue.path))];

  const kept: DeclarationIssue[] = [];
  for (const issue of issues) {
    const insideSummary =
      !summary.test(issue.message) &&
      summaryPaths.some((path) => path !== "" && (issue.path === path || issue.path.startsWith(`${path}.`)));
    if (insideSummary) continue;
    if (kept.some((entry) => entry.path === issue.path && entry.message === issue.message)) continue;
    kept.push(issue);
  }
  return kept;
}

function schemaIssues(data: unknown, schemaText: string): DeclarationIssue[] {
  let schema: object;
  try {
    schema = JSON.parse(schemaText) as object;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [{ path: "", message: `the column schema is not valid JSON: ${message}` }];
  }

  const ajv = new Ajv({ allErrors: true, schemaId: "auto" });
  let validate: SchemaValidator;
  try {
    validate = ajv.compile(schema) as unknown as SchemaValidator;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [{ path: "", message: `the column schema does not compile: ${message}` }];
  }

  if (validate(data)) return [];

  const issues = (validate.errors ?? []).map((error) => {
    const parent = normalizePath(error.dataPath);
    const missing = (error.params as { missingProperty?: string }).missingProperty;
    const path = missing ? (parent ? `${parent}.${missing}` : missing) : parent;
    return { path, message: error.message ?? "is invalid" };
  });

  return collapseBranchErrors(issues);
}

/**
 * Cross-row invariants (ADR-096 D10). Each rule needs more than one row, or a
 * row's shape as a whole, which is why the schema cannot hold them.
 */
function invariantIssues(services: Record<string, StackRow>, relations: Relation[]): DeclarationIssue[] {
  const issues: DeclarationIssue[] = [];

  for (const [name, row] of Object.entries(services)) {
    const path = `services.${name}.healthcheck`;
    if (isOneShot(row) && row.healthcheck) {
      issues.push({ path, message: `must be absent: "${name}" is one-shot (restart: "no")` });
    }
    if (!isOneShot(row) && !row.healthcheck) {
      issues.push({ path, message: `is required on the long-running row "${name}"` });
    }
  }

  relations.forEach((relation, index) => {
    const path = `relations.${index}`;
    if (!Object.hasOwn(services, relation.from)) {
      issues.push({ path: `${path}.from`, message: `"${relation.from}" is not a row under services` });
    }
    if (!Object.hasOwn(services, relation.to)) {
      issues.push({ path: `${path}.to`, message: `"${relation.to}" is not a row under services` });
      return;
    }
    // `completed` is the completion condition of a one-shot row (ADR-096 D8);
    // waiting for a long-running row to complete never resolves.
    if (relation.when === "completed" && !isOneShot(services[relation.to])) {
      issues.push({
        path: `${path}.when`,
        message: `"completed" applies to a one-shot row, and "${relation.to}" is long-running`,
      });
    }
  });

  return issues;
}

/** Fill the defaults the renderer relies on, so no caller re-derives them. */
function normalize(data: {
  services: Record<string, StackRow>;
  relations?: Relation[];
  runtimeImages?: Record<string, RuntimeImage>;
}): ValidatedDeclaration {
  const services: Record<string, StackRow> = {};
  for (const [name, row] of Object.entries(data.services)) {
    services[name] = { ...row, migration: row.migration ?? "none" };
  }
  return {
    services,
    relations: data.relations ?? [],
    runtimeImages: data.runtimeImages ?? {},
  } as unknown as ValidatedDeclaration;
}

/**
 * Validate the declaration text against the column schema text.
 *
 * Both inputs arrive as text so the library never reads a file (ADR-097 D2):
 * the caller owns every path.
 */
export function validateDeclaration(declarationText: string, schemaText: string): DeclarationValidation {
  const parsed = parseDeclaration(declarationText);
  if (!parsed.ok) return parsed;

  const fromSchema = schemaIssues(parsed.data, schemaText);
  if (fromSchema.length > 0) return { ok: false, issues: fromSchema };

  const data = parsed.data as {
    services: Record<string, StackRow>;
    relations?: Relation[];
    runtimeImages?: Record<string, RuntimeImage>;
  };
  const fromInvariants = invariantIssues(data.services, data.relations ?? []);
  if (fromInvariants.length > 0) return { ok: false, issues: fromInvariants };

  return { ok: true, declaration: normalize(data) };
}
