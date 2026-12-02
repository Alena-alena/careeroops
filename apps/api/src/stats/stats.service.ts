import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { AiRepository } from '../ai/ai.repository.js';
import { latestModelRun, type EvalRun } from './eval-runs.js';
import {
  StatsRepository,
  type Disagreement,
  type DayCost,
  type TaskCost,
} from './stats.repository.js';
import type { FitVerdict } from '../ai/extraction.js';

// Below this many rated verdicts the agreement rate is a guess: the page
// says so instead of showing a number that looks firm
export const MIN_RATED = 20;
const DISAGREEMENTS_SHOWN = 20;

export type AiStats = {
  agreement: {
    rated: number;
    agreed: number;
    // agreed / rated; null with nothing rated
    rate: number | null;
    // Fewer than `minRated` rated: the rate is not to be trusted yet
    reliable: boolean;
    minRated: number;
    disagreements: Disagreement[];
    // The latest verdict of each assessed job
    verdicts: Record<FitVerdict, number>;
  };
  cost: {
    budgetUsd: number;
    spentThisMonthUsd: number;
    byTask: TaskCost[];
    byDay: DayCost[];
  };
  // The latest eval run with the model; null when none is saved
  reading: EvalRun | null;
};

@Injectable()
export class StatsService {
  private readonly budgetUsd: number;

  constructor(
    private readonly stats: StatsRepository,
    private readonly calls: AiRepository,
    config: ConfigService<Env, true>,
  ) {
    this.budgetUsd = config.get('LLM_MONTHLY_BUDGET_USD', { infer: true });
  }

  async ai(runsDir?: string): Promise<AiStats> {
    const [agreement, disagreements, verdicts, byTask, byDay, spent, reading] =
      await Promise.all([
        this.stats.agreement(),
        this.stats.disagreements(DISAGREEMENTS_SHOWN),
        this.stats.verdicts(),
        this.stats.costs(),
        this.stats.costsByDay(),
        this.calls.spentThisMonth(),
        latestModelRun(runsDir),
      ]);
    return {
      agreement: {
        ...agreement,
        rate: agreement.rated ? agreement.agreed / agreement.rated : null,
        reliable: agreement.rated >= MIN_RATED,
        minRated: MIN_RATED,
        disagreements,
        verdicts,
      },
      cost: {
        budgetUsd: this.budgetUsd,
        spentThisMonthUsd: spent,
        byTask,
        byDay,
      },
      reading,
    };
  }
}
