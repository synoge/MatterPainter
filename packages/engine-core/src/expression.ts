// ══════════════════════════════════════════════════════════════
// PrintForge DAG Engine — Expression Language
// ══════════════════════════════════════════════════════════════
//
// A small, sandboxed, pure-functional expression language.
// No loops, no side effects, no I/O.
//
// Supported:
//   - Arithmetic: + - * / % **
//   - Comparison: == != < > <= >=
//   - Logical: && || !
//   - Functions: min, max, clamp, abs, floor, ceil, round, sqrt,
//                sin, cos, tan, atan2, PI, lerp, step, smoothstep, if
//   - References: param.<id>, derived.<id>, printer.<field>, node.<id>.output
//   - Literals: numbers, strings (single or double quoted), booleans
// ══════════════════════════════════════════════════════════════

// ── Token Types ──

enum TokenType {
  Number, String, Boolean, Identifier, Dot,
  Plus, Minus, Star, Slash, Percent, Power,
  EqEq, NotEq, Lt, Gt, LtEq, GtEq,
  And, Or, Not,
  LParen, RParen, Comma,
  EOF,
}

interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

// ── Lexer ──

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < source.length) {
    const c = source[i];

    // Whitespace
    if (/\s/.test(c)) { i++; continue; }

    // Numbers
    if (/[0-9]/.test(c) || (c === '.' && i + 1 < source.length && /[0-9]/.test(source[i + 1]))) {
      let num = '';
      const start = i;
      while (i < source.length && /[0-9.]/.test(source[i])) { num += source[i++]; }
      tokens.push({ type: TokenType.Number, value: num, pos: start });
      continue;
    }

    // Strings
    if (c === '"' || c === "'") {
      const quote = c;
      const start = i;
      i++;
      let str = '';
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\') { i++; str += source[i] || ''; } else { str += source[i]; }
        i++;
      }
      i++; // closing quote
      tokens.push({ type: TokenType.String, value: str, pos: start });
      continue;
    }

    // Identifiers and keywords
    if (/[a-zA-Z_]/.test(c)) {
      let ident = '';
      const start = i;
      while (i < source.length && /[a-zA-Z0-9_]/.test(source[i])) { ident += source[i++]; }
      if (ident === 'true' || ident === 'false') {
        tokens.push({ type: TokenType.Boolean, value: ident, pos: start });
      } else {
        tokens.push({ type: TokenType.Identifier, value: ident, pos: start });
      }
      continue;
    }

    // Two-character operators
    const two = source.slice(i, i + 2);
    const twoCharOps: Record<string, TokenType> = {
      '==': TokenType.EqEq, '!=': TokenType.NotEq,
      '<=': TokenType.LtEq, '>=': TokenType.GtEq,
      '&&': TokenType.And, '||': TokenType.Or,
      '**': TokenType.Power,
    };
    if (twoCharOps[two]) {
      tokens.push({ type: twoCharOps[two], value: two, pos: i });
      i += 2;
      continue;
    }

    // Single-character operators
    const singleOps: Record<string, TokenType> = {
      '+': TokenType.Plus, '-': TokenType.Minus,
      '*': TokenType.Star, '/': TokenType.Slash,
      '%': TokenType.Percent, '!': TokenType.Not,
      '<': TokenType.Lt, '>': TokenType.Gt,
      '(': TokenType.LParen, ')': TokenType.RParen,
      ',': TokenType.Comma, '.': TokenType.Dot,
    };
    if (singleOps[c]) {
      tokens.push({ type: singleOps[c], value: c, pos: i });
      i++;
      continue;
    }

    throw new Error(`Expression error: unexpected character '${c}' at position ${i}`);
  }

  tokens.push({ type: TokenType.EOF, value: '', pos: i });
  return tokens;
}

// ── AST Nodes ──

type ASTNode =
  | { kind: 'literal'; value: number | string | boolean }
  | { kind: 'ref'; path: string[] }          // param.x, derived.y, printer.bed_size.x
  | { kind: 'unary'; op: string; operand: ASTNode }
  | { kind: 'binary'; op: string; left: ASTNode; right: ASTNode }
  | { kind: 'call'; name: string; args: ASTNode[] };

// ── Parser (recursive descent) ──

class Parser {
  private tokens: Token[];
  private pos: number = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token { return this.tokens[this.pos]; }
  private advance(): Token { return this.tokens[this.pos++]; }

  private expect(type: TokenType): Token {
    const t = this.advance();
    if (t.type !== type) {
      throw new Error(`Expression error: expected ${TokenType[type]}, got '${t.value}' at pos ${t.pos}`);
    }
    return t;
  }

  parse(): ASTNode {
    const result = this.parseOr();
    if (this.peek().type !== TokenType.EOF) {
      throw new Error(`Expression error: unexpected token '${this.peek().value}' at pos ${this.peek().pos}`);
    }
    return result;
  }

  private parseOr(): ASTNode {
    let left = this.parseAnd();
    while (this.peek().type === TokenType.Or) {
      this.advance();
      const right = this.parseAnd();
      left = { kind: 'binary', op: '||', left, right };
    }
    return left;
  }

  private parseAnd(): ASTNode {
    let left = this.parseEquality();
    while (this.peek().type === TokenType.And) {
      this.advance();
      const right = this.parseEquality();
      left = { kind: 'binary', op: '&&', left, right };
    }
    return left;
  }

  private parseEquality(): ASTNode {
    let left = this.parseComparison();
    while (this.peek().type === TokenType.EqEq || this.peek().type === TokenType.NotEq) {
      const op = this.advance().value;
      const right = this.parseComparison();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseComparison(): ASTNode {
    let left = this.parseAddition();
    while ([TokenType.Lt, TokenType.Gt, TokenType.LtEq, TokenType.GtEq].includes(this.peek().type)) {
      const op = this.advance().value;
      const right = this.parseAddition();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseAddition(): ASTNode {
    let left = this.parseMultiplication();
    while (this.peek().type === TokenType.Plus || this.peek().type === TokenType.Minus) {
      const op = this.advance().value;
      const right = this.parseMultiplication();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseMultiplication(): ASTNode {
    let left = this.parsePower();
    while ([TokenType.Star, TokenType.Slash, TokenType.Percent].includes(this.peek().type)) {
      const op = this.advance().value;
      const right = this.parsePower();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parsePower(): ASTNode {
    let left = this.parseUnary();
    if (this.peek().type === TokenType.Power) {
      this.advance();
      const right = this.parsePower(); // right-associative
      left = { kind: 'binary', op: '**', left, right };
    }
    return left;
  }

  private parseUnary(): ASTNode {
    if (this.peek().type === TokenType.Minus) {
      this.advance();
      const operand = this.parseUnary();
      return { kind: 'unary', op: '-', operand };
    }
    if (this.peek().type === TokenType.Not) {
      this.advance();
      const operand = this.parseUnary();
      return { kind: 'unary', op: '!', operand };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ASTNode {
    const t = this.peek();

    // Number literal
    if (t.type === TokenType.Number) {
      this.advance();
      return { kind: 'literal', value: parseFloat(t.value) };
    }

    // String literal
    if (t.type === TokenType.String) {
      this.advance();
      return { kind: 'literal', value: t.value };
    }

    // Boolean literal
    if (t.type === TokenType.Boolean) {
      this.advance();
      return { kind: 'literal', value: t.value === 'true' };
    }

    // Identifier (could be: function call, reference, or constant)
    if (t.type === TokenType.Identifier) {
      this.advance();

      // Function call: name(args...)
      if (this.peek().type === TokenType.LParen) {
        this.advance(); // consume (
        const args: ASTNode[] = [];
        if (this.peek().type !== TokenType.RParen) {
          args.push(this.parseOr());
          while (this.peek().type === TokenType.Comma) {
            this.advance();
            args.push(this.parseOr());
          }
        }
        this.expect(TokenType.RParen);
        return { kind: 'call', name: t.value, args };
      }

      // Dotted reference: param.x.y
      if (this.peek().type === TokenType.Dot) {
        const path = [t.value];
        while (this.peek().type === TokenType.Dot) {
          this.advance();
          const ident = this.expect(TokenType.Identifier);
          path.push(ident.value);
        }
        return { kind: 'ref', path };
      }

      // Constants
      if (t.value === 'PI') return { kind: 'literal', value: Math.PI };
      if (t.value === 'E') return { kind: 'literal', value: Math.E };

      // Bare identifier = single-segment reference
      return { kind: 'ref', path: [t.value] };
    }

    // Parenthesized expression
    if (t.type === TokenType.LParen) {
      this.advance();
      const expr = this.parseOr();
      this.expect(TokenType.RParen);
      return expr;
    }

    throw new Error(`Expression error: unexpected token '${t.value}' at pos ${t.pos}`);
  }
}

// ── Evaluator ──

export interface ExpressionContext {
  param: Record<string, any>;
  derived: Record<string, any>;
  printer: Record<string, any>;
  node: Record<string, any>;
}

function evaluateAST(ast: ASTNode, ctx: ExpressionContext): any {
  switch (ast.kind) {
    case 'literal':
      return ast.value;

    case 'ref': {
      let obj: any = ctx;
      for (const key of ast.path) {
        if (obj == null || typeof obj !== 'object') {
          throw new Error(`Expression error: cannot resolve reference '${ast.path.join('.')}'`);
        }
        obj = obj[key];
      }
      if (obj === undefined) {
        throw new Error(`Expression error: undefined reference '${ast.path.join('.')}'`);
      }
      return obj;
    }

    case 'unary': {
      const val = evaluateAST(ast.operand, ctx);
      switch (ast.op) {
        case '-': return -val;
        case '!': return !val;
        default: throw new Error(`Unknown unary operator: ${ast.op}`);
      }
    }

    case 'binary': {
      const l = evaluateAST(ast.left, ctx);
      const r = evaluateAST(ast.right, ctx);
      switch (ast.op) {
        case '+':  return l + r;
        case '-':  return l - r;
        case '*':  return l * r;
        case '/':  return r === 0 ? 0 : l / r;
        case '%':  return l % r;
        case '**': return Math.pow(l, r);
        case '==': return l === r;
        case '!=': return l !== r;
        case '<':  return l < r;
        case '>':  return l > r;
        case '<=': return l <= r;
        case '>=': return l >= r;
        case '&&': return l && r;
        case '||': return l || r;
        default: throw new Error(`Unknown binary operator: ${ast.op}`);
      }
    }

    case 'call': {
      const args = ast.args.map(a => evaluateAST(a, ctx));
      const builtins: Record<string, (...a: any[]) => any> = {
        min:        (...a) => Math.min(...a),
        max:        (...a) => Math.max(...a),
        clamp:      (v, lo, hi) => Math.min(Math.max(v, lo), hi),
        abs:        (v) => Math.abs(v),
        floor:      (v) => Math.floor(v),
        ceil:       (v) => Math.ceil(v),
        round:      (v) => Math.round(v),
        sqrt:       (v) => Math.sqrt(v),
        sin:        (v) => Math.sin(v),
        cos:        (v) => Math.cos(v),
        tan:        (v) => Math.tan(v),
        atan2:      (y, x) => Math.atan2(y, x),
        lerp:       (a, b, t) => a + (b - a) * t,
        step:       (edge, x) => x < edge ? 0 : 1,
        smoothstep: (lo, hi, x) => {
          const t = Math.min(Math.max((x - lo) / (hi - lo), 0), 1);
          return t * t * (3 - 2 * t);
        },
        // Conditional: if(condition, then, else)
        'if':       (cond, then, els) => cond ? then : els,
      };

      const fn = builtins[ast.name];
      if (!fn) throw new Error(`Expression error: unknown function '${ast.name}'`);
      return fn(...args);
    }
  }
}

// ── Public API ──

export class Expression {
  private ast: ASTNode;
  public readonly source: string;

  constructor(source: string) {
    this.source = source;
    const tokens = tokenize(source);
    const parser = new Parser(tokens);
    this.ast = parser.parse();
  }

  evaluate(ctx: ExpressionContext): any {
    return evaluateAST(this.ast, ctx);
  }

  /** Extract all reference paths used in this expression */
  getDependencies(): string[][] {
    const deps: string[][] = [];
    const walk = (node: ASTNode) => {
      if (node.kind === 'ref') deps.push(node.path);
      if (node.kind === 'binary') { walk(node.left); walk(node.right); }
      if (node.kind === 'unary') walk(node.operand);
      if (node.kind === 'call') node.args.forEach(walk);
    };
    walk(this.ast);
    return deps;
  }
}
