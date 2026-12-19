import assert from "node:assert/strict";
import { test } from "node:test";
import { DslError, parseSchema } from "../src/dsl.ts";
import { resolveSchema, validateSchema } from "../src/schema.ts";
import type { Finding } from "../src/schema.ts";

function resolved(source: string) {
  return resolveSchema(parseSchema(source));
}

function kinds(findings: Finding[]): string[] {
  return findings.map((finding) => finding.kind);
}

test("infers integer for pk columns and follows references transitively", () => {
  const schema = resolved(`
    table orgs { id pk; }
    table users { id pk; org_id -> orgs.id; }
    table posts { author_id -> users.id; }
  `);
  assert.deepEqual(schema.tables[0]!.columns[0]!.type, { base: "integer", params: [] });
  assert.deepEqual(schema.tables[1]!.columns[1]!.type, { base: "integer", params: [] });
  assert.deepEqual(schema.tables[2]!.columns[0]!.type, { base: "integer", params: [] });
});

test("a primary key that is also a foreign key copies the referenced type", () => {
  const schema = resolved(`
    table orgs { id bigint pk; }
    table users { org_id pk -> orgs.id; }
  `);
  assert.deepEqual(schema.tables[1]!.columns[0]!.type, { base: "bigint", params: [] });
});

test("copies type parameters when inferring from a referenced column", () => {
  const schema = resolved(`
    table orgs { code varchar(12) unique; }
    table users { org_code -> orgs.code; }
  `);
  assert.deepEqual(schema.tables[1]!.columns[0]!.type, { base: "varchar", params: [12] });
});

test("rejects a column with no type, pk or reference", () => {
  assert.throws(
    () => resolved("table t { a; }"),
    (error: unknown) => error instanceof DslError && /column 't.a' has no type/.test(error.message),
  );
});

test("reports a cycle of untyped references instead of looping", () => {
  assert.throws(
    () => resolved("table a { x -> b.y; } table b { y -> a.x; }"),
    (error: unknown) => error instanceof DslError && /cannot infer the type/.test(error.message),
  );
});

test("rejects unknown table options with their position", () => {
  assert.throws(
    () => resolved('table t { option engine = "innodb"; id pk; }'),
    (error: unknown) => error instanceof DslError && /unknown table option 'engine'/.test(error.message),
  );
});

test("rejects a non-string comment option", () => {
  assert.throws(
    () => resolved("table t { option comment = 5; id pk; }"),
    (error: unknown) => error instanceof DslError && /needs a string value/.test(error.message),
  );
});

test("names unnamed indexes from the table and columns", () => {
  const schema = resolved("table users { id pk; index (email, created_at); }");
  assert.equal(schema.tables[0]!.indexes[0]!.name, "ix_users_email_created_at");
});

test("a clean schema has no findings", () => {
  assert.deepEqual(validateSchema(resolved("table users { id pk; email varchar(255) unique not null; }")), []);
});

test("flags duplicate table names", () => {
  const findings = validateSchema(resolved("table users { id pk; } table users { id pk; }"));
  assert.deepEqual(kinds(findings), ["duplicate-table"]);
});

test("flags duplicate column names", () => {
  const findings = validateSchema(resolved("table t { id pk; id int; }"));
  assert.deepEqual(kinds(findings), ["duplicate-column"]);
});

test("flags a reference to a missing table", () => {
  const findings = validateSchema(resolved("table t { id pk; ghost_id int -> ghosts.id; }"));
  assert.deepEqual(kinds(findings), ["unknown-fk-table"]);
});

test("flags a reference to a missing column", () => {
  const findings = validateSchema(resolved("table t { id pk; org_id int -> orgs.nope; } table orgs { id pk; }"));
  assert.deepEqual(kinds(findings), ["unknown-fk-column"]);
});

test("flags an index on a missing column", () => {
  const findings = validateSchema(resolved("table t { id pk; index (missing); }"));
  assert.deepEqual(kinds(findings), ["unknown-index-column"]);
});

test("flags duplicate index names across tables", () => {
  const findings = validateSchema(
    resolved("table a { id pk; index idx_id (id); } table b { id pk; index idx_id (id); }"),
  );
  assert.deepEqual(kinds(findings), ["duplicate-index"]);
  assert.match(findings[0]!.message, /idx_id/);
});

test("flags reserved words used as identifiers", () => {
  const findings = validateSchema(resolved("table order { select varchar(10); }"));
  assert.deepEqual(kinds(findings), ["reserved-identifier", "reserved-identifier"]);
  assert.match(findings[0]!.message, /'order'/);
  assert.match(findings[1]!.message, /'select'/);
});

test("flags a table with no columns", () => {
  const findings = validateSchema(resolved("table t { }"));
  assert.deepEqual(kinds(findings), ["empty-table"]);
});
