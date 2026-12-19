// Lexer and parser for the dbtool schema DSL.
//
//   table users {
//     id pk;
//     email varchar(255) unique not null;
//     org_id -> orgs.id;
//     created_at timestamp default now;
//     index (email);
//     option comment = "accounts";
//   }

export interface Position {
  line: number;
  col: number;
}

export interface TypeRef {
  base: string;
  params: number[];
}

export type Value =
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "ident"; value: string }
  | { kind: "call"; name: string };

export interface ColumnAst {
  name: string;
  type: TypeRef | null;
  pk: boolean;
  unique: boolean;
  notNull: boolean;
  defaultValue: Value | null;
  references: { table: string; column: string } | null;
  pos: Position;
}

export interface IndexAst {
  name: string | null;
  columns: string[];
  unique: boolean;
  pos: Position;
}

export interface TableOption {
  name: string;
  value: Value | null;
  pos: Position;
}

export interface TableAst {
  name: string;
  columns: ColumnAst[];
  indexes: IndexAst[];
  options: TableOption[];
  pos: Position;
}

export interface SchemaAst {
  tables: TableAst[];
}

export class DslError extends Error {
  readonly line: number;
  readonly col: number;

  constructor(message: string, line: number, col: number) {
    super(message);
    this.name = "DslError";
    this.line = line;
    this.col = col;
  }
}

type TokenType = "ident" | "string" | "number" | "punct" | "eof";

interface Token {
  type: TokenType;
  value: string;
  line: number;
  col: number;
}

const IDENT_START = /[\p{L}_]/u;
const IDENT_CONTINUE = /[\p{L}\p{N}_]/u;

function codePointAt(source: string, index: number): string {
  return String.fromCodePoint(source.codePointAt(index) as number);
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const length = source.length;
  let index = 0;
  let line = 1;
  let col = 1;

  const advance = (count = 1): void => {
    for (let step = 0; step < count; step++) {
      if (source[index] === "\n") {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
      index += 1;
    }
  };

  while (index < length) {
    const ch = source[index] as string;
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      advance();
      continue;
    }
    if (ch === "#" || (ch === "/" && source[index + 1] === "/")) {
      while (index < length && source[index] !== "\n") advance();
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const startLine = line;
      const startCol = col;
      let value = "";
      let closed = false;
      advance();
      while (index < length) {
        const current = source[index] as string;
        if (current === quote) {
          advance();
          closed = true;
          break;
        }
        if (current === "\\" && index + 1 < length) {
          const escaped = source[index + 1] as string;
          if (escaped === quote || escaped === "\\") {
            value += escaped;
            advance(2);
            continue;
          }
        }
        value += current;
        advance();
      }
      if (!closed) throw new DslError("unterminated string literal", startLine, startCol);
      tokens.push({ type: "string", value, line: startLine, col: startCol });
      continue;
    }
    if (ch === "-" && source[index + 1] === ">") {
      tokens.push({ type: "punct", value: "->", line, col });
      advance(2);
      continue;
    }
    if ("{}();,.=-".includes(ch)) {
      tokens.push({ type: "punct", value: ch, line, col });
      advance();
      continue;
    }
    if (ch >= "0" && ch <= "9") {
      const startLine = line;
      const startCol = col;
      let value = "";
      while (index < length && (source[index] as string) >= "0" && (source[index] as string) <= "9") {
        value += source[index];
        advance();
      }
      if (
        source[index] === "." &&
        (source[index + 1] as string | undefined) >= "0" &&
        (source[index + 1] as string | undefined) <= "9"
      ) {
        value += ".";
        advance();
        while (index < length && (source[index] as string) >= "0" && (source[index] as string) <= "9") {
          value += source[index];
          advance();
        }
      }
      tokens.push({ type: "number", value, line: startLine, col: startCol });
      continue;
    }
    if (IDENT_START.test(codePointAt(source, index))) {
      const startLine = line;
      const startCol = col;
      let value = "";
      while (index < length) {
        const point = codePointAt(source, index);
        if (!IDENT_CONTINUE.test(point)) break;
        value += point;
        advance(point.length);
      }
      tokens.push({ type: "ident", value, line: startLine, col: startCol });
      continue;
    }
    throw new DslError(`unexpected character '${ch}'`, line, col);
  }

  tokens.push({ type: "eof", value: "", line, col });
  return tokens;
}

const MODIFIER_WORDS = new Set(["pk", "unique", "not", "default"]);

function describeToken(token: Token): string {
  switch (token.type) {
    case "eof":
      return "end of file";
    case "string":
      return `string "${token.value}"`;
    case "number":
      return `number ${token.value}`;
    default:
      return `'${token.value}'`;
  }
}

class Parser {
  private readonly tokens: Token[];
  private index = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  parseSchema(): SchemaAst {
    const tables: TableAst[] = [];
    while (this.peek().type !== "eof") {
      if (this.atKeyword("table")) {
        tables.push(this.parseTable());
      } else {
        this.fail(`expected 'table' but found ${describeToken(this.peek())}`);
      }
    }
    return { tables };
  }

  private parseTable(): TableAst {
    const keyword = this.next(); // 'table'
    const name = this.expectIdent("a table name");
    this.expectPunct("{");
    const columns: ColumnAst[] = [];
    const indexes: IndexAst[] = [];
    const options: TableOption[] = [];
    while (!this.atPunct("}")) {
      if (this.peek().type === "eof") {
        this.fail(`unterminated table '${name.value}': missing '}'`);
      }
      if (this.atPunct(";")) {
        this.next();
        continue;
      }
      this.parseTableItem(columns, indexes, options);
      if (this.atPunct(";")) this.next();
    }
    this.expectPunct("}");
    if (this.atPunct(";")) this.next();
    return {
      name: name.value,
      columns,
      indexes,
      options,
      pos: { line: keyword.line, col: keyword.col },
    };
  }

  private parseTableItem(columns: ColumnAst[], indexes: IndexAst[], options: TableOption[]): void {
    const token = this.peek();
    if (token.type !== "ident") {
      this.fail(`expected a column, index or option but found ${describeToken(token)}`);
    }
    const word = token.value.toLowerCase();
    if (word === "index") {
      indexes.push(this.parseIndex(false));
      return;
    }
    if (word === "unique" && this.atKeyword("index", 1)) {
      this.next();
      indexes.push(this.parseIndex(true));
      return;
    }
    if (word === "option") {
      options.push(this.parseOption());
      return;
    }
    columns.push(this.parseColumn());
  }

  private parseColumn(): ColumnAst {
    const nameToken = this.expectIdent("a column name");
    const column: ColumnAst = {
      name: nameToken.value,
      type: null,
      pk: false,
      unique: false,
      notNull: false,
      defaultValue: null,
      references: null,
      pos: { line: nameToken.line, col: nameToken.col },
    };

    const next = this.peek();
    if (next.type === "ident" && !MODIFIER_WORDS.has(next.value.toLowerCase())) {
      column.type = this.parseType();
    }

    for (;;) {
      if (this.atPunct("->")) {
        this.next();
        if (column.references) {
          this.fail(`column '${column.name}' has more than one reference`);
        }
        const table = this.expectIdent("a referenced table");
        this.expectPunct(".");
        const columnName = this.expectIdent("a referenced column");
        column.references = { table: table.value, column: columnName.value };
        continue;
      }
      const token = this.peek();
      if (token.type !== "ident") break;
      const word = token.value.toLowerCase();
      if (word === "pk") {
        this.next();
        column.pk = true;
      } else if (word === "unique") {
        this.next();
        column.unique = true;
      } else if (word === "not") {
        this.next();
        if (!this.atKeyword("null")) this.fail("expected 'null' after 'not'");
        this.next();
        column.notNull = true;
      } else if (word === "default") {
        this.next();
        if (column.defaultValue) this.fail(`column '${column.name}' has more than one default`);
        column.defaultValue = this.parseValue();
      } else {
        break;
      }
    }
    return column;
  }

  private parseType(): TypeRef {
    const base = this.expectIdent("a column type");
    const params: number[] = [];
    if (this.atPunct("(")) {
      this.next();
      params.push(this.parseTypeParam());
      while (this.atPunct(",")) {
        this.next();
        params.push(this.parseTypeParam());
      }
      this.expectPunct(")");
    }
    return { base: base.value.toLowerCase(), params };
  }

  private parseTypeParam(): number {
    const token = this.peek();
    if (token.type !== "number") this.fail(`expected a type parameter but found ${describeToken(token)}`);
    const value = Number(token.value);
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new DslError(`type parameter must be a non-negative integer, got ${token.value}`, token.line, token.col);
    }
    this.next();
    return value;
  }

  private parseIndex(unique: boolean): IndexAst {
    const keyword = this.next(); // 'index'
    let name: string | null = null;
    if (!this.atPunct("(")) {
      name = this.expectIdent("an index name").value;
    }
    this.expectPunct("(");
    const columns = [this.expectIdent("an indexed column").value];
    while (this.atPunct(",")) {
      this.next();
      columns.push(this.expectIdent("an indexed column").value);
    }
    this.expectPunct(")");
    return { name, columns, unique, pos: { line: keyword.line, col: keyword.col } };
  }

  private parseOption(): TableOption {
    const keyword = this.next(); // 'option'
    const name = this.expectIdent("an option name");
    let value: Value | null = null;
    if (this.atPunct("=")) {
      this.next();
      value = this.parseValue();
    }
    return { name: name.value.toLowerCase(), value, pos: { line: keyword.line, col: keyword.col } };
  }

  private parseValue(): Value {
    const token = this.peek();
    if (token.type === "string") {
      this.next();
      return { kind: "string", value: token.value };
    }
    if (token.type === "number") {
      this.next();
      return { kind: "number", value: Number(token.value) };
    }
    if (token.type === "punct" && token.value === "-") {
      this.next();
      const number = this.peek();
      if (number.type !== "number") this.fail(`expected a number after '-' but found ${describeToken(number)}`);
      this.next();
      return { kind: "number", value: -Number(number.value) };
    }
    if (token.type === "ident") {
      this.next();
      if (this.atPunct("(")) {
        this.next();
        this.expectPunct(")");
        return { kind: "call", name: token.value };
      }
      return { kind: "ident", value: token.value };
    }
    this.fail(`expected a value but found ${describeToken(token)}`);
  }

  private peek(offset = 0): Token {
    const position = Math.min(this.index + offset, this.tokens.length - 1);
    return this.tokens[position] as Token;
  }

  private next(): Token {
    const token = this.peek();
    if (token.type !== "eof") this.index += 1;
    return token;
  }

  private atPunct(value: string): boolean {
    const token = this.peek();
    return token.type === "punct" && token.value === value;
  }

  private atKeyword(word: string, offset = 0): boolean {
    const token = this.peek(offset);
    return token.type === "ident" && token.value.toLowerCase() === word;
  }

  private expectPunct(value: string): Token {
    if (!this.atPunct(value)) {
      this.fail(`expected '${value}' but found ${describeToken(this.peek())}`);
    }
    return this.next();
  }

  private expectIdent(what: string): Token {
    const token = this.peek();
    if (token.type !== "ident") {
      this.fail(`expected ${what} but found ${describeToken(token)}`);
    }
    return this.next();
  }

  private fail(message: string): never {
    const token = this.peek();
    throw new DslError(message, token.line, token.col);
  }
}

export function parseSchema(source: string): SchemaAst {
  return new Parser(tokenize(source)).parseSchema();
}
