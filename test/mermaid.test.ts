import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parseSchema } from "../src/dsl.ts";
import { generateMermaid, mermaidId } from "../src/mermaid.ts";
import { resolveSchema } from "../src/schema.ts";
import { main } from "../src/cli.ts";

const SCHEMA = `
table orgs {
  id int pk;
}
table users {
  id int pk;
  org_id -> orgs.id not null;
  email varchar(255) unique;
  nickname text;
}
table invites {
  id int pk;
  user_id -> users.id unique;
  referrer_id -> users.id;
}
`;

function mermaid(source = SCHEMA): string {
  return generateMermaid(resolveSchema(parseSchema(source)));
}

test("tables and columns become Mermaid entities with keys", () => {
  const output = mermaid();
  assert.match(output, /^erDiagram\n/);
  assert.match(output, /\n {2}orgs \{\n {4}int id PK\n {2}\}/);
  assert.match(output, /\n {2}users \{\n {4}int id PK\n {4}int org_id FK\n {4}varchar_255 email UK\n {4}text nickname\n {2}\}/);
});

test("references become relationships with the right cardinality", () => {
  const lines = mermaid().split("\n").filter((line) => line.includes("--"));
  assert.ok(lines.includes('  orgs ||--|{ users : "org_id"'), "NOT NULL FK is one-or-more");
  assert.ok(lines.includes('  users ||--o| invites : "user_id"'), "UNIQUE FK is zero-or-one");
  assert.ok(lines.includes('  users ||--o{ invites : "referrer_id"'), "nullable FK is zero-or-more");
});

test("identifiers and types are sanitized for Mermaid", () => {
  assert.equal(mermaidId("my-table"), "my_table");
  assert.equal(mermaidId("2fa"), "_2fa");
  assert.equal(mermaidId("plain_name"), "plain_name");
  const output = mermaid("table metrics {\n  amount decimal(10,2) pk;\n}");
  assert.match(output, /metrics \{/);
  assert.match(output, /decimal_10_2 amount PK/);
});

test("an empty schema is still a valid diagram", () => {
  assert.equal(mermaid(""), "erDiagram\n");
});

test("CLI: --mermaid prints the diagram", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dbtool-mermaid-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "schema.dsl");
  writeFileSync(file, SCHEMA);

  let out = "";
  let err = "";
  const code = main([file, "--mermaid", "-"], { out: (text) => (out += text), err: (text) => (err += text) });
  assert.equal(code, 0, err);
  assert.match(out, /^erDiagram\n/);
  assert.equal(err, "");
});

test("CLI: --mermaid writes a file", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dbtool-mermaid-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "schema.dsl");
  writeFileSync(file, SCHEMA);
  const target = join(dir, "er.mmd");

  let err = "";
  const code = main([file, "--mermaid", target], { out: () => {}, err: (text) => (err += text) });
  assert.equal(code, 0, err);
  assert.match(err, /wrote Mermaid diagram/);
});

test("CLI: only one output may go to stdout", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dbtool-mermaid-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "schema.dsl");
  writeFileSync(file, SCHEMA);

  let err = "";
  const code = main([file, "--sql", "postgres", "--mermaid", "-"], {
    out: () => {},
    err: (text) => (err += text),
  });
  assert.equal(code, 2);
  assert.match(err, /only one output can go to stdout/);
});

test("CLI: check rejects --mermaid", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dbtool-mermaid-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "schema.dsl");
  writeFileSync(file, SCHEMA);

  let err = "";
  const code = main(["check", file, "--mermaid", "-"], { out: () => {}, err: (text) => (err += text) });
  assert.equal(code, 2);
  assert.match(err, /check does not accept --sql, --out, --svg, --mermaid or --theme/);
});

test("CLI: --help documents --mermaid", () => {
  let out = "";
  assert.equal(main(["--help"], { out: (text) => (out += text), err: () => {} }), 0);
  assert.match(out, /--mermaid <file>/);
});
