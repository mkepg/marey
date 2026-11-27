import type { AstValue, Token } from "../types";
import { NAMED_COLORS } from "../lexer";
import { describeToken, type ParserState, type TopLevelLet } from "./state";
import { parseValue } from "./parseValue";
import { reservedExpressionWordHint } from "./parseProperty";

const HEX_COLOUR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Why a `let` whose initializer is not one string or colour literal cannot be set from outside. */
function whyNotSettable(first: Token): string {
  switch (first.type) {
    case "NUMBER":
    case "BOOLEAN":
    case "MINUS":
    case "LPAREN":
    case "LBRACKET":
      return "a number, boolean, point or list can change how many objects the scene has or what they are named, so only a single string or colour literal can be set";
    default:
      return "its value is derived from other values; set the 'let' it comes from instead";
  }
}

function pushValueError(state: ParserState, code: string, message: string, at?: { line: number; col: number; endCol: number }): void {
  state.errors.push({
    phase: "VALUE",
    message: `[${code}] ${message}`,
    ...(at ? { line: at.line, col: at.col, endLine: at.line, endCol: at.endCol } : {}),
  });
}

/**
 * The names a `let` may be set by, for `VALUE_UNKNOWN`. Called once every
 * top-level `let` has been read, so a name set from outside that matches
 * none of them (or one that is not settable) is reported together.
 */
export function checkOutsideValues(state: ParserState): void {
  const settable = [...state.topLevelLets].filter(([, l]) => l.settable !== null).map(([n]) => n);
  for (const name of Object.keys(state.values)) {
    const known = state.topLevelLets.get(name);
    if (known === undefined) {
      pushValueError(
        state,
        "VALUE_UNKNOWN",
        `No top-level 'let' is named '${name}'. Settable names: ${settable.length > 0 ? settable.join(", ") : "(none)"}.`,
      );
    } else if (known.settable === null) {
      pushValueError(state, "VALUE_NOT_SETTABLE", `'${name}' cannot be set from outside: ${known.why}.`, known);
    }
  }
}

export function parseBinding(state: ParserState, topLevel = false): void {
  const letTok = state.consume("KEYWORD");

  if (state.peek().type !== "IDENT") {
    const bad = state.peek();
    state.throwError(`In ${state.currentContext}: Expected a variable name after 'let', but found ${describeToken(bad)}.${reservedExpressionWordHint(bad)}`, bad);
  }

  const nameTok = state.consume("IDENT");
  const varName = nameTok.value as string;

  // Enforce consistent identifier rules: no leading underscores.
  if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(varName)) {
    state.throwError(`In ${state.currentContext}: Invalid variable name '${varName}'. Variables must start with a letter and contain only alphanumeric chars or underscores.`, nameTok);
  }

  // Use hasOwnProperty to only check the current scope, allowing shadowing of outer scopes.
  if (Object.prototype.hasOwnProperty.call(state.env, varName)) {
    state.throwError(`In ${state.currentContext}: Variable '${varName}' is already defined in this immediate scope.`, nameTok);
  }

  state.consume("EQUALS");

  const prevContext = state.currentContext;
  state.currentContext = `variable declaration '${varName}'`;

  let val: AstValue;
  if (topLevel) {
    const first = state.peek();
    const isLiteral = first.type === "STRING" || first.type === "HEX_COLOR" || first.type === "NAMED_COLOR";
    const after = state.peek(1).type;
    const single = isLiteral && (after === "KEYWORD" || after === "EOF");
    const kind: TopLevelLet["settable"] = !single ? null : first.type === "STRING" ? "string" : "colour";
    state.topLevelLets.set(varName, {
      settable: kind,
      why: kind === null ? whyNotSettable(first) : "",
      line: letTok.line,
      col: letTok.col,
      endCol: letTok.endCol,
    });

    const given = kind === null || !Object.prototype.hasOwnProperty.call(state.values, varName) ? undefined : state.values[varName];
    if (given !== undefined) {
      const tok = state.consume();
      const at = { line: tok.line, col: tok.col, endLine: tok.line, endCol: tok.endCol };
      if (kind === "string") {
        val = { kind: "string", value: given, ...at };
      } else if (HEX_COLOUR.test(given)) {
        val = { kind: "color", value: given, ...at };
      } else if (Object.prototype.hasOwnProperty.call(NAMED_COLORS, given)) {
        val = { kind: "color", value: NAMED_COLORS[given], ...at };
      } else {
        pushValueError(
          state,
          "VALUE_KIND",
          `'${varName}' is a colour, so it takes a hex colour (#rgb or #rrggbb) or a named colour, but was given "${given}".`,
          letTok,
        );
        val = tok.type === "STRING"
          ? { kind: "string", value: tok.value as string, ...at }
          : { kind: "color", value: tok.type === "NAMED_COLOR" ? NAMED_COLORS[tok.value as string] : (tok.value as string), ...at };
      }
    } else {
      val = parseValue(state);
    }
  } else {
    val = parseValue(state);
  }

  state.currentContext = prevContext;
  state.env[varName] = val;
}
