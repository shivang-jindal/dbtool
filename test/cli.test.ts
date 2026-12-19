import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { main } from "../src/cli.ts";
import type { CliIo } from "../src/cli.ts";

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
  for (const flag of ["--sql", "--out", "--svg", "--theme", "--version", "check"]) {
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

test("check reports a valid schema", () => {
  const result = run(["check", SHOP]);
  assert.equal(result.code, 0);
  assert.match(result.out, /OK \(3 tables, 10 columns\)/);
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
  assert.match(result.err, /both/);
});

test("--theme without --svg is a usage error", () => {
  const result = run([SHOP, "--sql", "postgres", "--theme", "dark"]);
  assert.equal(result.code, 2);
  assert.match(result.err, /--theme requires --svg/);
});
