import assert from "node:assert/strict";
import { test } from "node:test";
import { DslError, parseSchema } from "../src/dsl.ts";

test("parses tables, columns, types and modifiers", () => {
  const ast = parseSchema(`table users {
    id pk;
    email varchar(255) unique not null;
  }`);
  assert.equal(ast.tables.length, 1);
  const table = ast.tables[0]!;
  assert.equal(table.name, "users");
  const [id, email] = table.columns;
  assert.equal(id!.name, "id");
  assert.equal(id!.type, null);
  assert.equal(id!.pk, true);
  assert.deepEqual(email!.type, { base: "varchar", params: [255] });
  assert.equal(email!.unique, true);
  assert.equal(email!.notNull, true);
});

test("parses references, named indexes and unique indexes", () => {
  const ast = parseSchema(`table posts {
    id pk;
    author_id -> users.id;
    index (author_id);
    unique index idx_slug (slug);
    index idx_pair (a, b);
  }`);
  const table = ast.tables[0]!;
  assert.deepEqual(table.columns[1]!.references, { table: "users", column: "id" });
  assert.deepEqual(
    table.indexes.map((index) => ({ name: index.name, columns: index.columns, unique: index.unique })),
    [
      { name: null, columns: ["author_id"], unique: false },
      { name: "idx_slug", columns: ["slug"], unique: true },
      { name: "idx_pair", columns: ["a", "b"], unique: false },
    ],
  );
});

test("parses table options", () => {
  const ast = parseSchema(`table logs {
    option comment = "append only";
    option if_not_exists;
    id pk;
  }`);
  const [comment, ifNotExists] = ast.tables[0]!.options;
  assert.equal(comment!.name, "comment");
  assert.deepEqual(comment!.value, { kind: "string", value: "append only" });
  assert.equal(ifNotExists!.name, "if_not_exists");
  assert.equal(ifNotExists!.value, null);
});

test("skips comments and tolerates missing or doubled semicolons", () => {
  const ast = parseSchema(`# top comment
  // another comment
  table t {
    a int;;
    b int
    c int;
  }`);
  assert.deepEqual(ast.tables[0]!.columns.map((column) => column.name), ["a", "b", "c"]);
});

test("parses CRLF line endings", () => {
  const ast = parseSchema("table t {\r\n  a int;\r\n}\r\n");
  assert.equal(ast.tables[0]!.columns[0]!.name, "a");
});

test("accepts unicode identifiers and strings", () => {
  const ast = parseSchema(`table café {
    naïve varchar(10) default "héllo";
  }`);
  assert.equal(ast.tables[0]!.name, "café");
  assert.equal(ast.tables[0]!.columns[0]!.name, "naïve");
  assert.deepEqual(ast.tables[0]!.columns[0]!.defaultValue, { kind: "string", value: "héllo" });
});

test("unescapes quotes and backslashes in strings", () => {
  const ast = parseSchema(String.raw`table t {
    a text default "say \"hi\"";
    b text default 'it\'s';
  }`);
  assert.deepEqual(ast.tables[0]!.columns[0]!.defaultValue, { kind: "string", value: 'say "hi"' });
  assert.deepEqual(ast.tables[0]!.columns[1]!.defaultValue, { kind: "string", value: "it's" });
});

test("parses decimal defaults but rejects fractional type parameters", () => {
  const ast = parseSchema(`table t { id pk; price decimal(10,2) default 1.5; }`);
  assert.deepEqual(ast.tables[0]!.columns[1]!.defaultValue, { kind: "number", value: 1.5 });
  assert.throws(
    () => parseSchema("table t { id pk; code varchar(10.5); }"),
    (error: unknown) => error instanceof DslError && /type parameter/.test(error.message),
  );
});

test("parses default values: negative numbers, calls and identifiers", () => {
  const ast = parseSchema(`table t {
    a int default -1;
    b uuid default gen_random_uuid();
    c timestamp default now;
    d boolean default true;
  }`);
  assert.deepEqual(ast.tables[0]!.columns.map((column) => column.defaultValue), [
    { kind: "number", value: -1 },
    { kind: "call", name: "gen_random_uuid" },
    { kind: "ident", value: "now" },
    { kind: "ident", value: "true" },
  ]);
});

test("reports the position of an unterminated table", () => {
  assert.throws(
    () => parseSchema("table t {\n  a int;\n"),
    (error: unknown) => {
      assert.ok(error instanceof DslError);
      assert.match(error.message, /unterminated table 't': missing '\}'/);
      assert.equal(error.line, 3);
      return true;
    },
  );
});

test("reports an unterminated string literal", () => {
  assert.throws(
    () => parseSchema('table t { a text default "oops; }'),
    (error: unknown) => error instanceof DslError && /unterminated string literal/.test(error.message),
  );
});

test("reports an unexpected character", () => {
  assert.throws(
    () => parseSchema("table t { a int @; }"),
    (error: unknown) => error instanceof DslError && /unexpected character '@'/.test(error.message),
  );
});
