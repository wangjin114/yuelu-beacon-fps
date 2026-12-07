import type { ClearAward, EnemyType } from "../types.ts";
import { clamp } from "../physics/collision.ts";

export const ENEMY_SCORES: Record<Exclude<EnemyType, "boss" | "warden">, number> = {
  target: 25,
  walker: 100,
  drone: 150
};

export const STARTING_LIVES = 5;
export const MAX_REVIVES = STARTING_LIVES - 1;
export const MAX_SHIELD = 4;
export const POINTS_PER_UNUSED_REVIVE = 1000;

export const CLEAR_AWARD_RULES = [
  { timeCap: 20, fast: 40, slow: 100, ammoCap: 15 },
  { timeCap: 30, fast: 60, slow: 145, ammoCap: 20 },
  { timeCap: 40, fast: 85, slow: 195, ammoCap: 25 },
  { timeCap: 9, fast: 90, slow: 205, ammoCap: 30 }
] as const;

export function calculateStageClearScore(
  levelIndex: number,
  seconds: number,
  totalRifleAmmo: number
): ClearAward {
  const rule = CLEAR_AWARD_RULES[clamp(levelIndex, 0, CLEAR_AWARD_RULES.length - 1)];
  const ratio = clamp((rule.slow - seconds) / (rule.slow - rule.fast), 0, 1);
  return {
    seconds,
    rounds: totalRifleAmmo,
    timeBonus: Math.round(rule.timeCap * ratio),
    ammoBonus: clamp(totalRifleAmmo, 0, rule.ammoCap)
  };
}
