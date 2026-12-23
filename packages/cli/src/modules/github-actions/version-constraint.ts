// Terraform's version constraint syntax (developer.hashicorp.com/terraform/
// language/expressions/version-constraints), which OpenTofu shares: comma-
// joined constraints, all of which must hold; a missing component is zero;
// `~>` lets only the right-most given component increase.

const CONSTRAINT = /^(~>|>=|<=|!=|=|>|<)? ?(\d+(?:\.\d+){0,2})$/;
const OPERATORS = ["~>", ">=", "<=", "!=", "=", ">", "<"] as const;
type Operator = (typeof OPERATORS)[number];

function isOperator(value: string): value is Operator {
  return OPERATORS.some((operator) => operator === value);
}

function full(version: string): string {
  const parts = version.split(".");
  while (parts.length < 3) parts.push("0");
  return parts.join(".");
}

/**
 * `~> 1.2.3` is `>=1.2.3 <1.3.0`, `~> 1.2` is `>=1.2.0 <2.0.0`, and `~> 1`
 * has no upper bound: only the right-most component may grow, and with one
 * component nothing sits to its left (hashicorp/go-version constraintPessimistic).
 */
function pessimisticRange(version: string): string {
  const parts = version.split(".").map(Number);
  const lower = `>=${full(version)}`;
  if (parts.length === 1) return lower;
  const bumped = parts.length - 2;
  const upper = parts.slice(0, bumped + 1);
  upper[bumped] = (upper[bumped] ?? 0) + 1;
  return `${lower} <${full(upper.join("."))}`;
}

function satisfiesOne(version: string, constraint: string): boolean {
  const match = CONSTRAINT.exec(constraint.trim());
  const given = match?.[2];
  if (match === null || given === undefined) {
    throw new Error(`"${constraint}" is not a version constraint`);
  }
  const raw = match[1] ?? "=";
  const operator: Operator = isOperator(raw) ? raw : "=";
  const bound = full(given);
  switch (operator) {
    case "~>":
      return Bun.semver.satisfies(version, pessimisticRange(given));
    case "!=":
      return Bun.semver.order(version, bound) !== 0;
    case "=":
      return Bun.semver.order(version, bound) === 0;
    case ">=":
    case "<=":
    case ">":
    case "<":
      return Bun.semver.satisfies(version, `${operator}${bound}`);
  }
}

/** Whether an exact version meets every comma-joined constraint. */
export function satisfiesConstraint(
  version: string,
  constraints: string,
): boolean {
  return constraints
    .split(",")
    .every((constraint) => satisfiesOne(version, constraint));
}
