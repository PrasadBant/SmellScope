/** A repair recommendation as returned by the backend (`/audits/{run}/recommendations`). */
export type Rec = {
  id: string;
  category: string;
  severity: string;
  problem_name: string;
  detected: string;
  why_it_matters: string;
  affected_columns: string[];
  affected_records: number;
  evidence: Record<string, any>;
  suggested_correction: string;
  expected_benefit: string;
  potential_risk: string;
  is_reversible: boolean;
  rsm_tier: string;
  action_type: string;
  is_safe_under_rsm?: boolean;
  is_recommended?: boolean;
  is_high_priority?: boolean;
};
