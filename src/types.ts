export interface SamplePolicy {
  code: string;
  label: string;
  defaultContainer: string;
  containerLabel: string;
  minTempC: number;
  maxTempC: number;
  maxTransitHours: number;
}

export interface StageMeta {
  stage: string;
  milestoneType: string;
  label: string;
  actor: {
    did: string;
    label: string;
    orgCode: string;
    name: string;
    stage: string;
    role: string;
  };
  nextStage: string | null;
}

export interface Milestone {
  id: number;
  sample_id: string;
  stage: string;
  milestone_type: string;
  actor_did: string;
  organisation_code: string;
  from_did: string | null;
  to_did: string | null;
  scanned_code: string;
  scanned_container: string;
  temperature_c: number | null;
  seal_intact: boolean;
  notes: string | null;
  evidence_hash: string;
  chain_event_hash: string | null;
  credential_id: string | null;
  credential_token: string | null;
  credential_status: 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
  recorded_at: string;
}

export interface GuardCheckItem {
  code: string;
  name: string;
  passed: boolean;
  detail: string;
}

export interface GuardCheckLog {
  id: number;
  sample_id: string;
  action: string;
  passed: boolean;
  checks: GuardCheckItem[];
  blocked_reason: string | null;
  actor_org: string | null;
  created_at: string;
}

export interface Incident {
  id: number;
  sample_id: string;
  sample_code: string;
  severity: 'HIGH' | 'CRITICAL';
  category: string;
  title: string;
  details: string;
  credential_id: string | null;
  chain_action: string | null;
  resolved: boolean;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface SampleTwin {
  id: string;
  sample_code: string;
  asset_id: string;
  sample_category: string;
  container_type: string;
  barcode_checksum: string;
  subject_ref: string;
  collection_site: string;
  current_stage: string;
  current_owner_did: string;
  current_org_code: string;
  status: 'ACTIVE' | 'QUARANTINED' | 'REVOKED';
  min_temp_c: number;
  max_temp_c: number;
  max_transit_hours: number;
  last_temp_c: number | null;
  seal_intact: boolean;
  metadata_hash: string;
  media_hash: string;
  latest_event_hash: string | null;
  latest_credential_id: string | null;
  test_result_summary: string | null;
  created_at: string;
  updated_at: string;
  milestone_count?: number;
  open_incidents?: number;
  policy: SamplePolicy | null;
  stage_meta: StageMeta | null;
  next_stage: StageMeta | null;
  milestones?: Milestone[];
  guard_checks?: GuardCheckLog[];
  incidents?: Incident[];
}

export interface DashboardMetrics {
  totalSamples: number;
  activeSamples: number;
  quarantinedSamples: number;
  revokedSamples: number;
  completedSamples: number;
  totalMilestones: number;
  totalChecks: number;
  blockedAttempts: number;
  openIncidents: number;
  byStage: Array<{ stage: string; count: number }>;
}

export interface VerificationReport {
  valid: boolean;
  format: string | null;
  issuer: string | null;
  holder: string | null;
  schema_id: string | null;
  credential_id: string | null;
  claims: Record<string, unknown> | null;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
}
