import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileBadge2,
  Fingerprint,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Thermometer,
  XCircle,
} from 'lucide-react';
import type {
  GuardCheckItem,
  Milestone,
  SamplePolicy,
  SampleTwin,
  StageMeta,
  VerificationReport,
} from '../types';
import { api } from '../api';

interface SampleDetailPanelProps {
  sample: SampleTwin;
  stages: StageMeta[];
  policies: Record<string, SamplePolicy>;
  onSampleUpdated: (sample: SampleTwin) => void;
  onOpenVerifierWithMilestone: (milestone: Milestone) => void;
  onOpenProofExplorer: (sampleId: string) => void;
}

export const SampleDetailPanel: React.FC<SampleDetailPanelProps> = ({
  sample,
  stages,
  policies,
  onSampleUpdated,
  onOpenVerifierWithMilestone,
  onOpenProofExplorer,
}) => {
  const [qrData, setQrData] = useState<{
    labelQrDataUrl: string;
    vcQrDataUrl: string | null;
    labelPayload: string;
  } | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);

  // Handoff Scanner Form state
  const nextStage = sample.next_stage;
  const [scannedCode, setScannedCode] = useState(sample.sample_code);
  const [scannedChecksum, setScannedChecksum] = useState(sample.barcode_checksum);
  const [scannedContainer, setScannedContainer] = useState(sample.container_type);
  const [temperatureC, setTemperatureC] = useState(
    sample.last_temp_c !== null ? String(sample.last_temp_c) : String(sample.min_temp_c)
  );
  const [sealIntact, setSealIntact] = useState(true);
  const [notes, setNotes] = useState('');
  const [testResultSummary, setTestResultSummary] = useState('');
  const [autoQuarantine, setAutoQuarantine] = useState(true);
  const [transitioning, setTransitioning] = useState(false);
  const [lastEvaluation, setLastEvaluation] = useState<{
    allowed: boolean;
    checks: GuardCheckItem[];
    blockedReason: string | null;
    chainAction?: string;
  } | null>(null);

  // Quarantine action state
  const [qaNote, setQaNote] = useState('');
  const [qaLoading, setQaLoading] = useState(false);

  // Inline VC verification state
  const [verifyingCredId, setVerifyingCredId] = useState<string | null>(null);
  const [inlineVerifyReport, setInlineVerifyReport] = useState<{
    credId: string;
    report: VerificationReport;
  } | null>(null);

  useEffect(() => {
    setScannedCode(sample.sample_code);
    setScannedChecksum(sample.barcode_checksum);
    setScannedContainer(sample.container_type);
    setTemperatureC(
      sample.last_temp_c !== null ? String(sample.last_temp_c) : String(sample.min_temp_c)
    );
    setSealIntact(true);
    setNotes('');
    setTestResultSummary('');
    setLastEvaluation(null);
    setInlineVerifyReport(null);

    api
      .getSampleQr(sample.id)
      .then((res) => setQrData(res))
      .catch(() => setQrData(null));
  }, [sample.id, sample.sample_code, sample.barcode_checksum, sample.container_type, sample.current_stage]);

  const policyList = Object.values(policies);

  const simulateError = (kind: 'MISLABEL' | 'MIXUP' | 'TEMP' | 'SEAL' | 'RESET') => {
    setScannedCode(sample.sample_code);
    setScannedChecksum(sample.barcode_checksum);
    setScannedContainer(sample.container_type);
    setTemperatureC(
      sample.last_temp_c !== null ? String(sample.last_temp_c) : String(((sample.min_temp_c + sample.max_temp_c) / 2).toFixed(1))
    );
    setSealIntact(true);

    if (kind === 'MISLABEL') {
      setScannedCode(`${sample.sample_code}-WRONG`);
      setScannedChecksum('DEAD00');
      setNotes('Simulated mislabeled barcode scan at station.');
    } else if (kind === 'MIXUP') {
      const other = policyList.find((p) => p.defaultContainer !== sample.container_type);
      setScannedContainer(other ? other.defaultContainer : 'UNKNOWN_TUBE');
      setNotes('Simulated physical container mix-up detected at scanner.');
    } else if (kind === 'TEMP') {
      setTemperatureC(String((sample.max_temp_c + 12.5).toFixed(1)));
      setNotes('Simulated cold-chain thermal excursion probe reading.');
    } else if (kind === 'SEAL') {
      setSealIntact(false);
      setNotes('Simulated broken tamper-evident seal.');
    } else {
      setNotes('');
    }
  };

  const handleTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nextStage) return;
    setTransitioning(true);
    try {
      const res = await api.transitionSample(sample.id, {
        target_stage: nextStage.stage,
        scanned_code: scannedCode,
        scanned_checksum: scannedChecksum,
        scanned_container: scannedContainer,
        temperature_c: Number(temperatureC),
        seal_intact: sealIntact,
        notes,
        test_result_summary: testResultSummary,
        auto_quarantine_on_fail: autoQuarantine,
        is_simulated_telemetry: true,
      });
      setLastEvaluation({
        allowed: res.allowed,
        checks: res.evaluation.checks,
        blockedReason: res.evaluation.blockedReason,
        chainAction: res.chainAction,
      });
      if (res.sample) {
        onSampleUpdated(res.sample);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Transition failed');
    } finally {
      setTransitioning(false);
    }
  };

  const handleQuarantineAction = async (action: 'REINSTATE' | 'REVOKE') => {
    setQaLoading(true);
    try {
      const res = await api.quarantineAction(
        sample.id,
        action,
        qaNote ||
          (action === 'REINSTATE'
            ? 'QA audit verified sample integrity; Sethu credential reinstated.'
            : 'Sample rejected by QA; Sethu credential permanently revoked.')
      );
      onSampleUpdated(res.sample);
      setQaNote('');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setQaLoading(false);
    }
  };

  const handleInlineVerify = async (milestone: Milestone) => {
    if (!milestone.credential_token || !milestone.credential_id) return;
    setVerifyingCredId(milestone.credential_id);
    try {
      const { report } = await api.verifyCredential({ credential: milestone.credential_token });
      setInlineVerifyReport({ credId: milestone.credential_id, report });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Verify failed');
    } finally {
      setVerifyingCredId(null);
    }
  };

  const currentStageIndex = stages.findIndex((s) => s.stage === sample.current_stage);

  return (
    <div className="space-y-5">
      {/* Header Identity Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-xl font-bold tracking-tight text-white">
                {sample.sample_code}
              </span>
              <span className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-xs text-slate-300">
                CHK: {sample.barcode_checksum}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  sample.status === 'ACTIVE'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : sample.status === 'QUARANTINED'
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                }`}
              >
                {sample.status === 'ACTIVE' ? (
                  <ShieldCheck className="h-3.5 w-3.5" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5" />
                )}
                {sample.status}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
              <span>
                Category: <strong className="text-slate-200">{sample.policy?.label || sample.sample_category}</strong>
              </span>
              <span>
                Container: <code className="text-teal-300">{sample.container_type}</code>
              </span>
              <span>
                Subject Ref: <code className="text-slate-200">{sample.subject_ref}</code>
              </span>
              <span>
                Origin: <strong className="text-slate-200">{sample.collection_site}</strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-500 pt-1">
              <span>Asset: {sample.asset_id}</span>
              <span>Owner DID: {sample.current_owner_did.slice(0, 28)}...</span>
              <span>
                Window: {sample.min_temp_c}°C to {sample.max_temp_c}°C (≤{sample.max_transit_hours}h)
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {qrData && (
              <button
                onClick={() => setShowQrModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 hover:border-teal-500/50 hover:text-teal-300 transition"
              >
                <QrCode className="h-4 w-4 text-teal-400" />
                Twin QR Label
              </button>
            )}
            <button
              onClick={() => onOpenProofExplorer(sample.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500/50 hover:text-indigo-300 transition"
            >
              <Fingerprint className="h-4 w-4 text-indigo-400" />
              Chain Proof Bundle
            </button>
          </div>
        </div>

        {/* 5-Stage Lifecycle Pipeline */}
        <div className="mt-5 pt-5 border-t border-slate-800/80">
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            {stages.map((st, idx) => {
              const done = idx <= currentStageIndex;
              const isCurrent = idx === currentStageIndex;
              const ms = sample.milestones?.find((m) => m.stage === st.stage);
              return (
                <div
                  key={st.stage}
                  className={`rounded-xl border p-2.5 transition ${
                    isCurrent
                      ? sample.status === 'QUARANTINED'
                        ? 'border-amber-500/50 bg-amber-500/10'
                        : sample.status === 'REVOKED'
                        ? 'border-rose-500/50 bg-rose-500/10'
                        : 'border-teal-500/50 bg-teal-500/10'
                      : done
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-slate-800 bg-slate-950/50 opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider">
                    <span className={done ? 'text-teal-300' : 'text-slate-500'}>
                      0{idx + 1} · {st.actor.orgCode}
                    </span>
                    {done && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                  </div>
                  <div className="mt-1 text-xs font-semibold text-slate-100 leading-tight">{st.label}</div>
                  <div className="mt-1 text-[10px] font-mono text-slate-400">
                    {ms ? `${ms.temperature_c}°C · ${ms.credential_status}` : 'Pending'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {sample.test_result_summary && (
          <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>
              <strong>Certified Result:</strong> {sample.test_result_summary}
            </span>
          </div>
        )}
      </div>

      {/* Quarantine Resolution Console */}
      {sample.status === 'QUARANTINED' && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5 space-y-3">
          <div className="flex items-start gap-3">
            <AlertOctagon className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-amber-200">
                Sample Quarantined — Automated Guardrail Suspended Sethu Credential
              </h3>
              <p className="text-xs text-amber-200/80 mt-0.5">
                Progression is locked on-chain and locally. QA officer must inspect the physical sample and either
                reinstate the credential on Sethu or permanently revoke & discard.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <input
              type="text"
              placeholder="QA inspection / resolution note..."
              value={qaNote}
              onChange={(e) => setQaNote(e.target.value)}
              className="flex-1 min-w-[220px] rounded-lg border border-amber-500/30 bg-slate-950/90 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
            />
            <button
              disabled={qaLoading}
              onClick={() => handleQuarantineAction('REINSTATE')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
            >
              {qaLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Clear & Reinstate on Sethu
            </button>
            <button
              disabled={qaLoading}
              onClick={() => handleQuarantineAction('REVOKE')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50 transition"
            >
              <XCircle className="h-3.5 w-3.5" />
              Discard & Revoke Permanently
            </button>
          </div>
        </div>
      )}

      {/* Automated Gatekeeper Handoff Scanner */}
      {nextStage && sample.status === 'ACTIVE' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-teal-400" />
                Automated Gatekeeper Check & Custody Handoff
              </h3>
              <p className="text-xs text-slate-400">
                Next step: <strong className="text-teal-300">{nextStage.label}</strong> ({nextStage.actor.name})
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 mr-1">Test Guardrails:</span>
              <button
                type="button"
                onClick={() => simulateError('MISLABEL')}
                className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 transition"
              >
                Mislabel
              </button>
              <button
                type="button"
                onClick={() => simulateError('MIXUP')}
                className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 transition"
              >
                Mix-Up Tube
              </button>
              <button
                type="button"
                onClick={() => simulateError('TEMP')}
                className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20 transition"
              >
                Temp Excursion
              </button>
              <button
                type="button"
                onClick={() => simulateError('SEAL')}
                className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20 transition"
              >
                Broken Seal
              </button>
              <button
                type="button"
                onClick={() => simulateError('RESET')}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 transition"
              >
                Reset Valid
              </button>
            </div>
          </div>

          <form onSubmit={handleTransition} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">Scanned Barcode</label>
                <input
                  type="text"
                  required
                  value={scannedCode}
                  onChange={(e) => setScannedCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white focus:border-teal-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">Scanned Checksum</label>
                <input
                  type="text"
                  value={scannedChecksum}
                  onChange={(e) => setScannedChecksum(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white focus:border-teal-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">Scanned Container</label>
                <select
                  value={scannedContainer}
                  onChange={(e) => setScannedContainer(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white focus:border-teal-500 focus:outline-none"
                >
                  {policyList.map((p) => (
                    <option key={p.defaultContainer} value={p.defaultContainer}>
                      {p.defaultContainer}
                    </option>
                  ))}
                  <option value="UNKNOWN_TUBE">UNKNOWN_TUBE</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Probe Temp (°C) [{sample.min_temp_c}..{sample.max_temp_c}]
                </label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={temperatureC}
                  onChange={(e) => setTemperatureC(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white focus:border-teal-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">Station Notes</label>
                <input
                  type="text"
                  placeholder="Optional handling / custody note..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-teal-500 focus:outline-none"
                />
              </div>
              {nextStage.stage === 'COMPLETED' && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Certified Test Result Summary
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Negative / Within Normal Range — Released"
                    value={testResultSummary}
                    onChange={(e) => setTestResultSummary(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-teal-500 focus:outline-none"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sealIntact}
                    onChange={(e) => setSealIntact(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-950 text-teal-500"
                  />
                  Tamper-Evident Seal Intact
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoQuarantine}
                    onChange={(e) => setAutoQuarantine(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-950 text-amber-500"
                  />
                  Auto-Suspend Sethu VC on Violation
                </label>
              </div>

              <button
                type="submit"
                disabled={transitioning}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-50 transition"
              >
                {transitioning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowRight className="h-4 w-4" />
                )}
                {transitioning
                  ? 'Running Checks & Writing Sethu...'
                  : `Verify & Advance to ${nextStage.label}`}
              </button>
            </div>
          </form>

          {lastEvaluation && (
            <div
              className={`rounded-xl border p-4 space-y-2.5 ${
                lastEvaluation.allowed
                  ? 'border-emerald-500/40 bg-emerald-500/10'
                  : 'border-rose-500/40 bg-rose-500/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-semibold ${
                    lastEvaluation.allowed ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {lastEvaluation.allowed
                    ? 'ALL 9 GUARDRAIL CHECKS PASSED — Custody Transferred & Sethu VC Issued'
                    : 'TRANSITION BLOCKED BY AUTOMATED GUARDRAIL'}
                </span>
                {lastEvaluation.chainAction && (
                  <span className="font-mono text-[11px] rounded bg-slate-950/80 px-2 py-0.5 text-amber-300">
                    {lastEvaluation.chainAction}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                {lastEvaluation.checks.map((c) => (
                  <div
                    key={c.code}
                    className="flex items-start gap-2 rounded-lg bg-slate-950/60 px-2.5 py-1.5 text-[11px]"
                  >
                    {c.passed ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-medium text-slate-200">{c.name}</div>
                      <div className="text-slate-400">{c.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Verifiable Milestones & Sethu Credentials Timeline */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <FileBadge2 className="h-4 w-4 text-teal-400" />
            Verifiable Milestones & Sethu Credentials ({sample.milestones?.length || 0})
          </h3>
          <span className="text-[11px] font-mono text-slate-500">
            Schema: tracewell-sample-lifecycle-v1 (vc+sd-jwt)
          </span>
        </div>

        <div className="space-y-3">
          {(sample.milestones || []).map((m) => (
            <div
              key={m.id}
              className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-teal-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-teal-300">
                    {m.stage}
                  </span>
                  <span className="text-xs font-medium text-white">{m.organisation_code}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      m.credential_status === 'ACTIVE'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : m.credential_status === 'SUSPENDED'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    VC: {m.credential_status}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-400 flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <Thermometer className="h-3 w-3 text-sky-400" />
                    {m.temperature_c}°C
                  </span>
                  <span>{new Date(m.recorded_at).toLocaleString()}</span>
                </span>
              </div>

              {m.notes && <p className="text-xs text-slate-300">{m.notes}</p>}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px] font-mono text-slate-500">
                <div className="truncate">Issuer: {m.actor_did}</div>
                <div className="truncate">Credential: {m.credential_id}</div>
                <div className="truncate">Chain Tx: {m.chain_event_hash}</div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  onClick={() => handleInlineVerify(m)}
                  disabled={verifyingCredId === m.credential_id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 transition"
                >
                  {verifyingCredId === m.credential_id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-3 w-3 text-emerald-400" />
                  )}
                  Verify on Sethu
                </button>
                <button
                  onClick={() => onOpenVerifierWithMilestone(m)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-teal-500/50 hover:text-teal-300 transition"
                >
                  <ExternalLink className="h-3 w-3 text-teal-400" />
                  Selective Disclosure (SD-JWT)
                </button>
              </div>

              {inlineVerifyReport && inlineVerifyReport.credId === m.credential_id && (
                <div
                  className={`mt-2 rounded-lg border p-3 text-xs ${
                    inlineVerifyReport.report.valid
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  }`}
                >
                  <div className="font-semibold mb-1.5">
                    Sethu Live Verifier: {inlineVerifyReport.report.valid ? 'VALID' : 'FAILED'} (
                    {inlineVerifyReport.report.format})
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {inlineVerifyReport.report.checks.map((ck) => (
                      <div
                        key={ck.name}
                        className="flex items-center gap-1.5 rounded bg-slate-950/60 px-2 py-1 text-[11px]"
                      >
                        {ck.passed ? (
                          <CheckCircle2 className="h-3 w-3 text-emerald-400 shrink-0" />
                        ) : (
                          <XCircle className="h-3 w-3 text-rose-400 shrink-0" />
                        )}
                        <span className="truncate font-mono">{ck.name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* QR Code Label Modal */}
      {showQrModal && qrData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-white">TRACEWELL Digital Twin Label</h3>
                <p className="text-xs text-slate-400 font-mono">
                  {sample.sample_code} · CHK {sample.barcode_checksum}
                </p>
              </div>
              <button
                onClick={() => setShowQrModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800"
              >
                <XCircle className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-800 bg-white p-4 text-center">
                <img src={qrData.labelQrDataUrl} alt="Twin Label QR" className="mx-auto w-44 h-44" />
                <div className="mt-2 font-mono text-xs font-bold text-slate-900">{sample.sample_code}</div>
                <div className="text-[10px] text-slate-600">{sample.container_type}</div>
              </div>
              {qrData.vcQrDataUrl && (
                <div className="rounded-xl border border-slate-800 bg-white p-4 text-center">
                  <img src={qrData.vcQrDataUrl} alt="SD-JWT VC QR" className="mx-auto w-44 h-44" />
                  <div className="mt-2 font-mono text-xs font-bold text-slate-900">Latest Sethu VC</div>
                  <div className="text-[10px] text-slate-600 truncate">
                    {sample.latest_credential_id}
                  </div>
                </div>
              )}
            </div>
            <pre className="rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-300 overflow-x-auto">
              {qrData.labelPayload}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
