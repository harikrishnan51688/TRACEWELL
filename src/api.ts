import type {
  DashboardMetrics,
  GuardCheckItem,
  Incident,
  SamplePolicy,
  SampleTwin,
  StageMeta,
  VerificationReport,
} from './types';

async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  const data = await res.json();
  if (!res.ok && res.status !== 422) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  health() {
    return apiFetch<{
      ok: boolean;
      service: string;
      sethu: { baseUrl: string; schemaId: string; hasApiKey: boolean; chainHealth?: { status: string } };
      metrics: DashboardMetrics;
    }>('/api/health');
  },

  meta() {
    return apiFetch<{
      teamDids: Record<string, StageMeta['actor']>;
      onChainDids: Array<{ did: string; label: string | null; role: string | null; subject_type: string; deactivated: boolean }>;
      schemaId: string;
      schemaDocument: Record<string, unknown>;
      stages: StageMeta[];
      policies: Record<string, SamplePolicy>;
    }>('/api/meta');
  },

  listSamples() {
    return apiFetch<{ metrics: DashboardMetrics; samples: SampleTwin[]; incidents: Incident[] }>('/api/samples');
  },

  getSample(id: string) {
    return apiFetch<{ sample: SampleTwin }>(`/api/samples/${encodeURIComponent(id)}`);
  },

  getSampleQr(id: string) {
    return apiFetch<{
      sample_code: string;
      barcode_checksum: string;
      labelPayload: string;
      labelQrDataUrl: string;
      vcQrDataUrl: string | null;
    }>(`/api/samples/${encodeURIComponent(id)}/qr`);
  },

  async registerSample(payload: {
    sample_code: string;
    sample_category: string;
    container_type?: string;
    subject_ref: string;
    collection_site: string;
    initial_temp_c: number;
    notes?: string;
    is_simulated_telemetry?: boolean;
  }): Promise<{ sample?: SampleTwin; error?: string; checks?: GuardCheckItem[] }> {
    const res = await fetch('/api/samples', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      return { error: data.error || 'Registration failed', checks: data.checks };
    }
    return data;
  },

  async transitionSample(
    id: string,
    payload: {
      target_stage: string;
      scanned_code: string;
      scanned_checksum?: string;
      scanned_container: string;
      temperature_c: number;
      seal_intact: boolean;
      notes?: string;
      test_result_summary?: string;
      elapsed_hours_override?: number | null;
      auto_quarantine_on_fail?: boolean;
      is_simulated_telemetry?: boolean;
    }
  ): Promise<{
    allowed: boolean;
    evaluation: {
      passed: boolean;
      checks: GuardCheckItem[];
      blockedReason: string | null;
      incidentCategory: string | null;
      severity: string;
    };
    chainAction?: string;
    sample: SampleTwin;
  }> {
    const res = await fetch(`/api/samples/${encodeURIComponent(id)}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok && res.status !== 422) {
      throw new Error(data.error || `Transition failed (${res.status})`);
    }
    return data;
  },

  quarantineAction(id: string, action: 'REINSTATE' | 'REVOKE', resolution_note: string) {
    return apiFetch<{ sample: SampleTwin }>(`/api/samples/${encodeURIComponent(id)}/quarantine-action`, {
      method: 'POST',
      body: JSON.stringify({ action, resolution_note }),
    });
  },

  getChainProof(id: string) {
    return apiFetch<{
      asset: Record<string, unknown>;
      history: { events: Array<Record<string, unknown>> };
      proofBundle: Record<string, unknown>;
    }>(`/api/samples/${encodeURIComponent(id)}/chain-proof`);
  },

  createPresentation(
    credentialId: string,
    payload: { disclose: string[]; audience?: string; nonce?: string }
  ) {
    return apiFetch<{
      format: string;
      presentation: string;
      nonce: string;
      audience: string;
      holder_did: string;
    }>(`/api/credentials/${encodeURIComponent(credentialId)}/present`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getCredentialStatus(credentialId: string) {
    return apiFetch<{ revoked: boolean; suspended: boolean }>(
      `/api/credentials/${encodeURIComponent(credentialId)}/status`
    );
  },

  verifyCredential(payload: { credential: string; nonce?: string; audience?: string }) {
    return apiFetch<{ report: VerificationReport }>('/api/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  resolveDid(did: string) {
    return apiFetch<Record<string, unknown>>(`/api/resolve/${encodeURIComponent(did)}`);
  },

  seedDemo() {
    return apiFetch<{
      seeded: number;
      samples: SampleTwin[];
      metrics: DashboardMetrics;
      incidents: Incident[];
    }>('/api/demo/seed', { method: 'POST' });
  },
};
