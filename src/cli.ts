#!/usr/bin/env node
// Command line entry point: argument parsing, dispatch and file IO.

import { readFileSync, writeFileSync } from "node:fs";
import { DslError, parseSchema } from "./dsl.ts";
import { generateMermaid } from "./mermaid.ts";
import { resolveSchema, validateSchema } from "./schema.ts";
import type { Finding, ResolvedSchema } from "./schema.ts";
import { generateSql, isDialect } from "./sql.ts";
import type { Dialect } from "./sql.ts";
import { isTheme, renderErSvg } from "./svg.ts";
import type { Theme } from "./svg.ts";

export interface CliIo {
  out: (text: string) => void;
  err: (text: string) => void;
}

const defaultIo: CliIo = {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
};

const USAGE = `dbtool - schema DSL to SQL and ER diagrams

Usage:
  dbtool <schema.dsl|-> --sql <postgres|sqlite|mysql> [--out <schema.sql>]
  dbtool <schema.dsl|-> --svg <er.svg> [--theme <light|dark>]
  dbtool <schema.dsl|-> --mermaid <er.mmd>
  dbtool check <schema.dsl|-> [--json]

Commands:
  check                    Validate a schema: duplicates, dangling references, reserved words

Options:
  --sql <dialect>          Emit CREATE TABLE SQL for postgres, sqlite or mysql
  --out <file>             Write SQL to a file instead of stdout ("-" prints to stdout)
  --svg <file>             Write a standalone ER diagram SVG ("-" prints to stdout)
  --mermaid <file>         Write a Mermaid erDiagram ("-" prints to stdout)
  --theme <light|dark>     ER diagram palette (default: light)
  --json                   With check: print findings as JSON
  -h, --help               Show this help
  --version                Show the version
`;

interface ParsedArgs {
  command: "generate" | "check";
  file: string | null;
  sql: Dialect | null;
  out: string | null;
  svg: string | null;
  mermaid: string | null;
  theme: Theme;
  themeGiven: boolean;
  json: boolean;
}

class UsageError extends Error {}

function parseArgs(argv: string[]): ParsedArgs | "help" | "version" {
  const options: ParsedArgs = {
    command: "generate",
    file: null,
    sql: null,
    out: null,
    svg: null,
    mermaid: null,
    theme: "light",
    themeGiven: false,
    json: false,
  };
  const positionals: string[] = [];
  let index = 0;
  while (index < argv.length) {
    const arg = argv[index] as string;
    const takeValue = (flag: string): string => {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) throw new UsageError(`option ${flag} needs a value`);
      index += 1;
      return value;
    };
    if (arg === "-h" || arg === "--help") return "help";
    if (arg === "--version") return "version";
    if (arg === "--sql") {
      const value = takeValue("--sql");
      if (!isDialect(value)) throw new UsageError(`unknown SQL dialect '${value}' (expected postgres, sqlite or mysql)`);
      if (options.sql !== null) throw new UsageError("--sql given more than once");
      options.sql = value;
    } else if (arg === "--out") {
      if (options.out !== null) throw new UsageError("--out given more than once");
      options.out = takeValue("--out");
    } else if (arg === "--svg") {
      if (options.svg !== null) throw new UsageError("--svg given more than once");
      options.svg = takeValue("--svg");
    } else if (arg === "--mermaid") {
      if (options.mermaid !== null) throw new UsageError("--mermaid given more than once");
      options.mermaid = takeValue("--mermaid");
    } else if (arg === "--theme") {
      const value = takeValue("--theme");
      if (!isTheme(value)) throw new UsageError(`unknown theme '${value}' (expected light or dark)`);
      if (options.themeGiven) throw new UsageError("--theme given more than once");
      options.theme = value;
      options.themeGiven = true;
    } else if (arg === "--json") {
      if (options.json) throw new UsageError("--json given more than once");
      options.json = true;
    } else if (arg.startsWith("-") && arg !== "-") {
      throw new UsageError(`unknown option '${arg}'`);
    } else {
      positionals.push(arg);
    }
    index += 1;
  }

  if (positionals[0] === "check") {
    options.command = "check";
    if (positionals.length > 2) throw new UsageError(`unexpected argument '${positionals[2]}'`);
    if (positionals[1] === undefined) throw new UsageError("check needs a schema file: dbtool check <schema.dsl>");
    options.file = positionals[1];
  } else {
    if (positionals.length > 1) throw new UsageError(`unexpected argument '${positionals[1]}'`);
    options.file = positionals[0] ?? null;
  }
  return options;
}

function readVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: string };
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function formatFinding(file: string, finding: Finding): string {
  return `${file}:${finding.line}:${finding.col}: error: ${finding.message}\n`;
}

function writeOutput(target: string | null, content: string, io: CliIo, what: string): number {
  if (target === null || target === "-") {
    io.out(content);
    return 0;
  }
  try {
    writeFileSync(target, content);
    io.err(`wrote ${what} to ${target}\n`);
    return 0;
  } catch (error) {
    io.err(`dbtool: cannot write '${target}': ${(error as Error).message}\n`);
    return 1;
  }
}

function loadSchema(file: string, io: CliIo): ResolvedSchema | number {
  const label = file === "-" ? "(stdin)" : file;
  let source: string;
  try {
    source = readFileSync(file === "-" ? 0 : file, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    const reason = code === "ENOENT" ? "no such file" : (error as Error).message;
    io.err(`dbtool: cannot read '${label}': ${reason}\n`);
    return 1;
  }
  try {
    return resolveSchema(parseSchema(source.replace(/^\uFEFF/, "")));
  } catch (error) {
    if (error instanceof DslError) {
      io.err(`${label}:${error.line}:${error.col}: error: ${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

export function main(argv: string[], io: CliIo = defaultIo): number {
  let parsed: ParsedArgs | "help" | "version";
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      io.err(`dbtool: ${error.message}\n\nRun 'dbtool --help' for usage.\n`);
      return 2;
    }
    throw error;
  }
  if (parsed === "help") {
    io.out(USAGE);
    return 0;
  }
  if (parsed === "version") {
    io.out(`${readVersion()}\n`);
    return 0;
  }
  const options = parsed;

  if (options.command === "check") {
    if (options.sql !== null || options.out !== null || options.svg !== null || options.mermaid !== null || options.themeGiven) {
      io.err("dbtool: check does not accept --sql, --out, --svg, --mermaid or --theme\n");
      return 2;
    }
  } else {
    if (options.json) {
      io.err("dbtool: --json requires check\n");
      return 2;
    }
    if (options.themeGiven && options.svg === null) {
      io.err("dbtool: --theme requires --svg\n");
      return 2;
    }
    if (options.out !== null && options.sql === null) {
      io.err("dbtool: --out requires --sql\n");
      return 2;
    }
    if (options.sql === null && options.svg === null && options.mermaid === null) {
      io.err("dbtool: nothing to generate: pass --sql <dialect>, --svg <file> and/or --mermaid <file>\n");
      return 2;
    }
    const sqlToStdout = options.sql !== null && (options.out === null || options.out === "-");
    const toStdout = [sqlToStdout, options.svg === "-", options.mermaid === "-"].filter(Boolean).length;
    if (toStdout > 1) {
      io.err("dbtool: only one output can go to stdout; give the others a file\n");
      return 2;
    }
  }

  if (options.file === null) {
    io.err(`dbtool: missing schema file\n\n${USAGE}`);
    return 2;
  }

  const loaded = loadSchema(options.file, io);
  if (typeof loaded === "number") return loaded;
  const schema = loaded;
  const fileLabel = options.file === "-" ? "(stdin)" : options.file;

  if (options.command === "check") {
    const findings = validateSchema(schema);
    const columns = schema.tables.reduce((sum, table) => sum + table.columns.length, 0);
    if (options.json) {
      io.out(
        `${JSON.stringify(
          {
            file: fileLabel,
            ok: findings.length === 0,
            tables: schema.tables.length,
            columns,
            findings,
          },
          null,
          2,
        )}\n`,
      );
      return findings.length > 0 ? 1 : 0;
    }
    if (findings.length > 0) {
      for (const finding of findings) io.out(formatFinding(fileLabel, finding));
      return 1;
    }
    io.out(`${fileLabel}: OK (${schema.tables.length} tables, ${columns} columns)\n`);
    return 0;
  }

  // Reserved words are quoted safely in the output, so only structural
  // problems block generation; `check` reports the reserved ones too.
  const blocking = validateSchema(schema).filter((finding) => finding.kind !== "reserved-identifier");
  if (blocking.length > 0) {
    for (const finding of blocking) io.err(formatFinding(fileLabel, finding));
    io.err(`dbtool: schema has ${blocking.length} problem${blocking.length === 1 ? "" : "s"}; run 'dbtool check ${fileLabel}' for all findings\n`);
    return 1;
  }

  let code = 0;
  if (options.sql !== null) {
    code = Math.max(code, writeOutput(options.out, generateSql(schema, options.sql), io, "SQL"));
  }
  if (options.svg !== null) {
    code = Math.max(code, writeOutput(options.svg, renderErSvg(schema, { theme: options.theme }), io, "ER diagram"));
  }
  if (options.mermaid !== null) {
    code = Math.max(code, writeOutput(options.mermaid, generateMermaid(schema), io, "Mermaid diagram"));
  }
  return code;
}

const isMain = (import.meta as ImportMeta & { main?: boolean }).main === true;
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
