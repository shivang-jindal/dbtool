// Words that are reserved by at least one of PostgreSQL, MySQL or SQLite.
//
// The list is deliberately conservative: it only contains words that break
// unquoted use as an identifier in at least one of the three targets. dbtool
// quotes every identifier in generated SQL anyway, so this set powers the
// `check` linter, not correctness of the output.

const WORDS = [
  "abort", "action", "add", "after", "all", "alter", "and", "any", "as", "asc",
  "attach", "autoincrement", "before", "begin", "between", "binary", "both", "by",
  "cascade", "case", "cast", "change", "character", "check", "collate", "column",
  "commit", "conflict", "constraint", "convert", "create", "cross", "current_date",
  "current_time", "current_timestamp", "current_user", "cursor", "database", "default",
  "deferrable", "deferred", "delete", "desc", "detach", "distinct", "do", "drop",
  "each", "else", "elseif", "end", "escape", "except", "exclusive", "exists", "explain",
  "fail", "false", "fetch", "filter", "first", "following", "for", "foreign", "from",
  "full", "generated", "glob", "grant", "group", "groups", "having", "if", "ignore",
  "immediate", "in", "index", "initially", "inner", "insert", "instead", "intersect",
  "into", "is", "isnull", "iterate", "join", "key", "last", "leading", "leave",
  "left", "like", "limit", "lines", "load", "lock", "loop", "match", "modify",
  "natural", "no", "not", "nothing", "notnull", "null", "nulls", "of", "offset",
  "on", "only", "or", "order", "others", "out", "outer", "outfile", "over",
  "partition", "plan", "pragma", "preceding", "primary", "purge", "query", "raise",
  "range", "read", "reads", "recursive", "references", "regexp", "reindex", "release",
  "rename", "repeat", "replace", "require", "resignal", "restrict", "returning", "right",
  "rlike", "rollback", "row", "rows", "savepoint", "schema", "select", "set", "share",
  "signal", "some", "spatial", "sql", "sqlexception", "sqlstate", "sqlwarning", "starting",
  "stored", "straight_join", "table", "temp", "temporary", "terminated", "then", "ties",
  "to", "transaction", "trigger", "true", "undo", "union", "unique", "unlock", "unsigned",
  "update", "usage", "use", "user", "using", "vacuum", "values", "view", "virtual",
  "when", "where", "while", "window", "with", "without", "write", "xor", "zerofill",
] as const;

const RESERVED = new Set<string>(WORDS);

export function isReservedWord(name: string): boolean {
  return RESERVED.has(name.toLowerCase());
}
