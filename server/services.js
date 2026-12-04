import crypto from 'node:crypto';
import db from './db.js';
import {
  TEAM_DIDS,
  TRACEWELL_SCHEMA_ID,
  canonicalStringify,
  sethuClient,
  sha256Hex,
} from './sethu.js';
import {
  LIFECYCLE_STAGES,
  SAMPLE_POLICIES,
  computeBarcodeChecksum,
  evaluateTransitionGuardrails,
  getStageMeta,
} from './guardrails.js';

function nowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function hydrateSample(row) {
  if (!row) return null;
  const milestones = db
    .prepare('SELECT * FROM milestones WHERE sample_id = ? ORDER BY id ASC')
    .all(row.id)
    .map((m) => ({
      ...m,
      seal_intact: Boolean(m.seal_intact),
    }));
  const guardChecks = db
    .prepare('SELECT * FROM guard_checks WHERE sample_id = ? ORDER BY id DESC LIMIT 25')
    .all(row.id)
    .map((g) => ({
      ...g,
      passed: Boolean(g.passed),
      checks: JSON.parse(g.checks_json),
    }));
  const incidents = db
    .prepare('SELECT * FROM incidents WHERE sample_id = ? ORDER BY id DESC')
    .all(row.id)
    .map((inc) => ({
      ...inc,
      resolved: Boolean(inc.resolved),
    }));

  const stageMeta = getStageMeta(row.current_stage);
  const policy = SAMPLE_POLICIES[row.sample_category] || null;

  return {
    ...row,
    seal_intact: Boolean(row.seal_intact),
    policy,
    stage_meta: stageMeta,
    next_stage: stageMeta?.nextStage ? getStageMeta(stageMeta.nextStage) : null,
    milestones,
    guard_checks: guardChecks,
    incidents,
  };
}

export function listSamples() {
  const rows = db.prepare('SELECT * FROM samples ORDER BY created_at DESC').all();
  return rows.map((row) => {
    const milestoneCount = db
      .prepare('SELECT COUNT(*) as c FROM milestones WHERE sample_id = ?')
      .get(row.id).c;
    const openIncidents = db
      .prepare('SELECT COUNT(*) as c FROM incidents WHERE sample_id = ? AND resolved = 0')
      .get(row.id).c;
    const stageMeta = getStageMeta(row.current_stage);
    return {
      ...row,
      seal_intact: Boolean(row.seal_intact),
      milestone_count: milestoneCount,
      open_incidents: openIncidents,
      stage_meta: stageMeta,
      next_stage: stageMeta?.nextStage ? getStageMeta(stageMeta.nextStage) : null,
      policy: SAMPLE_POLICIES[row.sample_category] || null,
    };
  });
}

export function getSampleById(sampleIdOrCode) {
  const row = db
    .prepare('SELECT * FROM samples WHERE id = ? OR UPPER(sample_code) = UPPER(?) OR asset_id = ?')
    .get(sampleIdOrCode, sampleIdOrCode, sampleIdOrCode);
  return hydrateSample(row);
}

export function listAllIncidents() {
  return db
    .prepare('SELECT * FROM incidents ORDER BY resolved ASC, id DESC')
    .all()
    .map((inc) => ({ ...inc, resolved: Boolean(inc.resolved) }));
}

export function getDashboardMetrics() {
  const totalSamples = db.prepare('SELECT COUNT(*) as c FROM samples').get().c;
  const activeSamples = db.prepare("SELECT COUNT(*) as c FROM samples WHERE status = 'ACTIVE'").get().c;
  const quarantinedSamples = db
    .prepare("SELECT COUNT(*) as c FROM samples WHERE status = 'QUARANTINED'")
    .get().c;
  const revokedSamples = db.prepare("SELECT COUNT(*) as c FROM samples WHERE status = 'REVOKED'").get().c;
  const completedSamples = db
    .prepare("SELECT COUNT(*) as c FROM samples WHERE current_stage = 'COMPLETED' AND status = 'ACTIVE'")
    .get().c;
  const totalMilestones = db.prepare('SELECT COUNT(*) as c FROM milestones').get().c;
  const totalChecks = db.prepare('SELECT COUNT(*) as c FROM guard_checks').get().c;
  const blockedAttempts = db.prepare('SELECT COUNT(*) as c FROM guard_checks WHERE passed = 0').get().c;
  const openIncidents = db.prepare('SELECT COUNT(*) as c FROM incidents WHERE resolved = 0').get().c;

  const byStage = db
    .prepare('SELECT current_stage as stage, COUNT(*) as count FROM samples GROUP BY current_stage')
    .all();

  return {
    totalSamples,
    activeSamples,
    quarantinedSamples,
    revokedSamples,
    completedSamples,
    totalMilestones,
    totalChecks,
    blockedAttempts,
    openIncidents,
    byStage,
  };
}

export async function registerSampleTwin({
  sampleCode,
  sampleCategory,
  containerType,
  subjectRef,
  collectionSite,
  initialTempC,
  notes = '',
  isSimulatedTelemetry = false,
}) {
  const policy = SAMPLE_POLICIES[sampleCategory];
  if (!policy) {
    throw Object.assign(new Error(`Unsupported sample_category: ${sampleCategory}`), { status: 400 });
  }

  const normalizedCode = String(sampleCode || '').trim().toUpperCase();
  if (!normalizedCode) {
    throw Object.assign(new Error('sample_code is required'), { status: 400 });
  }

  const existing = db.prepare('SELECT id FROM samples WHERE UPPER(sample_code) = ?').get(normalizedCode);
  if (existing) {
    throw Object.assign(new Error(`Sample ${normalizedCode} already has a digital twin`), { status: 409 });
  }

  const container = (containerType || policy.defaultContainer).trim().toUpperCase();
  const tempNum = Number(initialTempC);
  if (!Number.isFinite(tempNum)) {
    throw Object.assign(new Error('initial_temp_c must be a valid number'), { status: 400 });
  }

  // Enforce collection temperature & container guardrail immediately before minting!
  const preChecks = [
    {
      code: 'CONTAINER_SPEC_VALID',
      name: 'Container Specification Check',
      passed: container === policy.defaultContainer,
      detail:
        container === policy.defaultContainer
          ? `Container ${container} matches policy for ${policy.label}.`
          : `Expected ${policy.defaultContainer} for ${policy.label}, got ${container}.`,
    },
    {
      code: 'INITIAL_THERMAL_CHECK',
      name: 'Collection Thermal Check',
      passed: tempNum >= policy.minTempC && tempNum <= policy.maxTempC,
      detail:
        tempNum >= policy.minTempC && tempNum <= policy.maxTempC
          ? `Initial temperature ${tempNum.toFixed(1)}°C is within [${policy.minTempC}°C, ${policy.maxTempC}°C].`
          : `Collection temperature ${tempNum.toFixed(1)}°C violates [${policy.minTempC}°C, ${policy.maxTempC}°C].`,
    },
  ];

  const failedPre = preChecks.filter((c) => !c.passed);
  if (failedPre.length > 0) {
    throw Object.assign(
      new Error(`Registration blocked by automated check: ${failedPre.map((c) => c.detail).join(' | ')}`),
      { status: 422, checks: preChecks }
    );
  }

  const id = crypto.randomUUID();
  const shortSuffix = crypto.randomBytes(3).toString('hex');
  const assetId = `tw-${normalizedCode.toLowerCase().replace(/[^a-z0-9-]/g, '-')}-${shortSuffix}`;
  const checksum = computeBarcodeChecksum(normalizedCode);
  const recordedAt = nowIso();
  const collActor = TEAM_DIDS.COLL_DEPT;

  const twinMetadata = {
    sample_code: normalizedCode,
    sample_category: sampleCategory,
    container_type: container,
    barcode_checksum: checksum,
    subject_ref: subjectRef,
    collection_site: collectionSite,
    min_temp_c: policy.minTempC,
    max_temp_c: policy.maxTempC,
    max_transit_hours: policy.maxTransitHours,
    created_at: recordedAt,
  };
  const evidencePayload = {
    stage: 'COLLECTED',
    milestone_type: 'COLLECTION',
    organisation_code: collActor.orgCode,
    temperature_c: tempNum,
    seal_intact: true,
    notes,
    recorded_at: recordedAt,
  };

  const metadataHash = sha256Hex(canonicalStringify(twinMetadata));
  const mediaHash = sha256Hex(canonicalStringify(evidencePayload));

  // 1. Mint Digital Twin Asset on Sethu Chain
  const chainAsset = await sethuClient.createAsset({
    assetId,
    creatorDid: collActor.did,
    ownerDid: collActor.did,
    metadataHash,
    mediaHash,
    metadataUri: `urn:tracewell:sample:${normalizedCode}`,
    mediaUri: `urn:tracewell:evidence:${normalizedCode}:collection`,
  });

  // 2. Issue Sethu SD-JWT Verifiable Credential for COLLECTION
  const credential = await sethuClient.issueCredential({
    issuerDid: collActor.did,
    schemaId: TRACEWELL_SCHEMA_ID,
    holderDid: TEAM_DIDS.CUSTODIAN_HOLDER.did,
    claims: {
      sample_code: normalizedCode,
      sample_category: sampleCategory,
      milestone_type: 'COLLECTION',
      lifecycle_stage: 'COLLECTED',
      organisation_code: collActor.orgCode,
      evidence_hash: mediaHash,
      recorded_at: recordedAt,
      is_simulated_telemetry: Boolean(isSimulatedTelemetry),
    },
  });

  // 3. Persist locally in SQLite
  db.prepare(`
    INSERT INTO samples (
      id, sample_code, asset_id, sample_category, container_type, barcode_checksum,
      subject_ref, collection_site, current_stage, current_owner_did, current_org_code,
      status, min_temp_c, max_temp_c, max_transit_hours, last_temp_c, seal_intact,
      metadata_hash, media_hash, latest_event_hash, latest_credential_id,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    normalizedCode,
    assetId,
    sampleCategory,
    container,
    checksum,
    subjectRef,
    collectionSite,
    'COLLECTED',
    collActor.did,
    collActor.orgCode,
    'ACTIVE',
    policy.minTempC,
    policy.maxTempC,
    policy.maxTransitHours,
    tempNum,
    1,
    metadataHash,
    mediaHash,
    chainAsset.latest_event_hash,
    credential.credential_id,
    recordedAt,
    recordedAt
  );

  db.prepare(`
    INSERT INTO milestones (
      sample_id, stage, milestone_type, actor_did, organisation_code,
      from_did, to_did, scanned_code, scanned_container, temperature_c,
      seal_intact, notes, evidence_hash, chain_event_hash,
      credential_id, credential_token, credential_status, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    'COLLECTED',
    'COLLECTION',
    collActor.did,
    collActor.orgCode,
    null,
    collActor.did,
    normalizedCode,
    container,
    tempNum,
    1,
    notes || 'Physical sample collected and Digital Twin minted on Sethu.',
    mediaHash,
    chainAsset.latest_event_hash,
    credential.credential_id,
    credential.credential,
    'ACTIVE',
    recordedAt
  );

  db.prepare(`
    INSERT INTO guard_checks (sample_id, action, passed, checks_json, blocked_reason, actor_org, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, 'REGISTER_COLLECTION', 1, JSON.stringify(preChecks), null, collActor.orgCode, recordedAt);

  return getSampleById(id);
}

export async function advanceSampleStage({
  sampleId,
  targetStage,
  scannedCode,
  scannedChecksum,
  scannedContainer,
  temperatureC,
  sealIntact = true,
  notes = '',
  testResultSummary = '',
  elapsedHoursOverride = null,
  autoQuarantineOnFail = true,
  isSimulatedTelemetry = false,
}) {
  const sample = db
    .prepare('SELECT * FROM samples WHERE id = ? OR UPPER(sample_code) = UPPER(?)')
    .get(sampleId, sampleId);
  if (!sample) {
    throw Object.assign(new Error('Sample twin not found'), { status: 404 });
  }

  const targetMeta = getStageMeta(targetStage);
  if (!targetMeta) {
    throw Object.assign(new Error(`Unknown lifecycle stage: ${targetStage}`), { status: 400 });
  }

  const latestMilestone = db
    .prepare('SELECT * FROM milestones WHERE sample_id = ? ORDER BY id DESC LIMIT 1')
    .get(sample.id);

  // Run all automated guardrail checks (including live Sethu chain asset owner & VC verification)
  const evaluation = await evaluateTransitionGuardrails({
    sample,
    latestMilestone,
    targetStage,
    scannedCode,
    scannedChecksum,
    scannedContainer,
    temperatureC,
    sealIntact,
    elapsedHoursOverride,
    verifyChain: true,
  });

  const ts = nowIso();
  db.prepare(`
    INSERT INTO guard_checks (sample_id, action, passed, checks_json, blocked_reason, actor_org, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    sample.id,
    `TRANSITION_TO_${targetStage}`,
    evaluation.passed ? 1 : 0,
    JSON.stringify(evaluation.checks),
    evaluation.blockedReason,
    targetMeta.actor.orgCode,
    ts
  );

  if (!evaluation.passed) {
    let chainAction = 'BLOCKED_BEFORE_CHAIN_WRITE';
    // Automatically quarantine & suspend the active credential on Sethu chain if handling/mix-up violation!
    if (autoQuarantineOnFail && sample.status === 'ACTIVE' && latestMilestone?.credential_id) {
      try {
        await sethuClient.suspendCredential(latestMilestone.credential_id);
        db.prepare("UPDATE milestones SET credential_status = 'SUSPENDED' WHERE credential_id = ?").run(
          latestMilestone.credential_id
        );
        db.prepare("UPDATE samples SET status = 'QUARANTINED', updated_at = ? WHERE id = ?").run(ts, sample.id);
        chainAction = `SUSPENDED_VC:${latestMilestone.credential_id}`;
      } catch (suspendErr) {
        chainAction = `QUARANTINE_LOCAL_SUSPEND_ERR:${suspendErr.message}`;
        db.prepare("UPDATE samples SET status = 'QUARANTINED', updated_at = ? WHERE id = ?").run(ts, sample.id);
      }
    }

    db.prepare(`
      INSERT INTO incidents (
        sample_id, sample_code, severity, category, title, details,
        credential_id, chain_action, resolved, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      sample.id,
      sample.sample_code,
      evaluation.severity,
      evaluation.incidentCategory,
      `Blocked ${targetMeta.label} (${evaluation.incidentCategory})`,
      evaluation.blockedReason,
      latestMilestone?.credential_id || null,
      chainAction,
      ts
    );

    return {
      allowed: false,
      evaluation,
      chainAction,
      sample: getSampleById(sample.id),
    };
  }

  // Passed all guardrails! Perform atomic on-chain custody transfer (if owner changes) + issue Sethu VC
  const actor = targetMeta.actor;
  let latestEventHash = sample.latest_event_hash;

  if (actor.did !== sample.current_owner_did) {
    const transferredAsset = await sethuClient.transferAsset({
      assetId: sample.asset_id,
      newOwnerDid: actor.did,
      expectedOwnerDid: sample.current_owner_did,
    });
    latestEventHash = transferredAsset.latest_event_hash;
  }

  const evidencePayload = {
    stage: targetStage,
    milestone_type: targetMeta.milestoneType,
    organisation_code: actor.orgCode,
    scanned_code: sample.sample_code,
    scanned_container: sample.container_type,
    temperature_c: Number(temperatureC),
    seal_intact: true,
    notes,
    test_result_summary: testResultSummary || undefined,
    recorded_at: ts,
  };
  const evidenceHash = sha256Hex(canonicalStringify(evidencePayload));

  const credential = await sethuClient.issueCredential({
    issuerDid: actor.did,
    schemaId: TRACEWELL_SCHEMA_ID,
    holderDid: TEAM_DIDS.CUSTODIAN_HOLDER.did,
    claims: {
      sample_code: sample.sample_code,
      sample_category: sample.sample_category,
      milestone_type: targetMeta.milestoneType,
      lifecycle_stage: targetStage,
      organisation_code: actor.orgCode,
      evidence_hash: evidenceHash,
      recorded_at: ts,
      is_simulated_telemetry: Boolean(isSimulatedTelemetry),
    },
  });

  db.prepare(`
    UPDATE samples SET
      current_stage = ?,
      current_owner_did = ?,
      current_org_code = ?,
      last_temp_c = ?,
      seal_intact = 1,
      latest_event_hash = ?,
      latest_credential_id = ?,
      test_result_summary = COALESCE(NULLIF(?, ''), test_result_summary),
      updated_at = ?
    WHERE id = ?
  `).run(
    targetStage,
    actor.did,
    actor.orgCode,
    Number(temperatureC),
    latestEventHash,
    credential.credential_id,
    testResultSummary || '',
    ts,
    sample.id
  );

  db.prepare(`
    INSERT INTO milestones (
      sample_id, stage, milestone_type, actor_did, organisation_code,
      from_did, to_did, scanned_code, scanned_container, temperature_c,
      seal_intact, notes, evidence_hash, chain_event_hash,
      credential_id, credential_token, credential_status, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sample.id,
    targetStage,
    targetMeta.milestoneType,
    actor.did,
    actor.orgCode,
    sample.current_owner_did,
    actor.did,
    sample.sample_code,
    sample.container_type,
    Number(temperatureC),
    1,
    notes || `${targetMeta.label} completed after passing all automated checks.`,
    evidenceHash,
    latestEventHash,
    credential.credential_id,
    credential.credential,
    'ACTIVE',
    ts
  );

  return {
    allowed: true,
    evaluation,
    sample: getSampleById(sample.id),
  };
}

export async function resolveSampleQuarantine({ sampleId, action, resolutionNote }) {
  const sample = db
    .prepare('SELECT * FROM samples WHERE id = ? OR UPPER(sample_code) = UPPER(?)')
    .get(sampleId, sampleId);
  if (!sample) {
    throw Object.assign(new Error('Sample twin not found'), { status: 404 });
  }

  const latestMilestone = db
    .prepare('SELECT * FROM milestones WHERE sample_id = ? ORDER BY id DESC LIMIT 1')
    .get(sample.id);
  const ts = nowIso();

  if (action === 'REINSTATE') {
    if (sample.status === 'REVOKED') {
      throw Object.assign(new Error('A revoked sample credential cannot be reinstated on Sethu chain.'), {
        status: 409,
      });
    }
    if (latestMilestone?.credential_id) {
      await sethuClient.reinstateCredential(latestMilestone.credential_id);
      db.prepare("UPDATE milestones SET credential_status = 'ACTIVE' WHERE credential_id = ?").run(
        latestMilestone.credential_id
      );
    }
    db.prepare("UPDATE samples SET status = 'ACTIVE', seal_intact = 1, updated_at = ? WHERE id = ?").run(
      ts,
      sample.id
    );
    db.prepare(`
      UPDATE incidents SET resolved = 1, resolution_note = ?, resolved_at = ?
      WHERE sample_id = ? AND resolved = 0
    `).run(resolutionNote || 'Cleared after QA inspection; Sethu credential reinstated.', ts, sample.id);
  } else if (action === 'REVOKE') {
    if (latestMilestone?.credential_id) {
      await sethuClient.revokeCredential(latestMilestone.credential_id);
      db.prepare("UPDATE milestones SET credential_status = 'REVOKED' WHERE credential_id = ?").run(
        latestMilestone.credential_id
      );
    }
    db.prepare("UPDATE samples SET status = 'REVOKED', updated_at = ? WHERE id = ?").run(ts, sample.id);
    db.prepare(`
      UPDATE incidents SET resolved = 1, resolution_note = ?, resolved_at = ?
      WHERE sample_id = ? AND resolved = 0
    `).run(resolutionNote || 'Sample discarded and credential permanently revoked on Sethu chain.', ts, sample.id);
  } else {
    throw Object.assign(new Error('action must be REINSTATE or REVOKE'), { status: 400 });
  }

  return getSampleById(sample.id);
}

export async function getSampleChainProof(sampleId) {
  const sample = db
    .prepare('SELECT * FROM samples WHERE id = ? OR UPPER(sample_code) = UPPER(?)')
    .get(sampleId, sampleId);
  if (!sample) {
    throw Object.assign(new Error('Sample twin not found'), { status: 404 });
  }

  const [asset, history, proofBundle] = await Promise.all([
    sethuClient.getAsset(sample.asset_id),
    sethuClient.getAssetHistory(sample.asset_id),
    sethuClient.getAssetProofBundle(sample.asset_id),
  ]);

  return {
    asset,
    history,
    proofBundle,
  };
}

export { LIFECYCLE_STAGES, SAMPLE_POLICIES };
