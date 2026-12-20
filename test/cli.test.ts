import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { main } from "../src/cli.ts";
import type { CliIo } from "../src/cli.ts";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

interface Captured {
  out: string;
  err: string;
  code: number;
}

function run(argv: string[]): Captured {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = { out: (text) => out.push(text), err: (text) => err.push(text) };
  const code = main(argv, io);
  return { out: out.join(""), err: err.join(""), code };
}

const SHOP = fileURLToPath(new URL("./fixtures/shop.dsl", import.meta.url));
const BROKEN = fileURLToPath(new URL("./fixtures/broken.dsl", import.meta.url));

test("--help exits 0 and documents every flag", () => {
  const result = run(["--help"]);
  assert.equal(result.code, 0);
  for (const flag of ["--sql", "--out", "--svg", "--theme", "--json", "--version", "check"]) {
    assert.ok(result.out.includes(flag), `help should mention ${flag}`);
  }
});

test("--version prints the package version", () => {
  const result = run(["--version"]);
  assert.equal(result.code, 0);
  assert.match(result.out, /^\d+\.\d+\.\d+\n$/);
});

test("an unknown flag is a usage error", () => {
  const result = run(["--nope"]);
  assert.equal(result.code, 2);
  assert.match(result.err, /unknown option '--nope'/);
});

test("an unknown SQL dialect is a usage error", () => {
  const result = run([SHOP, "--sql", "oracle"]);
  assert.equal(result.code, 2);
  assert.match(result.err, /unknown SQL dialect 'oracle'/);
});

test("generating without --sql or --svg is a usage error", () => {
  const result = run([SHOP]);
  assert.equal(result.code, 2);
  assert.match(result.err, /nothing to generate/);
});

test("a missing schema file exits 1 with a clear message", () => {
  const result = run([join(tmpdir(), "dbtool-does-not-exist.dsl"), "--sql", "postgres"]);
  assert.equal(result.code, 1);
  assert.match(result.err, /cannot read .*no such file/);
});

test("reads a schema from stdin with -", () => {
  const result = spawnSync(process.execPath, [CLI, "-", "--sql", "postgres"], {
    encoding: "utf8",
    input: "table t { id pk; }",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /CREATE TABLE "t"/);
});

test("check reports a valid schema", () => {
  const result = run(["check", SHOP]);
  assert.equal(result.code, 0);
  assert.match(result.out, /OK \(3 tables, 10 columns\)/);
});

test("check --json reports structured findings", () => {
  const ok = run(["check", SHOP, "--json"]);
  assert.equal(ok.code, 0);
  const clean = JSON.parse(ok.out) as { ok: boolean; tables: number; findings: unknown[] };
  assert.equal(clean.ok, true);
  assert.equal(clean.tables, 3);
  assert.deepEqual(clean.findings, []);

  const bad = run(["check", BROKEN, "--json"]);
  assert.equal(bad.code, 1);
  const broken = JSON.parse(bad.out) as { ok: boolean; findings: Array<{ kind: string }> };
  assert.equal(broken.ok, false);
  assert.ok(broken.findings.some((finding) => finding.kind === "duplicate-table"));
});

test("check reports findings and exits 1", () => {
  const result = run(["check", BROKEN]);
  assert.equal(result.code, 1);
  assert.match(result.out, /duplicate table 'users'/);
  assert.match(result.out, /references unknown table 'ghosts'/);
  assert.match(result.out, /reserved word 'order'/);
});

test("writes SQL and SVG to files", () => {
  const dir = mkdtempSync(join(tmpdir(), "dbtool-"));
  try {
    const sqlPath = join(dir, "schema.sql");
    const svgPath = join(dir, "er.svg");
    const result = run([SHOP, "--sql", "postgres", "--out", sqlPath, "--svg", svgPath, "--theme", "dark"]);
    assert.equal(result.code, 0);
    assert.match(readFileSync(sqlPath, "utf8"), /CREATE TABLE "users"/);
    assert.match(readFileSync(svgPath, "utf8"), /^<svg xmlns=/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("prints SQL to stdout when --out is omitted", () => {
  const result = run([SHOP, "--sql", "sqlite"]);
  assert.equal(result.code, 0);
  assert.match(result.out, /CREATE TABLE "users"/);
});

test("refuses to send SQL and the ER diagram both to stdout", () => {
  const result = run([SHOP, "--sql", "postgres", "--svg", "-"]);
  assert.equal(result.code, 2);
  assert.match(result.err, /only one output can go to stdout/);
});

test("--theme without --svg is a usage error", () => {
  const result = run([SHOP, "--sql", "postgres", "--theme", "dark"]);
  assert.equal(result.code, 2);
  assert.match(result.err, /--theme requires --svg/);
});

test("--json is only accepted with check", () => {
  const result = run([SHOP, "--sql", "postgres", "--json"]);
  assert.equal(result.code, 2);
  assert.match(result.err, /--json requires check/);
});
