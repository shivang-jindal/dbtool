import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSchema } from "../src/dsl.ts";
import { resolveSchema } from "../src/schema.ts";
import { renderErSvg } from "../src/svg.ts";
import type { Theme } from "../src/svg.ts";

function svg(source: string, theme: Theme = "light"): string {
  return renderErSvg(resolveSchema(parseSchema(source)), { theme });
}

const SHOP = `
  table orgs { id pk; name varchar(120); }
  table users { id pk; org_id -> orgs.id; email varchar(255) unique; }
`;

test("renders a box with column rows for every table", () => {
  const output = svg(SHOP);
  assert.match(output, /<text[^>]*>orgs<\/text>/);
  assert.match(output, /<text[^>]*>users<\/text>/);
  assert.match(output, /<text[^>]*>org_id<\/text>/);
  assert.match(output, /INTEGER/);
  assert.match(output, /VARCHAR\(255\)/);
});

test("marks primary and foreign keys", () => {
  const output = svg(SHOP);
  assert.match(output, />PK</);
  assert.match(output, />FK</);
});

test("draws a relationship line from the referencing table to its target", () => {
  const output = svg(SHOP);
  const lines = output.match(/<line[^>]*marker-end="url\(#er-arrow\)"/g) ?? [];
  assert.equal(lines.length, 1);
  assert.match(output, /users\.org_id references orgs\.id/);
});

test("draws a self reference as a loop", () => {
  const output = svg(`table employees { id pk; manager_id -> employees.id; }`);
  assert.equal((output.match(/<line[^>]*marker-end="url\(#er-arrow\)"/g) ?? []).length, 0);
  assert.match(output, /<path d="[^"]*" fill="none"[^>]*marker-end="url\(#er-arrow\)"/);
});

test("escapes XML special characters in comments", () => {
  const output = svg(`table users { option comment = "Users & <people> \\"quoted\\""; id pk; }`);
  assert.ok(output.includes("Users &amp; &lt;people&gt; &quot;quoted&quot;"));
  assert.ok(!output.includes("<people>"));
});

test("dark theme changes the palette", () => {
  assert.match(svg(SHOP, "dark"), /fill="#0f172a"/);
  assert.match(svg(SHOP, "light"), /fill="#ffffff"/);
});

test("is accessible: img role, labelled title and description", () => {
  const output = svg(SHOP);
  assert.match(output, /role="img"/);
  assert.match(output, /aria-labelledby="er-title er-desc"/);
  assert.match(output, /<title id="er-title">/);
  assert.match(output, /<desc id="er-desc">/);
});

test("is a standalone svg document", () => {
  const output = svg(SHOP);
  assert.ok(output.trimStart().startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(output.trimEnd().endsWith("</svg>"));
});

test("renders an empty schema without crashing", () => {
  assert.match(svg(""), /No tables/);
});
