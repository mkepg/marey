import type { Token, AstValue, CompilerError, TemplateDef } from "../types";

export function describeToken(t: Token): string {
  switch (t.type) {
    case "KEYWORD":     return `keyword '${t.value as string}'`;
    case "EXPR_KEYWORD": return `reserved word '${t.value as string}'`;
    case "IDENT":       return `identifier '${t.value as string}'`;
    case "NUMBER":      return `number ${t.value as number}`;
    case "HEX_COLOR":   return `color '${t.value as string}'`;
    case "NAMED_COLOR": return `color keyword '${t.value as string}'`;
    case "FIT":        return `fit value '${t.value as string}'`;
    case "STRING":      return `string "${t.value as string}"`;
    case "LBRACE":      return "'{'";
    case "RBRACE":      return "'}'";
    case "LBRACKET":    return "'['";
    case "RBRACKET":    return "']'";
    case "LPAREN":      return "'('";
    case "RPAREN":      return "')'";
    case "COMMA":       return "','";
    case "COLON":       return "':'";
    case "PLUS":        return "'+'";
    case "MINUS":       return "'-'";
    case "STAR":        return "'*'";
    case "SLASH":       return "'/'";
    case "EQUALS":      return "'='";
    case "PERCENT":     return "'%'";
    case "LT":          return "'<'";
    case "GT":          return "'>'";
    case "LT_EQ":       return "'<='";
    case "GT_EQ":       return "'>='";
    case "EQ_EQ":       return "'=='";
    case "BANG_EQ":     return "'!='";
    case "EOF":         return "end of file";
    default:            return `token '${String(t.value)}'`;
  }
}

export function expectedTypeDescription(expected: Token["type"], got: Token): string {
  switch (expected) {
    case "LBRACE":  return "'{' to open a block";
    case "RBRACE":  return "'}' to close the block";
    // Unreachable today: the only two `consume` calls with these token types
    // (parseExpr.ts:229 and :243) are each guarded by a `peek()` check, so the
    // mismatch that would print these cannot happen. Kept correct rather than
    // deleted, so a future unguarded `consume("RBRACKET")` inherits wording
    // that matches the one list kind instead of the old point-only one.
    case "LBRACKET":return "'[' to open a list";
    case "RBRACKET":return "']' to close the list";
    case "LPAREN":  return "'(' to open a point or expression";
    case "RPAREN":  return "')' to close the point or expression";
    case "COMMA":   return "','";
    case "COLON":   return "':' after the property name";
    case "EQUALS":  return "'=' for variable assignment";
    case "NUMBER":  return `a number${got.type === "IDENT" ? ` (did you mean to write a numeric value here?)` : ""}`;
    case "IDENT":   return "an object or property name (an identifier)";
    case "KEYWORD": return "an object type keyword (circle, rectangle, polygon, text, or group)";
    default:        return expected;
  }
}

/** What `parseBinding` learned about one top-level `let`, for the outside-values check. */
export interface TopLevelLet {
  /** "string" or "colour" when the initializer is one settable literal; otherwise null. */
  readonly settable: "string" | "colour" | null;
  /** Why the `let` cannot be set; empty when it can. */
  readonly why: string;
  readonly line: number;
  readonly col: number;
  readonly endCol: number;
}

export class ParseException extends Error {
  readonly error: CompilerError;
  constructor(error: CompilerError) {
    super(error.message);
    this.error = error;
  }
}

export class ParserState {
  pos = 0;
  currentContext = "the scene";
  tokens: Token[];
  env: Record<string, AstValue> = {};
  errors: CompilerError[] = [];
  globalNodeCount = 0;
  templates: Record<string, TemplateDef> = {};

  /** Values set from outside the source (`CompileOptions.values`), by top-level `let` name. */
  values: Readonly<Record<string, string>> = {};
  /** Every top-level `let`, so unknown and unsettable names can be reported once they are all seen. */
  topLevelLets: Map<string, TopLevelLet> = new Map();

  // FIX 2: Track active templates to prevent cyclical instantiation
  activeTemplates: Set<string> = new Set();

  constructor(tokens: Token[], values: Readonly<Record<string, string>> = {}) {
    this.tokens = tokens;
    this.values = values;
  }

  peek(offset = 0): Token {
    return this.tokens[this.pos + offset] || this.tokens[this.tokens.length - 1];
  }

  isAtEnd(): boolean {
    return this.peek().type === "EOF";
  }

  consume(expectedType?: Token["type"]): Token {
    const t = this.tokens[this.pos];
    if (expectedType && t.type !== expectedType) {
      const expectedDesc = expectedTypeDescription(expectedType, t);
      this.throwError(`In ${this.currentContext}: Expected ${expectedDesc}, but found ${describeToken(t)}.`, t);
    }
    if (!this.isAtEnd()) this.pos++;
    return t;
  }

  throwError(message: string, token: Token = this.peek()): never {
    const errorObj: CompilerError = {
      phase: "PARSE",
      message,
      line: token.line,
      col: token.col,
      endLine: token.line,
      endCol: token.endCol,
    };
    if (this.errors.length >= 50) {
      const maxErrorMessage = "Maximum error limit reached. Further parsing aborted.";
      throw new Error(maxErrorMessage);
    }
    throw new ParseException(errorObj);
  }

  // Same error-object shape as `throwError`, but records it and returns
  // instead of unwinding the stack. For a construct that has already
  // computed its own exact recovery boundary (e.g. `parseGenerate` scanning
  // to its block's matching '}'), throwing would hand control to a generic
  // `catch { ...; synchronize(); }` at some outer call site — and
  // `synchronize()` unconditionally advances `pos` by at least one token
  // before it starts scanning, which corrupts a boundary that was already
  // correct. Pushing here and letting the caller reposition `pos` itself
  // keeps that boundary intact.
  pushError(message: string, token: Token = this.peek()): void {
    const errorObj: CompilerError = {
      phase: "PARSE",
      message,
      line: token.line,
      col: token.col,
      endLine: token.line,
      endCol: token.endCol,
    };
    if (this.errors.length >= 50) {
      throw new Error("Maximum error limit reached. Further parsing aborted.");
    }
    this.errors.push(errorObj);
  }

  synchronize(): void {
    let t = this.peek();
    if (t.type === "RBRACE" || t.type === "EOF") return;
    this.pos++;
    while (!this.isAtEnd()) {
      t = this.peek();
      if (
        t.type === "RBRACE" ||
        t.type === "LBRACE" ||
        t.type === "KEYWORD"
      ) {
        return;
      }
      if (t.type === "IDENT") {
        const next = this.tokens[this.pos + 1];
        if (next && next.type === "COLON") {
          return;
        }
      }
      this.pos++;
    }
  }
}
