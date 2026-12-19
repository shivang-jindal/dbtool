// Turns the parsed AST into a resolved schema (every column has a type) and
// validates it: duplicates, dangling references and reserved identifiers.

import { DslError } from "./dsl.ts";
import type { Position, SchemaAst, TypeRef, Value } from "./dsl.ts";
import { isReservedWord } from "./reserved.ts";

export interface ResolvedColumn {
  name: string;
  type: TypeRef;
  pk: boolean;
  unique: boolean;
  notNull: boolean;
  defaultValue: Value | null;
  references: { table: string; column: string } | null;
  pos: Position;
}

export interface ResolvedIndex {
  name: string;
  columns: string[];
  unique: boolean;
  pos: Position;
}

export interface ResolvedTable {
  name: string;
  columns: ResolvedColumn[];
  indexes: ResolvedIndex[];
  comment: string | null;
  ifNotExists: boolean;
  pos: Position;
}

export interface ResolvedSchema {
  tables: ResolvedTable[];
}

export type FindingKind =
  | "duplicate-table"
  | "duplicate-column"
  | "empty-table"
  | "unknown-fk-table"
  | "unknown-fk-column"
  | "unknown-index-column"
  | "duplicate-index"
  | "reserved-identifier";

export interface Finding {
  kind: FindingKind;
  message: string;
  line: number;
  col: number;
}

interface WorkingColumn extends Omit<ResolvedColumn, "type"> {
  type: TypeRef | null;
}

interface WorkingTable extends Omit<ResolvedTable, "columns"> {
  columns: WorkingColumn[];
}

/**
 * Resolves types: an omitted type is INTEGER for primary keys, and otherwise
 * copied from the referenced column (transitively). Reference and index names
 * are canonicalised to the case they were declared with.
 */
export function resolveSchema(ast: SchemaAst): ResolvedSchema {
  const tables: WorkingTable[] = ast.tables.map((table) => {
    let comment: string | null = null;
    let ifNotExists = false;
    for (const option of table.options) {
      if (option.name === "comment") {
        if (option.value?.kind !== "string") {
          throw new DslError("option 'comment' needs a string value", option.pos.line, option.pos.col);
        }
        if (comment !== null) throw new DslError("duplicate option 'comment'", option.pos.line, option.pos.col);
        comment = option.value.value;
      } else if (option.name === "if_not_exists") {
        if (option.value !== null) throw new DslError("option 'if_not_exists' takes no value", option.pos.line, option.pos.col);
        ifNotExists = true;
      } else {
        throw new DslError(`unknown table option '${option.name}' (supported: comment, if_not_exists)`, option.pos.line, option.pos.col);
      }
    }
    return {
      name: table.name,
      columns: table.columns.map((column) => ({
        name: column.name,
        type: column.type,
        pk: column.pk,
        unique: column.unique,
        notNull: column.notNull,
        defaultValue: column.defaultValue,
        references: column.references,
        pos: column.pos,
      })),
      indexes: table.indexes.map((index) => ({
        name: index.name ?? `ix_${table.name}_${index.columns.join("_")}`,
        columns: index.columns,
        unique: index.unique,
        pos: index.pos,
      })),
      comment,
      ifNotExists,
      pos: table.pos,
    };
  });

  // Case-insensitive lookup; with duplicates the first declaration wins and
  // the validator reports the duplicate.
  const lookup = new Map<string, WorkingTable>();
  for (const table of tables) {
    const key = table.name.toLowerCase();
    if (!lookup.has(key)) lookup.set(key, table);
  }

  const columns = tables.flatMap((table) => table.columns.map((column) => ({ table, column })));
  const unresolved = columns.filter((entry) => entry.column.type === null);
  let progress = true;
  while (progress && unresolved.some((entry) => entry.column.type === null)) {
    progress = false;
    for (const { column } of unresolved) {
      if (column.type !== null) continue;
      const reference = column.references;
      if (reference) {
        const targetTable = lookup.get(reference.table.toLowerCase());
        const targetColumn = targetTable?.columns.find((candidate) => candidate.name.toLowerCase() === reference.column.toLowerCase());
        if (targetColumn?.type) {
          column.type = { base: targetColumn.type.base, params: [...targetColumn.type.params] };
          progress = true;
          continue;
        }
      }
      if (column.pk) {
        column.type = { base: "integer", params: [] };
        progress = true;
      }
    }
  }

  const stuck = unresolved.find((entry) => entry.column.type === null);
  if (stuck) {
    const { table, column } = stuck;
    const hint = column.references
      ? `cannot infer the type of '${table.name}.${column.name}' from '${column.references.table}.${column.references.column}'`
      : `column '${table.name}.${column.name}' has no type`;
    throw new DslError(`${hint}; give it an explicit type (for example: ${column.name} integer)`, column.pos.line, column.pos.col);
  }

  // Canonicalise reference targets and index columns to the declared case so
  // the generated SQL uses exactly the identifiers that were defined.
  for (const table of tables) {
    for (const column of table.columns) {
      const reference = column.references;
      if (!reference) continue;
      const targetTable = lookup.get(reference.table.toLowerCase());
      if (!targetTable) continue;
      const targetColumn = targetTable.columns.find((candidate) => candidate.name.toLowerCase() === reference.column.toLowerCase());
      column.references = {
        table: targetTable.name,
        column: targetColumn?.name ?? reference.column,
      };
    }
    for (const index of table.indexes) {
      index.columns = index.columns.map(
        (name) => table.columns.find((column) => column.name.toLowerCase() === name.toLowerCase())?.name ?? name,
      );
    }
  }

  return {
    tables: tables.map((table) => ({
      ...table,
      columns: table.columns.map((column) => ({ ...column, type: column.type as TypeRef })),
    })),
  };
}

/** Every problem in a resolved schema, in source order. */
export function validateSchema(schema: ResolvedSchema): Finding[] {
  const findings: Finding[] = [];
  const add = (kind: FindingKind, message: string, pos: Position): void => {
    findings.push({ kind, message, line: pos.line, col: pos.col });
  };

  const byName = new Map<string, ResolvedTable>();
  for (const table of schema.tables) {
    const key = table.name.toLowerCase();
    if (byName.has(key)) {
      add("duplicate-table", `duplicate table '${table.name}'`, table.pos);
    } else {
      byName.set(key, table);
    }
  }

  const indexNames = new Map<string, { table: string }>();
  for (const table of schema.tables) {
    if (isReservedWord(table.name)) {
      add("reserved-identifier", `reserved word '${table.name}' used as a table name`, table.pos);
    }
    if (table.columns.length === 0) {
      add("empty-table", `table '${table.name}' has no columns`, table.pos);
    }

    const columnNames = new Set<string>();
    for (const column of table.columns) {
      const key = column.name.toLowerCase();
      if (columnNames.has(key)) {
        add("duplicate-column", `duplicate column '${column.name}' in table '${table.name}'`, column.pos);
      }
      columnNames.add(key);

      if (isReservedWord(column.name)) {
        add("reserved-identifier", `reserved word '${column.name}' used as a column name in table '${table.name}'`, column.pos);
      }

      const reference = column.references;
      if (reference) {
        const target = byName.get(reference.table.toLowerCase());
        if (!target) {
          add("unknown-fk-table", `column '${table.name}.${column.name}' references unknown table '${reference.table}'`, column.pos);
        } else if (!target.columns.some((candidate) => candidate.name.toLowerCase() === reference.column.toLowerCase())) {
          add("unknown-fk-column", `column '${table.name}.${column.name}' references unknown column '${reference.table}.${reference.column}'`, column.pos);
        }
      }
    }

    for (const index of table.indexes) {
      const indexKey = index.name.toLowerCase();
      const previous = indexNames.get(indexKey);
      if (previous) {
        add(
          "duplicate-index",
          `duplicate index name '${index.name}' (already used on table '${previous.table}')`,
          index.pos,
        );
      } else {
        indexNames.set(indexKey, { table: table.name });
      }
      if (isReservedWord(index.name)) {
        add("reserved-identifier", `reserved word '${index.name}' used as an index name`, index.pos);
      }
      for (const name of index.columns) {
        if (!columnNames.has(name.toLowerCase())) {
          add("unknown-index-column", `index '${index.name}' on table '${table.name}' references unknown column '${name}'`, index.pos);
        }
      }
    }
  }

  return findings;
}
