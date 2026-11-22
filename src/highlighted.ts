export type Name = (string | number)[];

type Occurrence = {
  name: Name | null;
  occurrence: string | null;
  docs: string | null;
};

export type TokenKind =
  | "docComment"
  | "lineComment"
  | "blockComment"
  | "commentDelim"
  | "unknown"
  | { keyword: Occurrence }
  | { delim: Occurrence }
  | { operator: Occurrence }
  | { bracket: Occurrence }
  | { separator: Occurrence }
  | {
      const: {
        name: Name;
        signature: string;
        docs: string | null;
        isDef: boolean;
        signatureFormat: string | null;
      };
    }
  | {
      anonCtor: {
        name: Name;
        signature: string;
        docs: string | null;
        signatureFormat: string | null;
      };
    }
  | { var: { name: string; type: string; typeFormat: string | null } }
  | { wildcard: { type: string; typeFormat: string | null } }
  | { str: { string: string | null; interpolation: boolean } }
  | { option: { name: Name; declName: Name; docs: string | null } }
  | { sort: { "doc?": string | null } }
  | { levelVar: { name: Name } }
  | { levelOp: { which: string } }
  | { levelConst: { i: number } }
  | { moduleName: { name: Name } }
  | { withType: { type: string } }
  | { num: { type: string | null; typeFormat: string | null } }
  | { char: { char: string } };

export type Token = { content: string; kind: TokenKind };

export type Severity = "info" | "warning" | "error";

export type MessageContents =
  | { text: string }
  | { append: MessageContents[] }
  | { term: Highlighted }
  | { goal: Goal }
  | {
      trace: {
        cls: Name;
        msg: MessageContents;
        children: MessageContents[];
        collapsed: boolean;
      };
    };

export type Hypothesis = {
  names: Token[];
  typeAndVal: Highlighted;
  ppType?: unknown;
};

export type Goal = {
  name: unknown;
  goalPrefix: string;
  hypotheses: Hypothesis[];
  conclusion: Highlighted;
  ppConclusion?: unknown;
};

export type Highlighted =
  | { token: { tok: Token } }
  | { text: { str: string } }
  | { seq: { highlights: Highlighted[] } }
  | { span: { info: [Severity, MessageContents][]; content: Highlighted } }
  | {
      tactics: {
        info: Goal[];
        startPos: number;
        endPos: number;
        content: Highlighted;
      };
    }
  | {
      termRange: { startPos: number; endPos: number; content: Highlighted };
    }
  | { point: { kind: Severity; info: MessageContents } }
  | { unparsed: { str: string } };

export type LeanModule = {
  module: string;
  anchors: Record<string, Highlighted>;
  proofStates: Record<string, Highlighted>;
};
