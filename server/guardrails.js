import crypto from 'node:crypto';
import { TEAM_DIDS, sethuClient } from './sethu.js';

export const SAMPLE_POLICIES = {
  WHOLE_BLOOD: {
    code: 'WHOLE_BLOOD',
    label: 'Whole Blood (Clinical)',
    defaultContainer: 'EDTA_VACUTAINER',
    containerLabel: 'Lavender-Top EDTA Vacutainer',
    minTempC: 2,
    maxTempC: 8,
    maxTransitHours: 24,
  },
  SERUM_PLASMA: {
    code: 'SERUM_PLASMA',
    label: 'Serum / Plasma',
    defaultContainer: 'SST_GEL_TUBE',
    containerLabel: 'Gold-Top SST Gel Tube',
    minTempC: 2,
    maxTempC: 8,
    maxTransitHours: 48,
  },
  BIOPSY_TISSUE: {
    code: 'BIOPSY_TISSUE',
    label: 'Cryo Biopsy Tissue',
    defaultContainer: 'CRYO_VIAL_2ML',
    containerLabel: '2mL Cryogenic Vial',
    minTempC: -80,
    maxTempC: -20,
    maxTransitHours: 72,
  },
  URINE_CULTURE: {
    code: 'URINE_CULTURE',
    label: 'Urine Microbiology',
    defaultContainer: 'STERILE_BORIC_CUP',
    containerLabel: 'Sterile Boric Acid Cup',
    minTempC: 2,
    maxTempC: 8,
    maxTransitHours: 24,
  },
  WATER_MICROBIO: {
    code: 'WATER_MICROBIO',
    label: 'Environmental Water Sample',
    defaultContainer: 'AMBER_GLASS_500ML',
    containerLabel: '500mL Amber Borosilicate Bottle',
    minTempC: 1,
    maxTempC: 6,
    maxTransitHours: 12,
  },
  PHARMA_BATCH: {
    code: 'PHARMA_BATCH',
    label: 'Pharma Stability Lot',
    defaultContainer: 'HDPE_TAMPER_SEAL',
    containerLabel: 'HDPE Tamper-Evident Bottle',
    minTempC: 15,
    maxTempC: 25,
    maxTransitHours: 96,
  },
};

export const LIFECYCLE_STAGES = [
  {
    stage: 'COLLECTED',
    milestoneType: 'COLLECTION',
    label: 'Collection & Twin Minting',
    actor: TEAM_DIDS.COLL_DEPT,
    nextStage: 'IN_TRANSIT',
  },
  {
    stage: 'IN_TRANSIT',
    milestoneType: 'TRANSPORT_DISPATCH',
    label: 'Cold-Chain Transit',
    actor: TEAM_DIDS.TRANS_ORG,
    nextStage: 'LAB_RECEIVED',
  },
  {
    stage: 'LAB_RECEIVED',
    milestoneType: 'LAB_INTAKE',
    label: 'Lab Intake & Prep',
    actor: TEAM_DIDS.LAB_B,
    nextStage: 'TESTING',
  },
  {
    stage: 'TESTING',
    milestoneType: 'TESTING_STARTED',
    label: 'Analytical Testing',
    actor: TEAM_DIDS.TEST_DEPT,
    nextStage: 'COMPLETED',
  },
  {
    stage: 'COMPLETED',
    milestoneType: 'TEST_RESULT_CERTIFIED',
    label: 'Certified & Released',
    actor: TEAM_DIDS.TEST_DEPT,
    nextStage: null,
  },
];

export function getStageMeta(stage) {
  return LIFECYCLE_STAGES.find((s) => s.stage === stage) || null;
}

export function computeBarcodeChecksum(sampleCode) {
  return crypto
    .createHash('sha256')
    .update(`TRACEWELL:${sampleCode.trim().toUpperCase()}`)
    .digest('hex')
    .slice(0, 6)
    .toUpperCase();
}

export async function evaluateTransitionGuardrails({
  sample,
  latestMilestone,
  targetStage,
  scannedCode,
  scannedChecksum,
  scannedContainer,
  temperatureC,
  sealIntact,
  elapsedHoursOverride,
  verifyChain = true,
}) {
  const checks = [];
  const currentMeta = getStageMeta(sample.current_stage);
  const targetMeta = getStageMeta(targetStage);

  // 1. Sample active status check
  const notQuarantined = sample.status === 'ACTIVE';
  checks.push({
    code: 'SAMPLE_NOT_QUARANTINED',
    name: 'Sample Active & Unblocked',
    passed: notQuarantined,
    detail: notQuarantined
      ? 'Sample twin is ACTIVE and cleared for custody progression.'
      : `Sample is currently ${sample.status}; progression blocked until resolved.`,
  });

  // 2. Anti-mislabeling: Barcode & checksum verification
  const normalizedInput = String(scannedCode || '').trim().toUpperCase();
  const expectedCode = sample.sample_code.toUpperCase();
  const codeMatches = normalizedInput === expectedCode;
  const checksumOk =
    !scannedChecksum ||
    String(scannedChecksum).trim().toUpperCase() === sample.barcode_checksum.toUpperCase();
  const labelOk = codeMatches && checksumOk;
  checks.push({
    code: 'LABEL_BARCODE_MATCH',
    name: 'Anti-Mislabeling Barcode Check',
    passed: labelOk,
    detail: labelOk
      ? `Scanned barcode ${normalizedInput} (checksum ${sample.barcode_checksum}) matches digital twin.`
      : `Mislabeling detected! Scanned "${normalizedInput || 'EMPTY'}"${
          scannedChecksum ? ` [${scannedChecksum}]` : ''
        } != expected "${expectedCode}" [${sample.barcode_checksum}].`,
  });

  // 3. Anti-mix-up: Physical container match
  const containerOk =
    String(scannedContainer || '').trim().toUpperCase() === sample.container_type.toUpperCase();
  checks.push({
    code: 'CONTAINER_TYPE_MATCH',
    name: 'Physical Container Match',
    passed: containerOk,
    detail: containerOk
      ? `Verified container ${sample.container_type}.`
      : `Container mismatch! Scanned "${scannedContainer || 'NONE'}" instead of expected "${sample.container_type}".`,
  });

  // 4. Lifecycle stage sequence integrity
  const sequenceOk = Boolean(currentMeta && targetMeta && currentMeta.nextStage === targetStage);
  checks.push({
    code: 'CUSTODY_SEQUENCE_ORDER',
    name: 'Lifecycle Stage Sequence',
    passed: sequenceOk,
    detail: sequenceOk
      ? `Valid transition ${sample.current_stage} -> ${targetStage}.`
      : `Invalid stage jump: cannot transition from ${sample.current_stage} to ${targetStage} (expected next: ${
          currentMeta?.nextStage || 'NONE'
        }).`,
  });

  // 5. On-chain Sethu asset custody verification
  let chainCustodyOk = false;
  let chainDetail = 'Skipped chain check';
  if (verifyChain) {
    try {
      const chainAsset = await sethuClient.getAsset(sample.asset_id);
      chainCustodyOk = chainAsset.current_owner_id === sample.current_owner_did;
      chainDetail = chainCustodyOk
        ? `Sethu chain confirms current owner ${chainAsset.current_owner_id} (${sample.current_org_code}).`
        : `On-chain owner mismatch! Chain=${chainAsset.current_owner_id} vs Twin=${sample.current_owner_did}.`;
    } catch (err) {
      chainCustodyOk = false;
      chainDetail = `Failed to verify asset on Sethu chain: ${err.message}`;
    }
  }
  checks.push({
    code: 'ONCHAIN_CUSTODY_MATCH',
    name: 'Sethu On-Chain Custody Verification',
    passed: chainCustodyOk,
    detail: chainDetail,
  });

  // 6. Prior stage Verifiable Credential check via /v1/verify
  let vcOk = false;
  let vcDetail = 'No prior Sethu credential found for this sample.';
  if (verifyChain && latestMilestone?.credential_token) {
    try {
      const report = await sethuClient.verifyCredential({
        credential: latestMilestone.credential_token,
      });
      vcOk = Boolean(report.valid);
      if (vcOk) {
        vcDetail = `Prior Sethu VC (${latestMilestone.credential_id}) passed all ${report.checks.length} cryptographic & status checks.`;
      } else {
        const failed = (report.checks || []).filter((c) => !c.passed).map((c) => `${c.name}: ${c.detail}`);
        vcDetail = `Prior Sethu VC failed verification: ${failed.join('; ')}`;
      }
    } catch (err) {
      vcOk = false;
      vcDetail = `Sethu verifier call failed: ${err.message}`;
    }
  }
  checks.push({
    code: 'PREVIOUS_CREDENTIAL_VALID',
    name: 'Prior Stage Sethu VC Verification',
    passed: vcOk,
    detail: vcDetail,
  });

  // 7. Handling check: Cold-chain / thermal compliance
  const tempNum = Number(temperatureC);
  const tempProvided = Number.isFinite(tempNum);
  const tempOk = tempProvided && tempNum >= sample.min_temp_c && tempNum <= sample.max_temp_c;
  checks.push({
    code: 'THERMAL_COMPLIANCE',
    name: 'Cold-Chain Thermal Range',
    passed: tempOk,
    detail: tempOk
      ? `Temperature ${tempNum.toFixed(1)}°C is within [${sample.min_temp_c}°C, ${sample.max_temp_c}°C].`
      : `Thermal excursion! ${tempProvided ? `${tempNum.toFixed(1)}°C` : 'Missing reading'} is outside allowed [${sample.min_temp_c}°C, ${sample.max_temp_c}°C].`,
  });

  // 8. Handling check: Tamper-evident seal integrity
  const sealOk = sealIntact === true || sealIntact === 1 || sealIntact === 'true';
  checks.push({
    code: 'TAMPER_SEAL_INTACT',
    name: 'Tamper-Evident Seal Integrity',
    passed: sealOk,
    detail: sealOk
      ? 'Physical tamper-evident seal verified intact.'
      : 'Tamper-evident seal reported broken or compromised!',
  });

  // 9. Transit SLA window
  const createdMs = Date.parse(sample.created_at);
  const elapsedHours =
    elapsedHoursOverride !== undefined && elapsedHoursOverride !== null && elapsedHoursOverride !== ''
      ? Number(elapsedHoursOverride)
      : Math.max(0, (Date.now() - createdMs) / 3600000);
  const slaOk = Number.isFinite(elapsedHours) && elapsedHours <= sample.max_transit_hours;
  checks.push({
    code: 'TRANSIT_WINDOW_SLA',
    name: 'Handling Time Window SLA',
    passed: slaOk,
    detail: slaOk
      ? `Elapsed ${elapsedHours.toFixed(1)}h within ${sample.max_transit_hours}h stability limit.`
      : `Stability window expired (${elapsedHours.toFixed(1)}h > ${sample.max_transit_hours}h max).`,
  });

  const failedChecks = checks.filter((c) => !c.passed);
  const passed = failedChecks.length === 0;
  const blockedReason = passed ? null : failedChecks.map((c) => `${c.name}: ${c.detail}`).join(' | ');

  let incidentCategory = null;
  let severity = 'HIGH';
  if (!passed) {
    const codes = new Set(failedChecks.map((c) => c.code));
    if (codes.has('LABEL_BARCODE_MATCH') || codes.has('CONTAINER_TYPE_MATCH')) {
      incidentCategory = 'MISLABEL_OR_MIXUP';
      severity = 'CRITICAL';
    } else if (codes.has('ONCHAIN_CUSTODY_MATCH') || codes.has('CUSTODY_SEQUENCE_ORDER')) {
      incidentCategory = 'CUSTODY_VIOLATION';
      severity = 'CRITICAL';
    } else if (codes.has('THERMAL_COMPLIANCE') || codes.has('TAMPER_SEAL_INTACT') || codes.has('TRANSIT_WINDOW_SLA')) {
      incidentCategory = 'HANDLING_EXCURSION';
      severity = 'HIGH';
    } else {
      incidentCategory = 'CREDENTIAL_FAILURE';
      severity = 'CRITICAL';
    }
  }

  return { passed, checks, blockedReason, incidentCategory, severity };
}
