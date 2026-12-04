import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, KeyRound, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import type { Milestone, SampleTwin, VerificationReport } from '../types';
import { api } from '../api';

const DISCLOSABLE_FIELDS = [
  { key: 'sample_category', label: 'Sample Category' },
  { key: 'milestone_type', label: 'Milestone Type' },
  { key: 'lifecycle_stage', label: 'Lifecycle Stage' },
  { key: 'organisation_code', label: 'Organisation Code' },
  { key: 'evidence_hash', label: 'Evidence SHA-256 Hash' },
  { key: 'recorded_at', label: 'Recorded Timestamp' },
];

interface VerifierTabProps {
  samples: SampleTwin[];
  preselectedMilestone: Milestone | null;
  auditorDid: string;
}

export const VerifierTab: React.FC<VerifierTabProps> = ({
  samples,
  preselectedMilestone,
  auditorDid,
}) => {
  const [selectedCredId, setSelectedCredId] = useState<string>('');
  const [selectedDisclose, setSelectedDisclose] = useState<string[]>([
    'milestone_type',
    'lifecycle_stage',
    'recorded_at',
  ]);
  const [audience, setAudience] = useState(auditorDid || 'did:sethu:a07e3947e02680ab4e26a7809d2a36a0');
  const [nonce, setNonce] = useState(() => `chk-${Math.random().toString(16).slice(2, 10)}`);
  const [generating, setGenerating] = useState(false);
  const [presentationToken, setPresentationToken] = useState('');
  const [tokenInput, setTokenInput] = useState('');
  const [verifyNonce, setVerifyNonce] = useState('');
  const [verifyAudience, setVerifyAudience] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [report, setReport] = useState<VerificationReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Collect all known credentials from hydrated or listed samples
  const [allCredentials, setAllCredentials] = useState<
    Array<{ sampleCode: string; stage: string; org: string; credentialId: string; status: string }>
  >([]);

  useEffect(() => {
    let active = true;
    Promise.all(samples.map((s) => api.getSample(s.id)))
      .then((results) => {
        if (!active) return;
        const list: Array<{
          sampleCode: string;
          stage: string;
          org: string;
          credentialId: string;
          status: string;
        }> = [];
        for (const r of results) {
          for (const m of r.sample.milestones || []) {
            if (m.credential_id) {
              list.push({
                sampleCode: r.sample.sample_code,
                stage: m.stage,
                org: m.organisation_code,
                credentialId: m.credential_id,
                status: m.credential_status,
              });
            }
          }
        }
        setAllCredentials(list);
        if (!selectedCredId && !preselectedMilestone && list.length > 0) {
          setSelectedCredId(list[0].credentialId);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [samples]);

  useEffect(() => {
    if (preselectedMilestone?.credential_id) {
      setSelectedCredId(preselectedMilestone.credential_id);
    }
  }, [preselectedMilestone]);

  const toggleField = (field: string) => {
    setSelectedDisclose((prev) =>
      prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]
    );
  };

  const handleGeneratePresentation = async () => {
    if (!selectedCredId) return;
    setGenerating(true);
    setError(null);
    setReport(null);
    try {
      const freshNonce = `tw-${Math.random().toString(16).slice(2, 10)}`;
      setNonce(freshNonce);
      const res = await api.createPresentation(selectedCredId, {
        disclose: selectedDisclose,
        audience,
        nonce: freshNonce,
      });
      setPresentationToken(res.presentation);
      setTokenInput(res.presentation);
      setVerifyNonce(res.nonce);
      setVerifyAudience(res.audience);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create SD-JWT presentation');
    } finally {
      setGenerating(false);
    }
  };

  const handleVerify = async () => {
    if (!tokenInput.trim()) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await api.verifyCredential({
        credential: tokenInput.trim(),
        nonce: verifyNonce.trim() || undefined,
        audience: verifyAudience.trim() || undefined,
      });
      setReport(res.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification request failed');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Left: Selective Disclosure Builder */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-teal-400" />
            Selective Disclosure Presentation (SD-JWT + Key Binding)
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Custodian wallet issues a zero-leakage presentation revealing only selected milestone claims to an
            auditor without exposing hidden attributes.
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Select Held Sethu Credential
          </label>
          <select
            value={selectedCredId}
            onChange={(e) => setSelectedCredId(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-teal-500 focus:outline-none"
          >
            {allCredentials.map((c) => (
              <option key={c.credentialId} value={c.credentialId}>
                {c.sampleCode} · {c.stage} ({c.org}) [{c.status}] — {c.credentialId.slice(0, 24)}...
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-2">
            Claims to Disclose (`x-sethu-disclosable`)
          </label>
          <div className="grid grid-cols-2 gap-2">
            {DISCLOSABLE_FIELDS.map((f) => {
              const checked = selectedDisclose.includes(f.key);
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => toggleField(f.key)}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs transition ${
                    checked
                      ? 'border-teal-500/50 bg-teal-500/10 text-teal-200'
                      : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <span>{f.label}</span>
                  <span className="font-mono text-[10px]">{checked ? 'REVEAL' : 'HIDDEN'}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Verifier Audience DID</label>
            <input
              type="text"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white focus:border-teal-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Challenge Nonce</label>
            <input
              type="text"
              value={nonce}
              onChange={(e) => setNonce(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white focus:border-teal-500 focus:outline-none"
            />
          </div>
        </div>

        <button
          onClick={handleGeneratePresentation}
          disabled={generating || !selectedCredId}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-50 transition"
        >
          {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
          {generating ? 'Signing Key-Binding Presentation...' : 'Create Selective Disclosure Presentation'}
        </button>

        {presentationToken && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-teal-300">
              Generated SD-JWT Presentation (`vc+sd-jwt` + KB-JWT)
            </div>
            <textarea
              readOnly
              rows={4}
              value={presentationToken}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-300"
            />
          </div>
        )}
      </div>

      {/* Right: Independent Sethu Verifier */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Live Sethu Verifier (`POST /v1/verify`)
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Cryptographically checks signature, issuer DID, chain approval, schema hash, expiry, revocation,
            suspension bitstrings, and holder key-binding.
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Credential or Presentation Token (`vc+jwt`, `vc+sd-jwt`, `vp+jwt`)
          </label>
          <textarea
            rows={4}
            placeholder="Paste a compact VC-JWT / SD-JWT / VP-JWT or generate one on the left..."
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-[11px] text-white focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Expected Nonce (optional)
            </label>
            <input
              type="text"
              value={verifyNonce}
              onChange={(e) => setVerifyNonce(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Expected Audience (optional)
            </label>
            <input
              type="text"
              value={verifyAudience}
              onChange={(e) => setVerifyAudience(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        <button
          onClick={handleVerify}
          disabled={verifying || !tokenInput.trim()}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
        >
          {verifying ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
          {verifying ? 'Verifying Against Sethu Chain...' : 'Verify Against Sethu Chain'}
        </button>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {report && (
          <div
            className={`rounded-xl border p-4 space-y-3 ${
              report.valid
                ? 'border-emerald-500/40 bg-emerald-500/10'
                : 'border-rose-500/40 bg-rose-500/10'
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className={`text-sm font-bold ${
                  report.valid ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {report.valid ? 'VERIFIED VALID' : 'VERIFICATION FAILED'}
              </span>
              <span className="font-mono text-xs text-slate-300">{report.format || 'unknown'}</span>
            </div>

            <div className="space-y-1.5">
              {report.checks.map((c) => (
                <div
                  key={c.name}
                  className="flex items-start gap-2 rounded-lg bg-slate-950/70 px-3 py-2 text-xs"
                >
                  {c.passed ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-slate-200">{c.name}</div>
                    <div className="text-slate-400 break-words">{c.detail}</div>
                  </div>
                </div>
              ))}
            </div>

            {report.claims && (
              <div>
                <div className="text-[11px] font-medium text-slate-300 mb-1">
                  Verified Disclosed Claims (`credentialSubject`)
                </div>
                <pre className="rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-teal-200 overflow-x-auto">
                  {JSON.stringify(report.claims, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
