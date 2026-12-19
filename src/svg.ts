// Standalone, accessible ER diagram SVG: table boxes with column rows,
// PK/FK badges and relationship lines. No external assets or fonts.

import type { TypeRef } from "./dsl.ts";
import type { ResolvedSchema, ResolvedTable } from "./schema.ts";

export type Theme = "light" | "dark";

export const THEMES: readonly Theme[] = ["light", "dark"];

export function isTheme(value: string): value is Theme {
  return (THEMES as readonly string[]).includes(value);
}

interface Palette {
  background: string;
  box: string;
  border: string;
  titleText: string;
  text: string;
  muted: string;
  line: string;
  pk: string;
  pkBg: string;
  fk: string;
  fkBg: string;
}

const PALETTES: Record<Theme, Palette> = {
  light: {
    background: "#ffffff",
    box: "#f8fafc",
    border: "#cbd5e1",
    titleText: "#0f172a",
    text: "#334155",
    muted: "#64748b",
    line: "#94a3b8",
    pk: "#b45309",
    pkBg: "#fef3c7",
    fk: "#1d4ed8",
    fkBg: "#dbeafe",
  },
  dark: {
    background: "#0f172a",
    box: "#1e293b",
    border: "#475569",
    titleText: "#f1f5f9",
    text: "#cbd5e1",
    muted: "#94a3b8",
    line: "#64748b",
    pk: "#fbbf24",
    pkBg: "#451a03",
    fk: "#93c5fd",
    fkBg: "#172554",
  },
};

const FONT_FAMILY = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const ROW_HEIGHT = 22;
const HEADER_HEIGHT = 34;
const PAD_X = 14;
const PAD_BOTTOM = 10;
const BADGE_WIDTH = 22;
const BADGE_GAP = 4;
const BADGE_HEIGHT = 14;
const MARGIN = 32;
const GAP_X = 72;
const GAP_Y = 56;
const TITLE_SIZE = 13;
const NAME_SIZE = 12;
const TYPE_SIZE = 11;
const BADGE_SIZE = 9;

export interface ErSvgOptions {
  theme: Theme;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Point {
  x: number;
  y: number;
}

interface RowMetrics {
  name: string;
  type: string;
  badges: ("PK" | "FK")[];
}

interface TableMetrics {
  width: number;
  height: number;
  rows: RowMetrics[];
}

export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&apos;";
    }
  });
}

function textWidth(text: string, fontSize: number): number {
  return text.length * fontSize * 0.62;
}

function typeLabel(type: TypeRef): string {
  const base = type.base.toUpperCase();
  return type.params.length > 0 ? `${base}(${type.params.join(", ")})` : base;
}

function tableMetrics(table: ResolvedTable): TableMetrics {
  const rows: RowMetrics[] = table.columns.map((column) => {
    const badges: ("PK" | "FK")[] = [];
    if (column.pk) badges.push("PK");
    if (column.references) badges.push("FK");
    return { name: column.name, type: typeLabel(column.type), badges };
  });
  let contentWidth = textWidth(table.name, TITLE_SIZE);
  for (const row of rows) {
    const badgesWidth = row.badges.length * BADGE_WIDTH + Math.max(0, row.badges.length - 1) * BADGE_GAP;
    const rowWidth = badgesWidth + (badgesWidth > 0 ? 8 : 0) + textWidth(row.name, NAME_SIZE) + 20 + textWidth(row.type, TYPE_SIZE);
    contentWidth = Math.max(contentWidth, rowWidth);
  }
  return {
    width: Math.max(150, Math.ceil(contentWidth + PAD_X * 2)),
    height: HEADER_HEIGHT + rows.length * ROW_HEIGHT + PAD_BOTTOM,
    rows,
  };
}

function fmt(value: number): string {
  return String(Math.round(value * 10) / 10);
}

function centerOf(rect: Rect): Point {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

/** Point where the segment from the rect centre towards `target` leaves the rect. */
function edgePoint(rect: Rect, target: Point): Point {
  const center = centerOf(rect);
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  if (dx === 0 && dy === 0) return center;
  const scaleX = dx !== 0 ? rect.w / 2 / Math.abs(dx) : Number.POSITIVE_INFINITY;
  const scaleY = dy !== 0 ? rect.h / 2 / Math.abs(dy) : Number.POSITIVE_INFINITY;
  const scale = Math.min(scaleX, scaleY);
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

function renderTable(table: ResolvedTable, metrics: TableMetrics, rect: Rect, palette: Palette): string {
  const lines: string[] = [];
  lines.push("  <g>");
  const label = table.comment ? `${table.name} - ${table.comment}` : table.name;
  lines.push(`    <title>${escapeXml(label)}</title>`);
  lines.push(
    `    <rect x="${fmt(rect.x)}" y="${fmt(rect.y)}" width="${fmt(rect.w)}" height="${fmt(rect.h)}" rx="8" fill="${palette.box}" stroke="${palette.border}" stroke-width="1"/>`,
  );
  lines.push(
    `    <text x="${fmt(rect.x + PAD_X)}" y="${fmt(rect.y + 22)}" font-size="${TITLE_SIZE}" font-weight="700" fill="${palette.titleText}">${escapeXml(table.name)}</text>`,
  );
  lines.push(
    `    <line x1="${fmt(rect.x)}" y1="${fmt(rect.y + HEADER_HEIGHT - 6)}" x2="${fmt(rect.x + rect.w)}" y2="${fmt(rect.y + HEADER_HEIGHT - 6)}" stroke="${palette.border}" stroke-width="1"/>`,
  );
  metrics.rows.forEach((row, index) => {
    const rowY = rect.y + HEADER_HEIGHT + index * ROW_HEIGHT;
    const textY = rowY + 15;
    let cursor = rect.x + PAD_X;
    for (const badge of row.badges) {
      const isPk = badge === "PK";
      lines.push(
        `    <rect x="${fmt(cursor)}" y="${fmt(rowY + 4)}" width="${BADGE_WIDTH}" height="${BADGE_HEIGHT}" rx="3" fill="${isPk ? palette.pkBg : palette.fkBg}"/>`,
      );
      lines.push(
        `    <text x="${fmt(cursor + BADGE_WIDTH / 2)}" y="${fmt(rowY + 4 + 10.5)}" text-anchor="middle" font-size="${BADGE_SIZE}" font-weight="700" fill="${isPk ? palette.pk : palette.fk}">${badge}</text>`,
      );
      cursor += BADGE_WIDTH + BADGE_GAP;
    }
    if (row.badges.length > 0) cursor += 4;
    lines.push(`    <text x="${fmt(cursor)}" y="${fmt(textY)}" font-size="${NAME_SIZE}" fill="${palette.text}">${escapeXml(row.name)}</text>`);
    lines.push(
      `    <text x="${fmt(rect.x + rect.w - PAD_X)}" y="${fmt(textY)}" text-anchor="end" font-size="${TYPE_SIZE}" fill="${palette.muted}">${escapeXml(row.type)}</text>`,
    );
  });
  lines.push("  </g>");
  return lines.join("\n");
}

export function renderErSvg(schema: ResolvedSchema, options: ErSvgOptions): string {
  const palette = PALETTES[options.theme];
  const tables = schema.tables;
  const metrics = tables.map(tableMetrics);
  const cellWidth = Math.max(150, ...metrics.map((metric) => metric.width));
  const cellHeight = Math.max(60, ...metrics.map((metric) => metric.height));
  const count = Math.max(tables.length, 1);
  const cols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(count))));
  const rows = Math.max(1, Math.ceil(count / cols));
  const width = Math.ceil(MARGIN * 2 + cols * cellWidth + (cols - 1) * GAP_X);
  const height = Math.ceil(MARGIN * 2 + rows * cellHeight + (rows - 1) * GAP_Y);

  const rects: Rect[] = tables.map((_, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    return {
      x: MARGIN + col * (cellWidth + GAP_X),
      y: MARGIN + row * (cellHeight + GAP_Y),
      w: metrics[index]?.width ?? cellWidth,
      h: metrics[index]?.height ?? cellHeight,
    };
  });

  const tableIndex = new Map(tables.map((table, index) => [table.name.toLowerCase(), index]));
  const relationships: { from: number; to: number; label: string }[] = [];
  tables.forEach((table, from) => {
    for (const column of table.columns) {
      const reference = column.references;
      if (!reference) continue;
      const to = tableIndex.get(reference.table.toLowerCase());
      if (to === undefined) continue;
      relationships.push({ from, to, label: `${table.name}.${column.name} references ${reference.table}.${reference.column}` });
    }
  });

  const title = tables.length === 0 ? "ER diagram" : `ER diagram: ${tables.length} table${tables.length === 1 ? "" : "s"}`;
  const descParts = [`${tables.length} tables and ${relationships.length} relationships.`];
  if (tables.length > 0) descParts.push(`Tables: ${tables.map((table) => table.name).join(", ")}.`);
  if (relationships.length > 0) descParts.push(relationships.map((relationship) => relationship.label).join("; ") + ".");

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="er-title er-desc" font-family="${FONT_FAMILY}">`,
  );
  parts.push(`  <title id="er-title">${escapeXml(title)}</title>`);
  parts.push(`  <desc id="er-desc">${escapeXml(descParts.join(" "))}</desc>`);
  parts.push("  <defs>");
  parts.push('    <marker id="er-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">');
  parts.push(`      <path d="M 0 0 L 10 5 L 0 10 z" fill="${palette.line}"/>`);
  parts.push("    </marker>");
  parts.push("  </defs>");
  parts.push(`  <rect x="0" y="0" width="${width}" height="${height}" fill="${palette.background}"/>`);

  const drawnPairs = new Set<string>();
  for (const relationship of relationships) {
    const fromRect = rects[relationship.from] as Rect;
    if (relationship.from === relationship.to) {
      const key = `${relationship.from}:${relationship.to}`;
      if (drawnPairs.has(key)) continue;
      drawnPairs.add(key);
      const x = fromRect.x + fromRect.w;
      const y = fromRect.y + fromRect.h / 2;
      const d = `M ${fmt(x)} ${fmt(y - 8)} h 12 q 8 0 8 8 v 6 q 0 8 -8 8 h -12`;
      parts.push(
        `  <path d="${d}" fill="none" stroke="${palette.line}" stroke-width="1.5" opacity="0.75" marker-end="url(#er-arrow)"/>`,
      );
      continue;
    }
    const key = `${relationship.from}:${relationship.to}`;
    if (drawnPairs.has(key)) continue;
    drawnPairs.add(key);
    const toRect = rects[relationship.to] as Rect;
    const start = edgePoint(fromRect, centerOf(toRect));
    const end = edgePoint(toRect, centerOf(fromRect));
    parts.push(
      `  <line x1="${fmt(start.x)}" y1="${fmt(start.y)}" x2="${fmt(end.x)}" y2="${fmt(end.y)}" stroke="${palette.line}" stroke-width="1.5" opacity="0.75" marker-end="url(#er-arrow)"/>`,
    );
  }

  tables.forEach((table, index) => {
    parts.push(renderTable(table, metrics[index] as TableMetrics, rects[index] as Rect, palette));
  });

  if (tables.length === 0) {
    parts.push(
      `  <text x="${width / 2}" y="${height / 2}" text-anchor="middle" font-size="13" fill="${palette.muted}">No tables</text>`,
    );
  }

  parts.push("</svg>");
  return parts.join("\n") + "\n";
}
