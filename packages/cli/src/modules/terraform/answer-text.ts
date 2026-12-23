import type { Answers } from "@anbase/scaffold";
import { TEXT_RULES } from "./answer-formats";
import { DERIVED, TERRAFORM_DEFAULTS, type TextAnswer } from "./answers";
import { TERRAFORM_MODULE_ID } from "./constants";

export function label(key: string): string {
  return `${TERRAFORM_MODULE_ID}: ${key}`;
}

/** A text answer checked against its pattern, as a recorded one is. */
export function checkedAnswer(key: TextAnswer, value: string): string {
  return text({ [key]: value }, key);
}

export function text(answers: Answers, key: TextAnswer): string {
  const value = answers[key] ?? TERRAFORM_DEFAULTS[key];
  const { pattern, format } = TEXT_RULES[key];
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(`${label(key)} must be ${format}, not "${String(value)}".`);
  }
  return value;
}

export function orEmpty(value: string): string | undefined {
  return value === DERIVED ? undefined : value;
}

export function list(value: string): string[] {
  return value === "" ? [] : value.split(",");
}

export function splitPair(entry: string): readonly [string, string] {
  const colon = entry.indexOf(":");
  return [entry.slice(0, colon), entry.slice(colon + 1)];
}

export function flagValue(value: string): boolean {
  return value === String(true);
}
