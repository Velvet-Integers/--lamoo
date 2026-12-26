import { toCsv } from "./csv";
import type { Trial } from "./types";
import { median } from "./url";

export type VariantStats = {
  variant: string;
  trials: number;
  completed: number;
  completionRate: number | undefined;
  accuracy: number | undefined;
  medianSeconds: number | undefined;
};

/** Summarises recorded trials for one variant. Undefined means there is nothing to report. */
export function summarize(variant: string, trials: Trial[]): VariantStats {
  const mine = trials.filter((t) => t.variant === variant);
  const done = mine.filter((t) => t.completed);
  const checked = mine.filter((t) => t.total > 0);
  const total = checked.reduce((a, t) => a + t.total, 0);
  const correct = checked.reduce((a, t) => a + Math.min(t.correct, t.total), 0);
  return {
    variant,
    trials: mine.length,
    completed: done.length,
    completionRate: mine.length ? done.length / mine.length : undefined,
    accuracy: total ? correct / total : undefined,
    medianSeconds: median(done.map((t) => t.seconds)),
  };
}

/**
 * Estimated monthly saving against the baseline, from numbers the team supplied:
 * (baseline median - variant median) seconds x runs per month x hourly cost.
 */
export function estimateSaving(
  baselineSeconds: number | undefined,
  variantSeconds: number | undefined,
  runsPerMonth: number,
  hourlyCost: number,
): { hours: number; money: number | undefined } | undefined {
  if (baselineSeconds == null || variantSeconds == null) return undefined;
  if (!Number.isFinite(runsPerMonth) || runsPerMonth <= 0) return undefined;
  const hours = ((baselineSeconds - variantSeconds) * runsPerMonth) / 3600;
  return {
    hours,
    money: Number.isFinite(hourlyCost) && hourlyCost > 0 ? hours * hourlyCost : undefined,
  };
}

/** The portable format consumed by the Java report. */
export function trialsCsv(trials: Trial[]): string {
  return toCsv(
    [
      "recorded_at",
      "variant",
      "tester",
      "completed",
      "correct",
      "checked",
      "seconds",
      "timing",
      "note",
    ],
    trials.map((t) => [
      t.at,
      t.variant,
      t.tester,
      t.completed,
      t.correct,
      t.total,
      t.seconds,
      t.timing,
      t.note,
    ]),
  );
}
