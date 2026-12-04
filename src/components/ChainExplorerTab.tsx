import React, { useEffect, useState } from 'react';
import { Blocks, CheckCircle2, FileCode2, Fingerprint, Loader2, Search } from 'lucide-react';
import type { SampleTwin, StageMeta } from '../types';
import { api } from '../api';

interface ChainExplorerTabProps {
  samples: SampleTwin[];
  selectedProofSampleId: string | null;
  teamDids: Record<string, StageMeta['actor']>;
  schemaDocument: Record<string, unknown> | null;
}

export const ChainExplorerTab: React.FC<ChainExplorerTabProps> = ({
  samples,
  selectedProofSampleId,
  teamDids,
  schemaDocument,
}) => {
  const [sampleId, setSampleId] = useState(selectedProofSampleId || samples[0]?.id || '');
  const [proofData, setProofData] = useState<{
    asset: Record<string, unknown>;
    history: { events: Array<Record<string, unknown>> };
    proofBundle: Record<string, unknown>;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [didInput, setDidInput] = useState('');
  const [didResolution, setDidResolution] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    if (selectedProofSampleId) {
      setSampleId(selectedProofSampleId);
    } else if (!sampleId && samples.length > 0) {
      setSampleId(samples[0].id);
    }
  }, [selectedProofSampleId, samples]);

  useEffect(() => {
    if (!sampleId) return;
    setLoading(true);
    api
      .getChainProof(sampleId)
      .then((res) => setProofData(res))
      .catch(() => setProofData(null))
      .finally(() => setLoading(false));
  }, [sampleId]);

  const handleResolveDid = async (did: string) => {
    setDidInput(did);
    try {
      const res = await api.resolveDid(did);
      setDidResolution(res);
    } catch (err) {
      setDidResolution({ error: err instanceof Error ? err.message : 'Resolution failed' });
    }
  };

  return (
    <div className="space-y-6">
      {/* On-Chain Asset & Proof Bundle Explorer */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Fingerprint className="h-4 w-4 text-indigo-400" />
              On-Chain Digital Twin Asset & Proof Bundle Explorer
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Queries `/v1/assets/{'{asset_id}'}`, `/history`, and `/proof-bundle` live from Sethu chain.
            </p>
          </div>
          <select
            value={sampleId}
            onChange={(e) => setSampleId(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-indigo-500 focus:outline-none"
          >
            {samples.map((s) => (
              <option key={s.id} value={s.id}>
                {s.sample_code} ({s.asset_id})
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 text-xs text-slate-400 py-8 justify-center">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            Fetching live Sethu chain asset & cryptographic proof bundle...
          </div>
        ) : proofData ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div className="text-xs font-semibold text-slate-200">
                Chain Asset State & Custody History ({proofData.history.events.length} events)
              </div>
              <pre className="rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-indigo-200 max-h-72 overflow-auto">
                {JSON.stringify(proofData.asset, null, 2)}
              </pre>
              <div className="space-y-2 max-h-64 overflow-auto">
                {proofData.history.events.map((ev, idx) => (
                  <div
                    key={String(ev.event_hash || idx)}
                    className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-[11px] font-mono"
                  >
                    <div className="flex items-center justify-between text-emerald-300">
                      <span>Event #{idx + 1} · {String(ev.status || 'COMMITTED')}</span>
                      <span className="text-slate-500">{String(ev.event_hash).slice(0, 18)}...</span>
                    </div>
                    <pre className="mt-1.5 text-slate-400 overflow-x-auto">
                      {JSON.stringify(ev.event, null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-semibold text-slate-200">
                Self-Contained Sethu Proof Bundle
              </div>
              <pre className="rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-teal-200 max-h-[34rem] overflow-auto">
                {JSON.stringify(proofData.proofBundle, null, 2)}
              </pre>
            </div>
          </div>
        ) : (
          <div className="text-xs text-slate-500 py-6 text-center">Select a sample to inspect its chain proof.</div>
        )}
      </div>

      {/* Team DIDs & Schema */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Blocks className="h-4 w-4 text-teal-400" />
            TRACEWELL Organization & Custody DIDs
          </h3>
          <div className="space-y-2">
            {Object.values(teamDids).map((d) => (
              <div
                key={d.did}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-white">{d.name}</span>
                    <span className="rounded bg-teal-500/15 px-1.5 py-0.5 font-mono text-[10px] text-teal-300">
                      {d.role.toUpperCase()}
                    </span>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 mt-0.5">{d.did}</div>
                </div>
                <button
                  onClick={() => handleResolveDid(d.did)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:border-teal-500/50 hover:text-teal-300 transition"
                >
                  <Search className="h-3 w-3" />
                  Resolve
                </button>
              </div>
            ))}
          </div>

          {didResolution && (
            <div className="space-y-1.5 pt-2">
              <div className="text-xs font-mono text-teal-300">W3C DID Resolution: {didInput}</div>
              <pre className="rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-300 max-h-60 overflow-auto">
                {JSON.stringify(didResolution, null, 2)}
              </pre>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <FileCode2 className="h-4 w-4 text-teal-400" />
            Active Sethu Credential Schema (`tracewell-sample-lifecycle-v1`)
          </h3>
          <pre className="rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-[11px] text-slate-300 max-h-[28rem] overflow-auto">
            {JSON.stringify(schemaDocument, null, 2)}
          </pre>
        </div>
      </div>
    </div>
  );
};
