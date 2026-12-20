// Mermaid erDiagram export: renders in GitHub/GitLab Markdown, docs sites and
// the Mermaid live editor, so a schema can be pasted into a README as-is.

import type { ResolvedSchema } from "./schema.ts";

/** Mermaid identifiers are word-like; keep names readable but safe. */
export function mermaidId(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_]/g, "_");
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `_${cleaned}`;
}

function mermaidType(base: string, params: readonly number[]): string {
  const full = params.length > 0 ? `${base}_${params.join("_")}` : base;
  const cleaned = full.replace(/[^A-Za-z0-9_]/g, "_");
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `_${cleaned}`;
}

function label(value: string): string {
  return value.replace(/"/g, "'");
}

export function generateMermaid(schema: ResolvedSchema): string {
  const lines: string[] = ["erDiagram"];

  for (const table of schema.tables) {
    lines.push(`  ${mermaidId(table.name)} {`);
    for (const column of table.columns) {
      const keys: string[] = [];
      if (column.pk) keys.push("PK");
      if (column.references) keys.push("FK");
      if (column.unique && !column.pk) keys.push("UK");
      const suffix = keys.length > 0 ? ` ${keys.join(",")}` : "";
      lines.push(`    ${mermaidType(column.type.base, column.type.params)} ${mermaidId(column.name)}${suffix}`);
    }
    lines.push("  }");
  }

  for (const table of schema.tables) {
    for (const column of table.columns) {
      const reference = column.references;
      if (!reference) continue;
      // A FK is many-to-one: one parent row, zero-or-more children (or exactly
      // one when the column is NOT NULL, or zero-or-one when it is UNIQUE).
      const right = column.unique ? "o|" : column.notNull ? "|{" : "o{";
      lines.push(
        `  ${mermaidId(reference.table)} ||--${right} ${mermaidId(table.name)} : "${label(column.name)}"`,
      );
    }
  }

  return `${lines.join("\n")}\n`;
}
