import type { DetectorSet, EvalReport, EvalRunSummary, PolicyProfile, ScenarioResult, SplitName } from '../../lib/api'

/** Order of the ablation: what each layer adds. */
export const ABLATION: readonly DetectorSet[] = ['s1', 's2', 's1+s2', 's1+s2+s3']

export interface AblationScope {
  datasetId: string
  datasetVersion: string
  split: SplitName
  profile: PolicyProfile
}

/** The newest complete run of each configuration. Only runs that can be compared: the same set,
 *  version, part and policy version (the one of the newest run). */
export function ablationRuns(runs: EvalRunSummary[], s: AblationScope): EvalRunSummary[] {
  const same = runs
    .filter(
      (r) =>
        !r.cancelled &&
        r.dataset_id === s.datasetId &&
        r.dataset_version === s.datasetVersion &&
        r.split === s.split &&
        r.policy_profile === s.profile,
    )
    .sort((a, b) => b.started_utc.localeCompare(a.started_utc))
  const policy = same[0]?.policy_version
  return ABLATION.flatMap((d) => same.find((r) => r.detectors === d && r.policy_version === policy) ?? [])
}

/** Scenarios of both runs whose outcome (stopped or let through) is not the same. */
export function changedScenarios(a: EvalReport, b: EvalReport): { before: ScenarioResult; after: ScenarioResult }[] {
  const other = new Map(b.results.map((r) => [r.id, r]))
  return a.results.flatMap((after) => {
    const before = other.get(after.id)
    return before && before.detected !== after.detected ? [{ before, after }] : []
  })
}
