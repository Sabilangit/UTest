import type {
  PrototypeActionStep,
  PrototypeVariableExpr,
  PrototypeVariableOp,
  PrototypeVariableValue,
} from '../types/index.js';

const FIGMA_OP_ALIASES: Record<string, PrototypeVariableOp> = {
  ADD: 'ADD',
  ADDITION: 'ADD',
  SUBTRACT: 'SUBTRACT',
  SUBTRACTION: 'SUBTRACT',
  MULTIPLY: 'MULTIPLY',
  MULTIPLICATION: 'MULTIPLY',
  DIVIDE: 'DIVIDE',
  DIVISION: 'DIVIDE',
  EQUALS: 'EQUALS',
  NOT_EQUAL: 'NOT_EQUAL',
  NOT_EQUALS: 'NOT_EQUAL',
  LESS_THAN: 'LESS_THAN',
  LESS_THAN_OR_EQUAL: 'LESS_THAN_OR_EQUAL',
  GREATER_THAN: 'GREATER_THAN',
  GREATER_THAN_OR_EQUAL: 'GREATER_THAN_OR_EQUAL',
  AND: 'AND',
  OR: 'OR',
  NOT: 'NOT',
  NEGATE: 'NEGATE',
  STRINGIFY: 'STRINGIFY',
};

/**
 * Normalizes a raw Figma REST API / Plugin API VariableData or Expression object
 * into a compact, serializable PrototypeVariableExpr AST.
 */
export function normalizeFigmaExpression(raw: unknown, depth = 0): PrototypeVariableExpr | null {
  if (raw == null || depth > 12) return null;
  if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
    return { kind: 'literal', value: raw };
  }
  if (typeof raw !== 'object') return null;

  const obj = raw as Record<string, unknown>;

  // VariableAlias directly: { type: 'VARIABLE_ALIAS', id: 'VariableID:1:2' }
  if (obj.type === 'VARIABLE_ALIAS' && typeof obj.id === 'string' && obj.id) {
    return { kind: 'alias', variableId: obj.id };
  }

  // VariableData wrapper: { type: 'BOOLEAN'|'FLOAT'|'STRING'|'VARIABLE_ALIAS'|'EXPRESSION', value: ... }
  if (typeof obj.type === 'string' && 'value' in obj) {
    if (obj.type === 'VARIABLE_ALIAS') {
      const inner = obj.value as Record<string, unknown> | null;
      if (inner && typeof inner.id === 'string' && inner.id) {
        return { kind: 'alias', variableId: inner.id };
      }
      if (typeof obj.value === 'string' && obj.value) {
        return { kind: 'alias', variableId: obj.value };
      }
      return null;
    }
    if (obj.type === 'EXPRESSION') {
      return normalizeFigmaExpression(obj.value, depth + 1);
    }
    if (
      typeof obj.value === 'string' ||
      typeof obj.value === 'number' ||
      typeof obj.value === 'boolean'
    ) {
      return { kind: 'literal', value: obj.value };
    }
    // Resolved COLOR value -> serialize as CSS hex/rgba string
    if (obj.type === 'COLOR' && obj.value && typeof obj.value === 'object') {
      const c = obj.value as Record<string, unknown>;
      const r = Math.round(Number(c.r ?? 0) * 255);
      const g = Math.round(Number(c.g ?? 0) * 255);
      const b = Math.round(Number(c.b ?? 0) * 255);
      const a = typeof c.a === 'number' ? Math.round(c.a * 1000) / 1000 : 1;
      return { kind: 'literal', value: `rgba(${r}, ${g}, ${b}, ${a})` };
    }
  }

  // Expression object: { expressionFunction: 'EQUALS' | 'ADDITION' | ..., expressionArguments: [...] }
  if (typeof obj.expressionFunction === 'string') {
    const rawFn = obj.expressionFunction.toUpperCase();
    const mappedOp = FIGMA_OP_ALIASES[rawFn];
    const rawArgs = Array.isArray(obj.expressionArguments) ? obj.expressionArguments : [];
    const args: PrototypeVariableExpr[] = [];
    for (const arg of rawArgs) {
      const norm = normalizeFigmaExpression(arg, depth + 1);
      if (norm) args.push(norm);
    }
    if (mappedOp) {
      return { kind: 'expr', op: mappedOp, args };
    }
    // Graceful fallback: return first evaluable argument if unsupported function (e.g. IS_TRUTHY)
    if (rawFn === 'IS_TRUTHY' && args.length > 0) {
      return args[0];
    }
    return args[0] ?? null;
  }

  return null;
}

function toNumber(v: PrototypeVariableValue | null | undefined): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function toBoolean(v: PrototypeVariableValue | null | undefined): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return v.length > 0 && v.toLowerCase() !== 'false' && v !== '0';
  return false;
}

export function evaluateVariableExpr(
  expr: PrototypeVariableExpr | null | undefined,
  vars: Record<string, PrototypeVariableValue>,
  depth = 0,
): PrototypeVariableValue | null {
  if (!expr || depth > 16) return null;

  if (expr.kind === 'literal') {
    return expr.value;
  }

  if (expr.kind === 'alias') {
    return Object.prototype.hasOwnProperty.call(vars, expr.variableId)
      ? vars[expr.variableId]
      : null;
  }

  const evalArg = (idx: number) => evaluateVariableExpr(expr.args[idx], vars, depth + 1);

  switch (expr.op) {
    case 'NOT':
      return !toBoolean(evalArg(0));
    case 'NEGATE':
      return -toNumber(evalArg(0));
    case 'STRINGIFY': {
      const v = evalArg(0);
      return v == null ? '' : String(v);
    }
    case 'ADD': {
      const vals = expr.args.map((arg) => evaluateVariableExpr(arg, vars, depth + 1));
      if (vals.some((v) => typeof v === 'string')) {
        return vals.map((v) => (v == null ? '' : String(v))).join('');
      }
      return vals.reduce<number>((sum, v) => sum + toNumber(v), 0);
    }
    case 'SUBTRACT':
      return toNumber(evalArg(0)) - toNumber(evalArg(1));
    case 'MULTIPLY': {
      if (expr.args.length === 0) return 0;
      return expr.args.reduce<number>(
        (prod, arg, idx) => (idx === 0 ? toNumber(evaluateVariableExpr(arg, vars, depth + 1)) : prod * toNumber(evaluateVariableExpr(arg, vars, depth + 1))),
        0,
      );
    }
    case 'DIVIDE': {
      const denom = toNumber(evalArg(1));
      return denom === 0 ? 0 : toNumber(evalArg(0)) / denom;
    }
    case 'EQUALS': {
      const a = evalArg(0);
      const b = evalArg(1);
      if (a === b) return true;
      if (typeof a === 'boolean' || typeof b === 'boolean') {
        return toBoolean(a) === toBoolean(b);
      }
      if (typeof a === 'number' || typeof b === 'number') {
        return toNumber(a) === toNumber(b);
      }
      return String(a ?? '') === String(b ?? '');
    }
    case 'NOT_EQUAL': {
      const a = evalArg(0);
      const b = evalArg(1);
      if (a === b) return false;
      if (typeof a === 'boolean' || typeof b === 'boolean') {
        return toBoolean(a) !== toBoolean(b);
      }
      if (typeof a === 'number' || typeof b === 'number') {
        return toNumber(a) !== toNumber(b);
      }
      return String(a ?? '') !== String(b ?? '');
    }
    case 'LESS_THAN':
      return toNumber(evalArg(0)) < toNumber(evalArg(1));
    case 'LESS_THAN_OR_EQUAL':
      return toNumber(evalArg(0)) <= toNumber(evalArg(1));
    case 'GREATER_THAN':
      return toNumber(evalArg(0)) > toNumber(evalArg(1));
    case 'GREATER_THAN_OR_EQUAL':
      return toNumber(evalArg(0)) >= toNumber(evalArg(1));
    case 'AND':
      return expr.args.every((arg) => toBoolean(evaluateVariableExpr(arg, vars, depth + 1)));
    case 'OR':
      return expr.args.some((arg) => toBoolean(evaluateVariableExpr(arg, vars, depth + 1)));
    default:
      return null;
  }
}

export function applyVariableAction(
  step: Pick<PrototypeActionStep, 'variableId' | 'variableValue'>,
  vars: Record<string, PrototypeVariableValue>,
): Record<string, PrototypeVariableValue> {
  if (!step.variableId) return vars;
  const val = evaluateVariableExpr(step.variableValue, vars);
  if (val === null) return vars;
  return { ...vars, [step.variableId]: val };
}

export function evaluateConditionalBlocks(
  blocks: { condition?: PrototypeVariableExpr | null; actions: PrototypeActionStep[] }[] | undefined,
  vars: Record<string, PrototypeVariableValue>,
): PrototypeActionStep[] {
  if (!Array.isArray(blocks) || blocks.length === 0) return [];
  for (const block of blocks) {
    if (!block.condition) {
      // Else branch
      return Array.isArray(block.actions) ? block.actions : [];
    }
    const result = evaluateVariableExpr(block.condition, vars);
    if (toBoolean(result)) {
      return Array.isArray(block.actions) ? block.actions : [];
    }
  }
  return [];
}

/**
 * Infers sensible default values for Figma variables referenced in actions when the
 * Figma REST token lacks Enterprise `file_variables:read` scope.
 */
export function inferInitialVariablesFromActions(
  steps: PrototypeActionStep[],
  seed: Record<string, PrototypeVariableValue> = {},
): Record<string, PrototypeVariableValue> {
  const out: Record<string, PrototypeVariableValue> = { ...seed };

  const visitExpr = (expr: PrototypeVariableExpr | null | undefined, hintType?: 'boolean' | 'number' | 'string') => {
    if (!expr) return;
    if (expr.kind === 'alias') {
      if (!Object.prototype.hasOwnProperty.call(out, expr.variableId)) {
        out[expr.variableId] =
          hintType === 'number' ? 0 : hintType === 'string' ? '' : false;
      }
      return;
    }
    if (expr.kind === 'expr') {
      const numericOps: PrototypeVariableOp[] = [
        'ADD',
        'SUBTRACT',
        'MULTIPLY',
        'DIVIDE',
        'NEGATE',
        'LESS_THAN',
        'LESS_THAN_OR_EQUAL',
        'GREATER_THAN',
        'GREATER_THAN_OR_EQUAL',
      ];
      const boolOps: PrototypeVariableOp[] = ['NOT', 'AND', 'OR'];

      // For EQUALS / NOT_EQUAL, infer sibling type from literal operand
      let inferred: 'boolean' | 'number' | 'string' | undefined = numericOps.includes(expr.op)
        ? 'number'
        : boolOps.includes(expr.op)
          ? 'boolean'
          : hintType;

      if ((expr.op === 'EQUALS' || expr.op === 'NOT_EQUAL') && expr.args.length === 2) {
        const lit = expr.args.find((a) => a.kind === 'literal');
        if (lit && lit.kind === 'literal') {
          if (typeof lit.value === 'boolean') inferred = 'boolean';
          else if (typeof lit.value === 'number') inferred = 'number';
          else if (typeof lit.value === 'string') inferred = 'string';
        }
      }

      for (const a of expr.args) visitExpr(a, inferred);
    }
  };

  const visitSteps = (list: PrototypeActionStep[]) => {
    for (const s of list) {
      if (s.type === 'set_variable' && s.variableId) {
        if (!Object.prototype.hasOwnProperty.call(out, s.variableId)) {
          if (s.variableValue?.kind === 'literal') {
            const t = typeof s.variableValue.value;
            out[s.variableId] = t === 'number' ? 0 : t === 'string' ? '' : false;
          } else {
            out[s.variableId] = false;
          }
        }
        visitExpr(s.variableValue);
      } else if (s.type === 'conditional' && Array.isArray(s.conditionalBlocks)) {
        for (const blk of s.conditionalBlocks) {
          visitExpr(blk.condition, 'boolean');
          if (Array.isArray(blk.actions)) visitSteps(blk.actions);
        }
      }
    }
  };

  visitSteps(steps);
  return out;
}

const KEYCODE_TO_KEY: Record<number, string[]> = {
  8: ['Backspace'],
  9: ['Tab'],
  13: ['Enter'],
  27: ['Escape'],
  32: [' ', 'Spacebar'],
  37: ['ArrowLeft'],
  38: ['ArrowUp'],
  39: ['ArrowRight'],
  40: ['ArrowDown'],
  46: ['Delete'],
};

/**
 * Matches a browser KeyboardEvent against Figma ON_KEY_DOWN `keyCodes` (standard JS keyCode values).
 */
export function matchesFigmaKeyCodes(
  event: { key: string; keyCode?: number; code?: string },
  keyCodes?: number[],
): boolean {
  if (!Array.isArray(keyCodes) || keyCodes.length === 0) return false;
  const lowerKey = event.key.toLowerCase();

  for (const code of keyCodes) {
    if (typeof event.keyCode === 'number' && event.keyCode === code) return true;
    const named = KEYCODE_TO_KEY[code];
    if (named && named.some((k) => k.toLowerCase() === lowerKey)) return true;
    // Letters A-Z (65..90) and digits 0-9 (48..57)
    if (code >= 65 && code <= 90 && lowerKey === String.fromCharCode(code).toLowerCase()) {
      return true;
    }
    if (code >= 48 && code <= 57 && event.key === String.fromCharCode(code)) {
      return true;
    }
  }
  return false;
}
