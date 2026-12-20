# dbtool

One readable schema file in, PostgreSQL / SQLite / MySQL DDL and a standalone ER diagram SVG out. A local, zero-dependency replacement for the paid export and diagram tiers of dbdiagram.io: no account, no upload, no per-editor limits.

```sh
dbtool shop.dsl --sql postgres --out schema.sql
dbtool shop.dsl --svg er.svg --theme dark
dbtool shop.dsl --mermaid er.mmd
dbtool check shop.dsl
cat shop.dsl | dbtool - --sql sqlite
```

Requires Node 24 or newer (the CLI is TypeScript run directly by Node's type stripping).

Pass `-` as the schema file to read the DSL from stdin.

## Install

```sh
npm install -g dbtool
```

Or from a checkout, no install needed:

```sh
node src/cli.ts --help
```

## The DSL

```
# Comments run to the end of the line, with # or //.
table orgs {
  id pk;
  name varchar(120) not null;
  index (name);
}

table users {
  id pk;
  org_id -> orgs.id;            # type inferred from the referenced column
  email varchar(255) unique not null;
  created_at timestamp default now;
  option comment = "Accounts & logins";
}
```

- `table name { ... }` declares a table. Semicolons between items are optional.
- A column is `name [type] [modifiers...]`:
  - `pk` - primary key. A column with no type and `pk` becomes `INTEGER`.
  - `unique`, `not null`
  - `default <value>` - an integer or decimal number, a quoted string, a bare word (`now`, `true`, `null`) or a no-argument call (`gen_random_uuid()`).
  - `-> table.column` - a foreign key. With no explicit type, the column copies the referenced column's type (transitively); this wins over the `INTEGER` fallback when the column is also `pk`.
- `index [name] (a, b)` and `unique index [name] (a, b)` - indexes; unnamed ones are called `ix_<table>_<columns>`.
- Table options:
  - `option comment = "..."` - a table comment.
  - `option if_not_exists;` - emit `CREATE TABLE IF NOT EXISTS`.
- Strings use single or double quotes with `\"`, `\'` and `\\` escapes. Identifiers may contain unicode letters.
- Type parameters (`varchar(120)`, `decimal(10, 2)`) must be non-negative integers; decimal literals are allowed in `default` values.

Multiple primary key columns become a composite `PRIMARY KEY (...)` table constraint.

## SQL output

`--sql postgres|sqlite|mysql` writes DDL for the chosen dialect; `--out <file>` writes it to a file instead of stdout (`-` means stdout).

- Known types are mapped per dialect (`boolean` is `BOOLEAN` in PostgreSQL, `TINYINT(1)` in MySQL, `INTEGER` in SQLite; `jsonb` becomes `JSONB`/`JSON`/`TEXT`; and so on). Unknown types pass through uppercased.
- Every identifier is quoted (`"name"` in PostgreSQL and SQLite, `` `name` `` in MySQL), so reserved words and mixed case are safe.
- Foreign keys are emitted as `ALTER TABLE ... ADD CONSTRAINT` after all `CREATE TABLE` statements - except in SQLite, which cannot add constraints with `ALTER TABLE`, so its foreign keys are inline in the column definitions.
- `default now` becomes `now()` in PostgreSQL and `CURRENT_TIMESTAMP` in MySQL and SQLite.
- Table comments become `COMMENT ON TABLE` (PostgreSQL), an inline `COMMENT='...'` (MySQL) or a `--` line (SQLite).
- String literals escape single quotes everywhere and backslashes in MySQL, where backslash is an escape character by default.

## ER diagram

`--svg <file>` writes a standalone SVG (`-` for stdout) with a box per table, one row per column with `PK`/`FK` badges, and a line from each referencing table to its target (self references are drawn as a loop). `--theme light|dark` picks the palette (default light).

The SVG is self-contained - no external fonts or assets - and accessible: `role="img"`, `aria-labelledby`, a `<title>` and a `<desc>` describing the tables and relationships, plus a `<title>` per table.

## Mermaid diagram

`--mermaid <file>` (`-` for stdout) writes a Mermaid `erDiagram` instead, which GitHub, GitLab, docs sites and the Mermaid live editor render directly - handy for a README:

````md
```mermaid
erDiagram
  orgs {
    int id PK
  }
  users {
    int id PK
    int org_id FK
    varchar_255 email UK
  }
  orgs ||--|{ users : "org_id"
```
````

Types with parameters become safe names (`varchar(255)` → `varchar_255`) and identifiers are sanitized, because Mermaid only accepts word-like names. A reference becomes a `||--o{` relationship: one parent row, zero or more children (`|{` when the FK is `NOT NULL`, `o|` when it is `UNIQUE`).

## check

`dbtool check <schema.dsl>` validates:

- duplicate table and column names (case-insensitive),
- foreign keys that point at a missing table or column,
- indexes on missing columns,
- duplicate index names,
- empty tables,
- reserved words used as table, column or index names (a word is flagged if PostgreSQL, MySQL or SQLite reserves it).

Pass `--json` for a machine-readable report (`file`, `ok`, `tables`, `columns` and `findings`), useful in CI:

```sh
dbtool check shop.dsl --json
```

Exit codes: `0` success, `1` findings or an invalid schema, `2` usage error.

`check` is stricter than generation: it also rejects reserved words, while the generator quotes every identifier and only refuses structural problems.

## Limits

- No auto-increment/identity shortcut: `id pk` is `INTEGER PRIMARY KEY`, not `SERIAL`. Write the type you want (`id serial pk` in PostgreSQL) - it is mapped per dialect.
- No column comments, composite foreign keys, `ON DELETE`/`ON UPDATE` actions, `CHECK` constraints, or schema-qualified names.
- One file per schema, no includes.
- Unknown types and default expressions pass through unchanged; dbtool does not verify them against each dialect.
- `default now` is only valid for date/time columns in MySQL.
- The ER layout is a simple grid with straight lines; very large schemas get dense.

## Layout

```
src/cli.ts      argument parsing, dispatch, file IO
src/dsl.ts      lexer and parser for the schema DSL
src/schema.ts   type resolution and validation
src/sql.ts      PostgreSQL / SQLite / MySQL DDL generation
src/svg.ts      ER diagram SVG
src/reserved.ts reserved words shared with check
test/           node:test suites and fixtures
```

## License

MIT
