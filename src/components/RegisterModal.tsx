import React, { useState } from 'react';
import { X, ShieldCheck, AlertTriangle, Loader2, Sparkles } from 'lucide-react';
import type { GuardCheckItem, SamplePolicy, SampleTwin } from '../types';
import { api } from '../api';

interface RegisterModalProps {
  policies: Record<string, SamplePolicy>;
  onClose: () => void;
  onCreated: (sample: SampleTwin) => void;
}

export const RegisterModal: React.FC<RegisterModalProps> = ({ policies, onClose, onCreated }) => {
  const policyList = Object.values(policies);
  const [sampleCode, setSampleCode] = useState(
    () => `TW-SMP-${Math.random().toString(16).slice(2, 6).toUpperCase()}`
  );
  const [sampleCategory, setSampleCategory] = useState('WHOLE_BLOOD');
  const selectedPolicy = policies[sampleCategory] || policyList[0];
  const [containerType, setContainerType] = useState(selectedPolicy?.defaultContainer || 'EDTA_VACUTAINER');
  const [subjectRef, setSubjectRef] = useState('PAT-ANON-4091');
  const [collectionSite, setCollectionSite] = useState('Clinical Intake Bay A');
  const [initialTempC, setInitialTempC] = useState('4.2');
  const [notes, setNotes] = useState('Initial sample draw; tamper-evident barcode seal applied.');
  const [isSimulated, setIsSimulated] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedChecks, setFailedChecks] = useState<GuardCheckItem[] | null>(null);

  const handleCategoryChange = (cat: string) => {
    setSampleCategory(cat);
    const p = policies[cat];
    if (p) {
      setContainerType(p.defaultContainer);
      const midTemp = ((p.minTempC + p.maxTempC) / 2).toFixed(1);
      setInitialTempC(midTemp);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFailedChecks(null);
    try {
      const res = await api.registerSample({
        sample_code: sampleCode,
        sample_category: sampleCategory,
        container_type: containerType,
        subject_ref: subjectRef,
        collection_site: collectionSite,
        initial_temp_c: Number(initialTempC),
        notes,
        is_simulated_telemetry: isSimulated,
      });
      if (res.error) {
        setError(res.error);
        setFailedChecks(res.checks || null);
      } else if (res.sample) {
        onCreated(res.sample);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mint sample digital twin');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/15 text-teal-400">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">Register Sample Digital Twin</h2>
              <p className="text-xs text-slate-400">
                Mints on-chain Sethu Asset + issues Collection SD-JWT Credential
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Sample Barcode ID</label>
              <input
                type="text"
                required
                value={sampleCode}
                onChange={(e) => setSampleCode(e.target.value.toUpperCase())}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Sample Category</label>
              <select
                value={sampleCategory}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              >
                {policyList.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedPolicy && (
            <div className="rounded-xl border border-teal-500/20 bg-teal-500/5 px-4 py-3 text-xs text-teal-200 flex flex-wrap items-center justify-between gap-2">
              <span>
                Policy: <strong>{selectedPolicy.containerLabel}</strong>
              </span>
              <span className="font-mono text-teal-300">
                {selectedPolicy.minTempC}°C to {selectedPolicy.maxTempC}°C · Max {selectedPolicy.maxTransitHours}h
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Container Type</label>
              <select
                value={containerType}
                onChange={(e) => setContainerType(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-teal-500 focus:outline-none"
              >
                {policyList.map((p) => (
                  <option key={p.defaultContainer} value={p.defaultContainer}>
                    {p.defaultContainer} ({p.label})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Initial Temperature (°C)</label>
              <input
                type="number"
                step="0.1"
                required
                value={initialTempC}
                onChange={(e) => setInitialTempC(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Pseudonymous Subject / Batch Ref
              </label>
              <input
                type="text"
                required
                value={subjectRef}
                onChange={(e) => setSubjectRef(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Collection Site</label>
              <input
                type="text"
                required
                value={collectionSite}
                onChange={(e) => setCollectionSite(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Collection Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={isSimulated}
              onChange={(e) => setIsSimulated(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950 text-teal-500 focus:ring-teal-500"
            />
            Mark telemetry as simulated sensor reading (`is_simulated_telemetry` claim)
          </label>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 space-y-2">
              <div className="flex items-start gap-2 font-medium">
                <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {failedChecks && (
                <div className="space-y-1 pl-6">
                  {failedChecks.map((c) => (
                    <div key={c.code} className="flex items-center gap-2">
                      <span className={c.passed ? 'text-emerald-400' : 'text-rose-400'}>
                        {c.passed ? 'PASS' : 'FAIL'}
                      </span>
                      <span className="text-slate-300">{c.detail}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-50 transition"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              {submitting ? 'Minting on Sethu Chain...' : 'Mint Digital Twin on Sethu'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
