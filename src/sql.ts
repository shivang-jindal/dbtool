// SQL DDL generation for PostgreSQL, SQLite and MySQL.

import type { Value } from "./dsl.ts";
import type { ResolvedColumn, ResolvedSchema, ResolvedTable } from "./schema.ts";

export type Dialect = "postgres" | "sqlite" | "mysql";

export const DIALECTS: readonly Dialect[] = ["postgres", "sqlite", "mysql"];

export function isDialect(value: string): value is Dialect {
  return (DIALECTS as readonly string[]).includes(value);
}

/** Every identifier is quoted, so reserved words and mixed case survive. */
export function quoteIdent(name: string, dialect: Dialect): string {
  if (dialect === "mysql") return `\`${name.replaceAll("`", "``")}\``;
  return `"${name.replaceAll('"', '""')}"`;
}

function escapeSqlString(value: string, dialect: Dialect): string {
  const quoted = value.replaceAll("'", "''");
  // MySQL treats backslash as an escape character by default, so a literal
  // backslash (especially before the closing quote) must be doubled.
  return dialect === "mysql" ? quoted.replaceAll("\\", "\\\\") : quoted;
}

function mapType(type: ResolvedColumn["type"], dialect: Dialect): string {
  const params = type.params.length > 0 ? `(${type.params.join(", ")})` : "";
  switch (type.base) {
    case "int":
    case "integer":
      return dialect === "mysql" ? "INT" : "INTEGER";
    case "smallint":
      return dialect === "sqlite" ? "INTEGER" : "SMALLINT";
    case "bigint":
      return dialect === "sqlite" ? "INTEGER" : "BIGINT";
    case "serial":
      return dialect === "postgres" ? "SERIAL" : dialect === "mysql" ? "INT" : "INTEGER";
    case "varchar":
    case "string":
      if (type.params.length > 0) return `VARCHAR${params}`;
      return dialect === "mysql" ? "VARCHAR(255)" : "VARCHAR";
    case "char":
      if (type.params.length > 0) return `CHAR${params}`;
      return dialect === "mysql" ? "CHAR(1)" : "CHAR";
    case "text":
      return "TEXT";
    case "boolean":
    case "bool":
      return dialect === "postgres" ? "BOOLEAN" : dialect === "mysql" ? "TINYINT(1)" : "INTEGER";
    case "timestamp":
      return dialect === "postgres" ? "TIMESTAMP" : dialect === "mysql" ? "DATETIME" : "TEXT";
    case "timestamptz":
      return dialect === "postgres" ? "TIMESTAMPTZ" : dialect === "mysql" ? "TIMESTAMP" : "TEXT";
    case "datetime":
      return dialect === "postgres" ? "TIMESTAMP" : dialect === "mysql" ? "DATETIME" : "TEXT";
    case "date":
      return dialect === "sqlite" ? "TEXT" : "DATE";
    case "time":
      return dialect === "sqlite" ? "TEXT" : "TIME";
    case "uuid":
      return dialect === "postgres" ? "UUID" : dialect === "mysql" ? "CHAR(36)" : "TEXT";
    case "json":
      return dialect === "postgres" ? "JSON" : dialect === "mysql" ? "JSON" : "TEXT";
    case "jsonb":
      return dialect === "postgres" ? "JSONB" : dialect === "mysql" ? "JSON" : "TEXT";
    case "float":
      return dialect === "postgres" ? "DOUBLE PRECISION" : dialect === "mysql" ? "FLOAT" : "REAL";
    case "double":
      return dialect === "postgres" ? "DOUBLE PRECISION" : dialect === "mysql" ? "DOUBLE" : "REAL";
    case "real":
      return "REAL";
    case "decimal":
    case "numeric":
      return `DECIMAL${params}`;
    case "blob":
    case "bytea":
      return dialect === "postgres" ? "BYTEA" : "BLOB";
    default:
      return `${type.base.toUpperCase()}${params}`;
  }
}

function renderDefault(value: Value, dialect: Dialect): string {
  switch (value.kind) {
    case "string":
      return `'${escapeSqlString(value.value, dialect)}'`;
    case "number":
      return String(value.value);
    case "ident": {
      const lower = value.value.toLowerCase();
      if (lower === "now") return dialect === "postgres" ? "now()" : "CURRENT_TIMESTAMP";
      if (lower === "true" || lower === "false" || lower === "null") return lower.toUpperCase();
      return value.value;
    }
    case "call": {
      if (value.name.toLowerCase() === "now") return dialect === "postgres" ? "now()" : "CURRENT_TIMESTAMP";
      return `${value.name}()`;
    }
  }
}

function renderColumn(column: ResolvedColumn, dialect: Dialect, compositePk: boolean): string {
  const parts = [quoteIdent(column.name, dialect), mapType(column.type, dialect)];
  if (column.pk && !compositePk) parts.push("PRIMARY KEY");
  if (column.unique) parts.push("UNIQUE");
  if (column.notNull) parts.push("NOT NULL");
  if (column.defaultValue) parts.push(`DEFAULT ${renderDefault(column.defaultValue, dialect)}`);
  if (dialect === "sqlite" && column.references) {
    parts.push(`REFERENCES ${quoteIdent(column.references.table, dialect)} (${quoteIdent(column.references.column, dialect)})`);
  }
  return parts.join(" ");
}

function renderTable(table: ResolvedTable, dialect: Dialect): string {
  const pkColumns = table.columns.filter((column) => column.pk);
  const compositePk = pkColumns.length > 1;
  const lines = table.columns.map((column) => `  ${renderColumn(column, dialect, compositePk)}`);
  if (compositePk) {
    lines.push(`  PRIMARY KEY (${pkColumns.map((column) => quoteIdent(column.name, dialect)).join(", ")})`);
  }
  const prefix = table.ifNotExists ? "CREATE TABLE IF NOT EXISTS" : "CREATE TABLE";
  let statement = `${prefix} ${quoteIdent(table.name, dialect)} (\n${lines.join(",\n")}\n)`;
  if (dialect === "mysql" && table.comment !== null) {
    statement += ` COMMENT='${escapeSqlString(table.comment, dialect)}'`;
  }
  statement += ";";
  if (dialect === "sqlite" && table.comment !== null) {
    statement = `-- ${table.comment.replaceAll("\n", " ")}\n${statement}`;
  }
  return statement;
}

function renderForeignKeys(schema: ResolvedSchema, dialect: Dialect): string[] {
  // SQLite cannot add constraints with ALTER TABLE, so its foreign keys are
  // emitted inline by renderColumn instead.
  if (dialect === "sqlite") return [];
  const statements: string[] = [];
  for (const table of schema.tables) {
    for (const column of table.columns) {
      const reference = column.references;
      if (!reference) continue;
      const constraint = quoteIdent(`fk_${table.name}_${column.name}`, dialect);
      statements.push(
        `ALTER TABLE ${quoteIdent(table.name, dialect)} ADD CONSTRAINT ${constraint} ` +
          `FOREIGN KEY (${quoteIdent(column.name, dialect)}) ` +
          `REFERENCES ${quoteIdent(reference.table, dialect)} (${quoteIdent(reference.column, dialect)});`,
      );
    }
  }
  return statements;
}

function renderIndexes(schema: ResolvedSchema, dialect: Dialect): string[] {
  const statements: string[] = [];
  for (const table of schema.tables) {
    for (const index of table.indexes) {
      const unique = index.unique ? "UNIQUE " : "";
      const columns = index.columns.map((column) => quoteIdent(column, dialect)).join(", ");
      statements.push(`CREATE ${unique}INDEX ${quoteIdent(index.name, dialect)} ON ${quoteIdent(table.name, dialect)} (${columns});`);
    }
  }
  return statements;
}

function renderComments(schema: ResolvedSchema, dialect: Dialect): string[] {
  if (dialect !== "postgres") return [];
  return schema.tables
    .filter((table) => table.comment !== null)
    .map(
      (table) =>
        `COMMENT ON TABLE ${quoteIdent(table.name, dialect)} IS '${escapeSqlString(table.comment as string, dialect)}';`,
    );
}

export function generateSql(schema: ResolvedSchema, dialect: Dialect): string {
  const tables = schema.tables.map((table) => renderTable(table, dialect));
  const blocks = [
    tables.join("\n\n"),
    renderForeignKeys(schema, dialect).join("\n"),
    renderIndexes(schema, dialect).join("\n"),
    renderComments(schema, dialect).join("\n"),
  ].filter((block) => block.length > 0);
  return `${blocks.join("\n\n")}\n`;
}
