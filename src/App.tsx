import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Blocks,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Thermometer,
} from 'lucide-react';
import { api } from './api';
import type {
  DashboardMetrics,
  Incident,
  Milestone,
  SamplePolicy,
  SampleTwin,
  StageMeta,
} from './types';
import { RegisterModal } from './components/RegisterModal';
import { SampleDetailPanel } from './components/SampleDetailPanel';
import { VerifierTab } from './components/VerifierTab';
import { ChainExplorerTab } from './components/ChainExplorerTab';

type TabKey = 'control' | 'verifier' | 'incidents' | 'chain';

export function App() {
  const [tab, setTab] = useState<TabKey>('control');
  const [samples, setSamples] = useState<SampleTwin[]>([]);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
  const [selectedSample, setSelectedSample] = useState<SampleTwin | null>(null);

  const [stages, setStages] = useState<StageMeta[]>([]);
  const [policies, setPolicies] = useState<Record<string, SamplePolicy>>({});
  const [teamDids, setTeamDids] = useState<Record<string, StageMeta['actor']>>({});
  const [schemaDocument, setSchemaDocument] = useState<Record<string, unknown> | null>(null);
  const [sethuStatus, setSethuStatus] = useState<{ ok: boolean; statusText: string }>({
    ok: false,
    statusText: 'Connecting...',
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'QUARANTINED' | 'REVOKED'>('ALL');
  const [showRegister, setShowRegister] = useState(false);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const [verifierMilestone, setVerifierMilestone] = useState<Milestone | null>(null);
  const [proofSampleId, setProofSampleId] = useState<string | null>(null);

  const loadSelectedSample = useCallback(async (id: string) => {
    try {
      const { sample } = await api.getSample(id);
      setSelectedSample(sample);
    } catch {
      setSelectedSample(null);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [samplesRes, healthRes] = await Promise.all([api.listSamples(), api.health()]);
      setSamples(samplesRes.samples);
      setMetrics(samplesRes.metrics);
      setIncidents(samplesRes.incidents);
      setSethuStatus({
        ok: healthRes.ok,
        statusText: healthRes.ok
          ? `Sethu Chain: ${healthRes.sethu.chainHealth?.status?.toUpperCase() || 'OK'}`
          : 'Sethu Degraded',
      });

      const targetId =
        selectedSampleId && samplesRes.samples.some((s) => s.id === selectedSampleId)
          ? selectedSampleId
          : samplesRes.samples[0]?.id || null;

      if (targetId) {
        setSelectedSampleId(targetId);
        await loadSelectedSample(targetId);
      } else {
        setSelectedSample(null);
      }
    } catch (err) {
      setSethuStatus({
        ok: false,
        statusText: err instanceof Error ? err.message : 'Disconnected',
      });
    } finally {
      setLoading(false);
    }
  }, [selectedSampleId, loadSelectedSample]);

  useEffect(() => {
    api
      .meta()
      .then((m) => {
        setStages(m.stages);
        setPolicies(m.policies);
        setTeamDids(m.teamDids);
        setSchemaDocument(m.schemaDocument);
      })
      .catch(() => {});
    refreshAll();
  }, []);

  useEffect(() => {
    if (selectedSampleId) {
      loadSelectedSample(selectedSampleId);
    }
  }, [selectedSampleId, loadSelectedSample]);

  const filteredSamples = useMemo(() => {
    return samples.filter((s) => {
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          s.sample_code.toLowerCase().includes(q) ||
          s.subject_ref.toLowerCase().includes(q) ||
          s.collection_site.toLowerCase().includes(q) ||
          s.current_org_code.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [samples, statusFilter, searchQuery]);

  const handleSampleCreated = async (sample: SampleTwin) => {
    setShowRegister(false);
    setSelectedSampleId(sample.id);
    setSelectedSample(sample);
    await refreshAll();
  };

  const handleSampleUpdated = async (sample: SampleTwin) => {
    setSelectedSample(sample);
    const listRes = await api.listSamples();
    setSamples(listRes.samples);
    setMetrics(listRes.metrics);
    setIncidents(listRes.incidents);
  };

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      await api.seedDemo();
      await refreshAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Seed failed');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-emerald-600 text-slate-950 shadow-lg shadow-teal-500/20">
              <FlaskConical className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-white">TRACEWELL</h1>
                <span className="rounded-md border border-teal-500/30 bg-teal-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-teal-300">
                  SETHU DIGITAL TWINS
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Sample Custody Integrity · Automated Guardrails · Verifiable Credentials
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-mono ${
                sethuStatus.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  sethuStatus.ok ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
                }`}
              />
              {sethuStatus.statusText}
            </div>

            <button
              onClick={handleSeedDemo}
              disabled={seeding}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-teal-500/50 hover:text-teal-300 disabled:opacity-50 transition"
            >
              {seeding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-teal-400" />}
              {seeding ? 'Minting Batch...' : 'Mint Demo Batch'}
            </button>

            <button
              onClick={() => setShowRegister(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400 transition shadow-lg shadow-teal-500/15"
            >
              <Plus className="h-4 w-4" />
              Register Sample Twin
            </button>
          </div>
        </div>

        {/* Nav Tabs */}
        <div className="mx-auto max-w-7xl px-4 sm:px-6 flex items-center gap-1 border-t border-slate-900 overflow-x-auto">
          {[
            { key: 'control', label: 'Control Tower & Custody', icon: Activity },
            { key: 'verifier', label: 'SD-JWT Selective Disclosure & Verifier', icon: ShieldCheck },
            {
              key: 'incidents',
              label: `Prevented Errors & Incidents (${metrics?.openIncidents ?? 0})`,
              icon: ShieldAlert,
            },
            { key: 'chain', label: 'Sethu Chain & Proof Explorer', icon: Blocks },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => setTab(item.key as TabKey)}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-medium whitespace-nowrap transition ${
                  active
                    ? 'border-teal-400 text-teal-300'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-6 space-y-6">
        {/* KPI Strip */}
        {metrics && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Digital Twins', value: metrics.totalSamples, accent: 'text-white' },
              { label: 'Active Custody', value: metrics.activeSamples, accent: 'text-teal-300' },
              { label: 'Certified Complete', value: metrics.completedSamples, accent: 'text-emerald-300' },
              { label: 'Quarantined / Blocked', value: metrics.quarantinedSamples + metrics.revokedSamples, accent: 'text-amber-300' },
              { label: 'Sethu VCs Issued', value: metrics.totalMilestones, accent: 'text-sky-300' },
              { label: 'Errors Prevented', value: metrics.blockedAttempts, accent: 'text-rose-300' },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-4 py-3"
              >
                <div className="text-[11px] font-medium text-slate-400">{kpi.label}</div>
                <div className={`mt-1 font-mono text-2xl font-bold ${kpi.accent}`}>{kpi.value}</div>
              </div>
            ))}
          </div>
        )}

        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-400">
            <Loader2 className="h-7 w-7 animate-spin text-teal-400" />
            <p className="text-sm">Syncing TRACEWELL sample twins with Sethu chain...</p>
          </div>
        ) : (
          <>
            {tab === 'control' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left Sidebar: Twins List */}
                <div className="lg:col-span-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">Sample Twin Registry</h2>
                    <button
                      onClick={refreshAll}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition"
                      title="Refresh"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Search sample code, site, org..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-teal-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(['ALL', 'ACTIVE', 'QUARANTINED', 'REVOKED'] as const).map((st) => (
                      <button
                        key={st}
                        onClick={() => setStatusFilter(st)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                          statusFilter === st
                            ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                            : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2 max-h-[65vh] overflow-y-auto pr-1">
                    {filteredSamples.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                        No sample twins match this filter.
                      </div>
                    ) : (
                      filteredSamples.map((s) => {
                        const selected = s.id === selectedSampleId;
                        return (
                          <button
                            key={s.id}
                            onClick={() => setSelectedSampleId(s.id)}
                            className={`w-full text-left rounded-xl border p-3 transition ${
                              selected
                                ? 'border-teal-500/60 bg-teal-500/10'
                                : 'border-slate-800/80 bg-slate-950/60 hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-xs font-bold text-white">{s.sample_code}</span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  s.status === 'ACTIVE'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : s.status === 'QUARANTINED'
                                    ? 'bg-amber-500/15 text-amber-300'
                                    : 'bg-rose-500/15 text-rose-300'
                                }`}
                              >
                                {s.status}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                              <span>{s.policy?.label || s.sample_category}</span>
                              <span className="font-mono text-sky-300 inline-flex items-center gap-1">
                                <Thermometer className="h-3 w-3" />
                                {s.last_temp_c ?? '--'}°C
                              </span>
                            </div>
                            <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-slate-500">
                              <span>Stage: {s.current_stage}</span>
                              <span>{s.current_org_code}</span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Right Panel: Selected Sample Twin */}
                <div className="lg:col-span-8">
                  {selectedSample ? (
                    <SampleDetailPanel
                      sample={selectedSample}
                      stages={stages}
                      policies={policies}
                      onSampleUpdated={handleSampleUpdated}
                      onOpenVerifierWithMilestone={(m) => {
                        setVerifierMilestone(m);
                        setTab('verifier');
                      }}
                      onOpenProofExplorer={(sid) => {
                        setProofSampleId(sid);
                        setTab('chain');
                      }}
                    />
                  ) : (
                    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-center text-sm text-slate-400">
                      Select a sample digital twin or register a new sample to begin tracking.
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'verifier' && (
              <VerifierTab
                samples={samples}
                preselectedMilestone={verifierMilestone}
                auditorDid={teamDids.AUDITOR_VERIFIER?.did || ''}
              />
            )}

            {tab === 'incidents' && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-white flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-400" />
                    Prevented Errors & Automated Guardrail Incident Log
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Every blocked mislabeling, tube mix-up, custody violation, or thermal excursion is logged
                    before chain custody changes, with automated Sethu credential suspension.
                  </p>
                </div>

                {incidents.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-800 p-10 text-center text-xs text-slate-500">
                    No incidents recorded yet. Try using the "Test Guardrails" buttons inside any active sample twin!
                  </div>
                ) : (
                  <div className="space-y-3">
                    {incidents.map((inc) => (
                      <div
                        key={inc.id}
                        className={`rounded-xl border p-4 space-y-2 ${
                          inc.resolved
                            ? 'border-slate-800 bg-slate-950/50'
                            : 'border-amber-500/40 bg-amber-500/10'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-white">{inc.sample_code}</span>
                            <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-300">
                              {inc.category}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold inline-flex items-center gap-1 ${
                                inc.resolved
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {inc.resolved && <CheckCircle2 className="h-3 w-3" />}
                              {inc.resolved ? 'RESOLVED' : 'OPEN QUARANTINE'}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-slate-400">
                            {new Date(inc.created_at).toLocaleString()}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-100">{inc.title}</div>
                        <div className="text-xs text-slate-300">{inc.details}</div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-400">
                          <span>Sethu Action: {inc.chain_action || 'BLOCKED'}</span>
                          <button
                            onClick={() => {
                              setSelectedSampleId(inc.sample_id);
                              setTab('control');
                            }}
                            className="text-teal-300 hover:underline"
                          >
                            Inspect Twin →
                          </button>
                        </div>
                        {inc.resolution_note && (
                          <div className="text-xs text-emerald-300 border-t border-slate-800 pt-2">
                            QA Resolution: {inc.resolution_note}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'chain' && (
              <ChainExplorerTab
                samples={samples}
                selectedProofSampleId={proofSampleId}
                teamDids={teamDids}
                schemaDocument={schemaDocument}
              />
            )}
          </>
        )}
      </main>

      {showRegister && (
        <RegisterModal
          policies={policies}
          onClose={() => setShowRegister(false)}
          onCreated={handleSampleCreated}
        />
      )}
    </div>
  );
}

export default App;
