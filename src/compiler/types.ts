export type TokenType =
  | "KEYWORD"
  | "EXPR_KEYWORD"
  | "IDENT"
  | "NUMBER"
  | "HEX_COLOR"
  | "NAMED_COLOR"
  | "FIT"
  | "STRING"
  | "BOOLEAN"
  | "EASING"
  | "DURATION_INDEFINITELY"
  | "LBRACE"
  | "RBRACE"
  | "LBRACKET"
  | "RBRACKET"
  | "LPAREN"
  | "RPAREN"
  | "COMMA"
  | "COLON"
  | "PLUS"
  | "MINUS"
  | "STAR"
  | "SLASH"
  | "EQUALS"
  | "PERCENT"
  | "LT"
  | "GT"
  | "LT_EQ"
  | "GT_EQ"
  | "EQ_EQ"
  | "BANG_EQ"
  | "EOF";

export interface Token {
  readonly type: TokenType;
  readonly value: string | number | boolean | null;
  readonly line: number;
  readonly col: number;
  readonly endCol: number;
}

export interface NumberValue {
  readonly kind: "number";
  readonly value: number;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface ColorValue {
  readonly kind: "color";
  readonly value: string;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface StringValue {
  readonly kind: "string";
  readonly value: string;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface PointValue {
  readonly kind: "point";
  readonly x: number;
  readonly y: number;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface ListValue {
  readonly kind: "list";
  readonly value: ReadonlyArray<AstValue>;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export type FitMode = "contain" | "cover" | "fill" | "none";

export interface FitValue {
  readonly kind: "fit";
  readonly value: FitMode;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface BooleanValue {
  readonly kind: "boolean";
  readonly value: boolean;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface EasingValue {
  readonly kind: "easing";
  readonly value: string;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface AnimPropertyValue {
  readonly kind: "animProperty";
  readonly value: string;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

/**
 * `motion: essential` names a word, read by key name like `property`; the
 * type checker says whether it is one of the motion words.
 */
export interface MotionValue {
  readonly kind: "motion";
  readonly value: string;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface IndefinitelyValue {
  readonly kind: "indefinitely";
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface EdgeWord {
  readonly name: string;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface EdgesValue {
  readonly kind: "edges";
  readonly value: ReadonlyArray<EdgeWord>;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export type AstValue =
  | NumberValue
  | ColorValue
  | StringValue
  | PointValue
  | ListValue
  | FitValue
  | BooleanValue
  | EasingValue
  | AnimPropertyValue
  | MotionValue
  | IndefinitelyValue
  | EdgesValue;

export type ObjectType =
  | "circle"
  | "rectangle"
  | "polygon"
  | "line"
  | "text"
  | "group"
  | "animate"
  | "physics"
  | "world"
  | "sequence"
  | "parallel"; // ADDED: parallel block support

export interface ObjectNode {
  readonly type: ObjectType;
  readonly name: string;
  readonly props: Record<string, AstValue>;
  readonly children: ObjectNode[];
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
  readonly isUse?: boolean;
}

export interface SceneNode {
  readonly type: "scene";
  readonly props: Record<string, AstValue>;
  readonly children: ObjectNode[];
  /** The scene's `world` block. Kept out of `children` so nothing that walks scene objects sees it. */
  readonly world?: ObjectNode;
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

export type AstNode = SceneNode | ObjectNode;

export interface CompilerError {
  readonly phase: string;
  readonly message: string;
  readonly line?: number;
  readonly col?: number;
  readonly endLine?: number;
  readonly endCol?: number;
}

export interface TemplateDef {
  readonly name: string;
  readonly params: string[];
  readonly startPos: number;
  readonly endPos: number;
}

export interface ParseResult {
  readonly ast: SceneNode | null;
  readonly errors: CompilerError[];
  readonly env: Record<string, AstValue>;
  readonly templates: Record<string, TemplateDef>;
}

export interface LintResult {
  readonly errors: CompilerError[];
  readonly symbols: string[];
}

export type LogKind = "info" | "ok" | "error" | "sys";

export interface LogEntry {
  readonly kind: LogKind;
  readonly text: string;
}

export interface CompileResult {
  readonly logs: LogEntry[];
  readonly errors: CompilerError[];
  readonly success: boolean;
}
