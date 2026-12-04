import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import QRCode from 'qrcode';
import dotenv from 'dotenv';
import db from './db.js';
import { TEAM_DIDS, TRACEWELL_SCHEMA_ID, sethuClient } from './sethu.js';
import {
  LIFECYCLE_STAGES,
  SAMPLE_POLICIES,
  advanceSampleStage,
  getDashboardMetrics,
  getSampleById,
  getSampleChainProof,
  listAllIncidents,
  listSamples,
  registerSampleTwin,
  resolveSampleQuarantine,
} from './services.js';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 4000);

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Health & Sethu platform connection status
app.get('/api/health', async (_req, res) => {
  try {
    const sethuHealth = await sethuClient.health();
    res.json({
      ok: true,
      service: 'TRACEWELL',
      sethu: {
        ...sethuClient.getConfigSummary(),
        chainHealth: sethuHealth,
      },
      metrics: getDashboardMetrics(),
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      service: 'TRACEWELL',
      error: err.message,
      sethu: sethuClient.getConfigSummary(),
    });
  }
});

// Metadata: DIDs, lifecycle stages, sample category policies, schema
app.get('/api/meta', async (_req, res) => {
  try {
    const [didsResp, schemaResp] = await Promise.all([
      sethuClient.listDids(),
      sethuClient.getSchemaDocument(TRACEWELL_SCHEMA_ID),
    ]);
    res.json({
      teamDids: TEAM_DIDS,
      onChainDids: didsResp.dids || [],
      schemaId: TRACEWELL_SCHEMA_ID,
      schemaDocument: schemaResp,
      stages: LIFECYCLE_STAGES,
      policies: SAMPLE_POLICIES,
    });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

let startupSeedPromise = null;

// Dashboard overview & samples list
app.get('/api/samples', async (_req, res) => {
  if (startupSeedPromise) {
    await startupSeedPromise;
  }
  res.json({
    metrics: getDashboardMetrics(),
    samples: listSamples(),
    incidents: listAllIncidents(),
  });
});

// Single sample twin detail
app.get('/api/samples/:id', (req, res) => {
  const sample = getSampleById(req.params.id);
  if (!sample) {
    return res.status(404).json({ error: 'Sample twin not found' });
  }
  res.json({ sample });
});

// Generate QR code data URL for a sample twin label or credential
app.get('/api/samples/:id/qr', async (req, res) => {
  const sample = getSampleById(req.params.id);
  if (!sample) {
    return res.status(404).json({ error: 'Sample twin not found' });
  }
  const latestMilestone = sample.milestones[sample.milestones.length - 1];
  const labelPayload = JSON.stringify({
    app: 'TRACEWELL',
    sample_code: sample.sample_code,
    checksum: sample.barcode_checksum,
    container: sample.container_type,
    asset_id: sample.asset_id,
    credential_id: latestMilestone?.credential_id || null,
  });
  const labelQr = await QRCode.toDataURL(labelPayload, { margin: 1, width: 240 });
  const vcQr = latestMilestone?.credential_token
    ? await QRCode.toDataURL(latestMilestone.credential_token, { margin: 1, width: 240, errorCorrectionLevel: 'L' })
    : null;
  res.json({
    sample_code: sample.sample_code,
    barcode_checksum: sample.barcode_checksum,
    labelPayload,
    labelQrDataUrl: labelQr,
    vcQrDataUrl: vcQr,
  });
});

// Register a new sample digital twin (mints Sethu asset + issues COLLECTION SD-JWT VC)
app.post('/api/samples', async (req, res) => {
  try {
    const {
      sample_code,
      sample_category,
      container_type,
      subject_ref,
      collection_site,
      initial_temp_c,
      notes,
      is_simulated_telemetry,
    } = req.body || {};

    const sample = await registerSampleTwin({
      sampleCode: sample_code,
      sampleCategory: sample_category,
      containerType: container_type,
      subjectRef: subject_ref,
      collectionSite: collection_site,
      initialTempC: initial_temp_c,
      notes,
      isSimulatedTelemetry: Boolean(is_simulated_telemetry),
    });

    res.status(201).json({ sample });
  } catch (err) {
    res.status(err.status || 500).json({
      error: err.message,
      code: err.code || 'REGISTRATION_FAILED',
      checks: err.checks || undefined,
    });
  }
});

// Advance sample stage with automated checks (anti-mislabeling, anti-mixup, thermal/seal)
app.post('/api/samples/:id/transition', async (req, res) => {
  try {
    const {
      target_stage,
      scanned_code,
      scanned_checksum,
      scanned_container,
      temperature_c,
      seal_intact,
      notes,
      test_result_summary,
      elapsed_hours_override,
      auto_quarantine_on_fail = true,
      is_simulated_telemetry = false,
    } = req.body || {};

    const result = await advanceSampleStage({
      sampleId: req.params.id,
      targetStage: target_stage,
      scannedCode: scanned_code,
      scannedChecksum: scanned_checksum,
      scannedContainer: scanned_container,
      temperatureC: temperature_c,
      sealIntact: seal_intact,
      notes,
      testResultSummary: test_result_summary,
      elapsedHoursOverride: elapsed_hours_override,
      autoQuarantineOnFail: auto_quarantine_on_fail,
      isSimulatedTelemetry: is_simulated_telemetry,
    });

    res.status(result.allowed ? 200 : 422).json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message, code: err.code || 'TRANSITION_ERROR' });
  }
});

// Resolve a quarantined sample: REINSTATE or REVOKE credential on Sethu chain
app.post('/api/samples/:id/quarantine-action', async (req, res) => {
  try {
    const { action, resolution_note } = req.body || {};
    const sample = await resolveSampleQuarantine({
      sampleId: req.params.id,
      action,
      resolutionNote: resolution_note,
    });
    res.json({ sample });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message, code: err.code || 'QUARANTINE_ACTION_FAILED' });
  }
});

// Fetch live Sethu on-chain asset, history, and cryptographic proof bundle
app.get('/api/samples/:id/chain-proof', async (req, res) => {
  try {
    const proof = await getSampleChainProof(req.params.id);
    res.json(proof);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Create a selective disclosure presentation (SD-JWT + Key Binding JWT)
app.post('/api/credentials/:credentialId/present', async (req, res) => {
  try {
    const { disclose, audience, nonce } = req.body || {};
    const effectiveNonce = nonce || crypto.randomBytes(12).toString('hex');
    const effectiveAudience = audience || TEAM_DIDS.AUDITOR_VERIFIER.did;
    const presentation = await sethuClient.createPresentation({
      credentialId: req.params.credentialId,
      holderDid: TEAM_DIDS.CUSTODIAN_HOLDER.did,
      disclose: Array.isArray(disclose) ? disclose : ['milestone_type', 'lifecycle_stage', 'recorded_at'],
      nonce: effectiveNonce,
      audience: effectiveAudience,
    });
    res.json({
      ...presentation,
      nonce: effectiveNonce,
      audience: effectiveAudience,
      holder_did: TEAM_DIDS.CUSTODIAN_HOLDER.did,
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message, detail: err.detail });
  }
});

// Check live credential status on Sethu chain
app.get('/api/credentials/:credentialId/status', async (req, res) => {
  try {
    const status = await sethuClient.getCredentialStatus(req.params.credentialId);
    res.json(status);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Verify any VC-JWT, SD-JWT, or VP-JWT against the Sethu verifier
app.post('/api/verify', async (req, res) => {
  try {
    const { credential, nonce, audience } = req.body || {};
    if (!credential || typeof credential !== 'string') {
      return res.status(400).json({ error: 'credential string is required' });
    }
    const report = await sethuClient.verifyCredential({ credential, nonce, audience });
    res.json({ report });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Resolve any DID on Sethu
app.get('/api/resolve/:did', async (req, res) => {
  try {
    const resolved = await sethuClient.resolveDid(req.params.did);
    res.json(resolved);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Seed realistic demo digital twins on live Sethu chain if DB is empty
app.post('/api/demo/seed', async (_req, res) => {
  try {
    const seeded = await seedDemoSamples(true);
    res.json({ seeded, samples: listSamples(), metrics: getDashboardMetrics(), incidents: listAllIncidents() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function seedDemoSamples(force = false) {
  const count = db.prepare('SELECT COUNT(*) as c FROM samples').get().c;
  if (count > 0 && !force) return 0;

  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  let created = 0;

  // Sample 1: Full end-to-end certified Blood Panel (all 5 stages, real Sethu asset + 5 VCs)
  const s1Code = `TW-BLD-${suffix}1`;
  const s1 = await registerSampleTwin({
    sampleCode: s1Code,
    sampleCategory: 'WHOLE_BLOOD',
    containerType: 'EDTA_VACUTAINER',
    subjectRef: 'PAT-ANON-8492',
    collectionSite: 'Ward 4B Phlebotomy Hub',
    initialTempC: 4.2,
    notes: 'Venipuncture draw verified; barcode twin minted.',
    isSimulatedTelemetry: true,
  });
  await advanceSampleStage({
    sampleId: s1.id,
    targetStage: 'IN_TRANSIT',
    scannedCode: s1Code,
    scannedChecksum: s1.barcode_checksum,
    scannedContainer: 'EDTA_VACUTAINER',
    temperatureC: 4.5,
    sealIntact: true,
    notes: 'Insulated Bio-Box #12 loaded onto cold-chain courier.',
    isSimulatedTelemetry: true,
  });
  await advanceSampleStage({
    sampleId: s1.id,
    targetStage: 'LAB_RECEIVED',
    scannedCode: s1Code,
    scannedChecksum: s1.barcode_checksum,
    scannedContainer: 'EDTA_VACUTAINER',
    temperatureC: 5.1,
    sealIntact: true,
    notes: 'Lab B intake scanner verified seal & thermal logger.',
    isSimulatedTelemetry: true,
  });
  await advanceSampleStage({
    sampleId: s1.id,
    targetStage: 'TESTING',
    scannedCode: s1Code,
    scannedChecksum: s1.barcode_checksum,
    scannedContainer: 'EDTA_VACUTAINER',
    temperatureC: 4.8,
    sealIntact: true,
    notes: 'Loaded onto Hematology Analyzer HA-03.',
    isSimulatedTelemetry: true,
  });
  await advanceSampleStage({
    sampleId: s1.id,
    targetStage: 'COMPLETED',
    scannedCode: s1Code,
    scannedChecksum: s1.barcode_checksum,
    scannedContainer: 'EDTA_VACUTAINER',
    temperatureC: 4.6,
    sealIntact: true,
    testResultSummary: 'CBC Normal Range (Hgb 14.2 g/dL, WBC 6.4 x10^9/L) — Released',
    notes: 'Analytical run validated & signed.',
    isSimulatedTelemetry: true,
  });
  created++;

  // Sample 2: Active sample in Cold-Chain Transit awaiting Lab Intake (ready for live demo handoff!)
  const s2Code = `TW-CRYO-${suffix}2`;
  const s2 = await registerSampleTwin({
    sampleCode: s2Code,
    sampleCategory: 'BIOPSY_TISSUE',
    containerType: 'CRYO_VIAL_2ML',
    subjectRef: 'ONC-CASE-3107',
    collectionSite: 'Surgical Theatre 2',
    initialTempC: -68.4,
    notes: 'Flash-frozen tissue core placed in dry-ice shipper.',
    isSimulatedTelemetry: true,
  });
  await advanceSampleStage({
    sampleId: s2.id,
    targetStage: 'IN_TRANSIT',
    scannedCode: s2Code,
    scannedChecksum: s2.barcode_checksum,
    scannedContainer: 'CRYO_VIAL_2ML',
    temperatureC: -64.0,
    sealIntact: true,
    notes: 'Cryo shipper sealed and dispatched to Lab B.',
    isSimulatedTelemetry: true,
  });
  created++;

  // Sample 3: Quarantined sample where automated thermal excursion guardrail blocked Lab Intake & suspended VC on Sethu!
  const s3Code = `TW-WTR-${suffix}3`;
  const s3 = await registerSampleTwin({
    sampleCode: s3Code,
    sampleCategory: 'WATER_MICROBIO',
    containerType: 'AMBER_GLASS_500ML',
    subjectRef: 'MUNICIPAL-NODE-19',
    collectionSite: 'Reservoir Intake Gate C',
    initialTempC: 3.4,
    notes: 'Baseline municipal water microbiology grab sample.',
    isSimulatedTelemetry: true,
  });
  await advanceSampleStage({
    sampleId: s3.id,
    targetStage: 'IN_TRANSIT',
    scannedCode: s3Code,
    scannedChecksum: s3.barcode_checksum,
    scannedContainer: 'AMBER_GLASS_500ML',
    temperatureC: 4.1,
    sealIntact: true,
    notes: 'Courier picked up chilled sample crate.',
    isSimulatedTelemetry: true,
  });
  // Trigger real thermal excursion at Lab Intake -> blocks custody transfer & suspends VC on chain!
  await advanceSampleStage({
    sampleId: s3.id,
    targetStage: 'LAB_RECEIVED',
    scannedCode: s3Code,
    scannedChecksum: s3.barcode_checksum,
    scannedContainer: 'AMBER_GLASS_500ML',
    temperatureC: 14.8, // > 6°C limit!
    sealIntact: true,
    notes: 'Arrival probe recorded cooling pack failure.',
    autoQuarantineOnFail: true,
    isSimulatedTelemetry: true,
  });
  created++;

  return created;
}

// Serve built frontend in production
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`TRACEWELL backend listening on http://127.0.0.1:${PORT}`);
  const count = db.prepare('SELECT COUNT(*) as c FROM samples').get().c;
  if (count === 0) {
    console.log('Seeding initial TRACEWELL digital twins on live Sethu chain...');
    startupSeedPromise = seedDemoSamples(false)
      .then((n) => {
        console.log(`Seeded ${n} TRACEWELL sample digital twins.`);
      })
      .catch((err) => {
        console.error('Startup seed warning:', err.message);
      })
      .finally(() => {
        startupSeedPromise = null;
      });
  }
});
