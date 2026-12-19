import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSchema } from "../src/dsl.ts";
import { resolveSchema } from "../src/schema.ts";
import { generateSql } from "../src/sql.ts";
import type { Dialect } from "../src/sql.ts";

function sql(source: string, dialect: Dialect): string {
  return generateSql(resolveSchema(parseSchema(source)), dialect);
}

test("postgres: types, constraints and quoted identifiers", () => {
  const output = sql(
    `table orgs { id pk; name varchar(120) not null; }
     table users { id pk; org_id -> orgs.id; email varchar(255) unique not null; created_at timestamp default now; }`,
    "postgres",
  );
  assert.match(output, /CREATE TABLE "orgs" \(\n  "id" INTEGER PRIMARY KEY,\n  "name" VARCHAR\(120\) NOT NULL\n\);/);
  assert.match(output, /"created_at" TIMESTAMP DEFAULT now\(\)/);
  assert.match(
    output,
    /ALTER TABLE "users" ADD CONSTRAINT "fk_users_org_id" FOREIGN KEY \("org_id"\) REFERENCES "orgs" \("id"\);/,
  );
});

test("sqlite: foreign keys are inline because ALTER TABLE cannot add them", () => {
  const output = sql(`table orgs { id pk; } table users { id pk; org_id -> orgs.id not null; }`, "sqlite");
  assert.match(output, /"org_id" INTEGER NOT NULL REFERENCES "orgs" \("id"\)/);
  assert.doesNotMatch(output, /ALTER TABLE/);
});

test("mysql: backtick identifiers and dialect-specific types", () => {
  const output = sql(`table users { id pk; active boolean default true; created_at timestamp default now; }`, "mysql");
  assert.match(output, /CREATE TABLE `users` \(\n  `id` INT PRIMARY KEY,/);
  assert.match(output, /`active` TINYINT\(1\) DEFAULT TRUE/);
  assert.match(output, /`created_at` DATETIME DEFAULT CURRENT_TIMESTAMP/);
});

test("every foreign key statement comes after every CREATE TABLE", () => {
  const output = sql(
    `table posts { id pk; author_id -> users.id; }
     table users { id pk; org_id -> orgs.id; }
     table orgs { id pk; }`,
    "postgres",
  );
  const lastCreate = output.lastIndexOf("CREATE TABLE");
  const firstAlter = output.indexOf("ALTER TABLE");
  assert.ok(firstAlter > lastCreate, "ALTER TABLE must follow all CREATE TABLE statements");
  assert.ok(output.indexOf("fk_posts_author_id") < output.indexOf("fk_users_org_id"));
});

test("composite primary keys become a table constraint", () => {
  const output = sql(`table memberships { user_id pk; org_id pk; role varchar(20); }`, "postgres");
  assert.match(
    output,
    /CREATE TABLE "memberships" \(\n  "user_id" INTEGER,\n  "org_id" INTEGER,\n  "role" VARCHAR\(20\),\n  PRIMARY KEY \("user_id", "org_id"\)\n\);/,
  );
});

test("emits named and unique indexes", () => {
  const output = sql(`table users { id pk; email varchar(255); index (email); unique index idx_email (email); }`, "postgres");
  assert.match(output, /CREATE INDEX "ix_users_email" ON "users" \("email"\);/);
  assert.match(output, /CREATE UNIQUE INDEX "idx_email" ON "users" \("email"\);/);
});

test("string defaults are quoted and escaped", () => {
  const output = sql(`table t { id pk; name varchar(10) default "O'Brien"; }`, "postgres");
  assert.match(output, /DEFAULT 'O''Brien'/);
});

test("mysql string literals escape backslashes", () => {
  const output = sql(String.raw`table t { id pk; path varchar(20) default "C:\temp\\"; }`, "mysql");
  assert.match(output, /DEFAULT 'C:\\\\temp\\\\'/);
});

test("sqlite: now maps to CURRENT_TIMESTAMP", () => {
  const output = sql(`table t { id pk; created_at timestamp default now; }`, "sqlite");
  assert.match(output, /DEFAULT CURRENT_TIMESTAMP/);
});

test("table comments render per dialect", () => {
  const source = `table users { option comment = "People & accounts"; id pk; }`;
  assert.match(sql(source, "postgres"), /COMMENT ON TABLE "users" IS 'People & accounts';/);
  assert.match(sql(source, "mysql"), /\) COMMENT='People & accounts';/);
  assert.match(sql(source, "sqlite"), /-- People & accounts\nCREATE TABLE "users"/);
});

test("if_not_exists option changes the CREATE statement", () => {
  assert.match(sql(`table t { option if_not_exists; id pk; }`, "postgres"), /CREATE TABLE IF NOT EXISTS "t"/);
});

test("reserved words are quoted rather than rejected by the generator", () => {
  assert.match(sql(`table order { select varchar(10); }`, "postgres"), /CREATE TABLE "order"/);
  assert.match(sql(`table order { select varchar(10); }`, "postgres"), /"select" VARCHAR\(10\)/);
  assert.match(sql(`table order { select int; }`, "mysql"), /CREATE TABLE `order`/);
});

test("maps common types per dialect", () => {
  const source = `table t {
    id pk;
    a uuid;
    b jsonb;
    c boolean;
    d bigint;
    e varchar;
    f decimal(10, 2);
    g blob;
    h weirdtype(3);
  }`;
  const pg = sql(source, "postgres");
  assert.match(pg, /"a" UUID,/);
  assert.match(pg, /"b" JSONB,/);
  assert.match(pg, /"c" BOOLEAN,/);
  assert.match(pg, /"d" BIGINT,/);
  assert.match(pg, /"e" VARCHAR,/);
  assert.match(pg, /"f" DECIMAL\(10, 2\),/);
  assert.match(pg, /"g" BYTEA,/);
  assert.match(pg, /"h" WEIRDTYPE\(3\)\n/);

  const my = sql(source, "mysql");
  assert.match(my, /`a` CHAR\(36\),/);
  assert.match(my, /`b` JSON,/);
  assert.match(my, /`c` TINYINT\(1\),/);
  assert.match(my, /`e` VARCHAR\(255\),/);

  const lite = sql(source, "sqlite");
  assert.match(lite, /"a" TEXT,/);
  assert.match(lite, /"c" INTEGER,/);
  assert.match(lite, /"d" INTEGER,/);
  assert.match(lite, /"g" BLOB,/);
});

test("self references become a foreign key on the same table", () => {
  const output = sql(`table employees { id pk; manager_id -> employees.id; }`, "postgres");
  assert.match(
    output,
    /ALTER TABLE "employees" ADD CONSTRAINT "fk_employees_manager_id" FOREIGN KEY \("manager_id"\) REFERENCES "employees" \("id"\);/,
  );
});
