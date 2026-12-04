import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

const BASE_URL = (process.env.BASE_URL || 'https://api.13-126-76-180.sslip.io').replace(/\/+$/, '');
const API_KEY = process.env.API_KEY || '';

export const TRACEWELL_SCHEMA_ID = 'tracewell-sample-lifecycle-v1';

export const TEAM_DIDS = {
  COLL_DEPT: {
    did: 'did:sethu:2169e5104fb442bc9faf0c1189d0bd19',
    label: 'TW COLL-DEPT',
    orgCode: 'COLL-DEPT',
    name: 'Collection Department',
    stage: 'COLLECTION',
    role: 'issuer',
  },
  TRANS_ORG: {
    did: 'did:sethu:b64ce40d0d348d5b6fa024f4ebb94c53',
    label: 'TW TRANS-ORG',
    orgCode: 'TRANS-ORG',
    name: 'Cold-Chain Logistics',
    stage: 'TRANSPORT',
    role: 'issuer',
  },
  LAB_B: {
    did: 'did:sethu:c2ff720830db531f3189ad21ba179b9f',
    label: 'TW LAB-B',
    orgCode: 'LAB-B',
    name: 'Receiving & Prep Lab B',
    stage: 'LAB_INTAKE',
    role: 'issuer',
  },
  TEST_DEPT: {
    did: 'did:sethu:56bcd3862bf1f96c4f70a89e01a942e3',
    label: 'TW TEST-DEPT',
    orgCode: 'TEST-DEPT',
    name: 'Analytical Testing Dept',
    stage: 'TESTING',
    role: 'issuer',
  },
  MASTER_ISSUER: {
    did: 'did:sethu:7c4bd7b6fd5b92eb06695e63be5ab119',
    label: 'TW MASTER-ISSUER',
    orgCode: 'TRACEWELL-HQ',
    name: 'TRACEWELL Authority',
    stage: 'AUTHORITY',
    role: 'issuer',
  },
  CUSTODIAN_HOLDER: {
    did: 'did:sethu:a098ba07913b35d4a8086c4bfcdc6562',
    label: 'TW CUSTODIAN',
    orgCode: 'CUSTODIAN',
    name: 'Sample Custodian Wallet',
    stage: 'HOLDER',
    role: 'holder',
  },
  AUDITOR_VERIFIER: {
    did: 'did:sethu:a07e3947e02680ab4e26a7809d2a36a0',
    label: 'TW AUDITOR',
    orgCode: 'AUDITOR',
    name: 'Independent Quality Verifier',
    stage: 'VERIFIER',
    role: 'verifier',
  },
};

export function sha256Hex(input) {
  const data = typeof input === 'string' ? input : JSON.stringify(input);
  return '0x' + crypto.createHash('sha256').update(data).digest('hex');
}

export function canonicalStringify(obj) {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return '[' + obj.map(canonicalStringify).join(',') + ']';
  const keys = Object.keys(obj).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalStringify(obj[k])).join(',') + '}';
}

export class SethuApiError extends Error {
  constructor(status, code, message, detail = {}) {
    super(message);
    this.name = 'SethuApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

async function sethuRequest(method, path, { body, auth = true, retries = 2 } = {}) {
  const url = `${BASE_URL}${path}`;
  const headers = { Accept: 'application/json' };
  if (auth) {
    if (!API_KEY) throw new Error('Missing Sethu API_KEY in environment');
    headers.Authorization = `Bearer ${API_KEY}`;
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });

    if (res.status === 429 && attempt < retries) {
      const retryAfter = Number(res.headers.get('retry-after') || '1');
      await new Promise((r) => setTimeout(r, Math.max(retryAfter, 1) * 1000));
      continue;
    }

    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }

    if (!res.ok) {
      const errObj = parsed && typeof parsed === 'object' && parsed.error ? parsed.error : null;
      throw new SethuApiError(
        res.status,
        errObj?.code || `HTTP_${res.status}`,
        errObj?.message || (typeof parsed === 'string' ? parsed : `Sethu API error ${res.status}`),
        errObj || {}
      );
    }

    return parsed;
  }
}

export const sethuClient = {
  getConfigSummary() {
    return {
      baseUrl: BASE_URL,
      schemaId: TRACEWELL_SCHEMA_ID,
      hasApiKey: Boolean(API_KEY),
    };
  },

  health() {
    return sethuRequest('GET', '/health', { auth: false });
  },

  listDids() {
    return sethuRequest('GET', '/v1/dids');
  },

  resolveDid(did) {
    return sethuRequest('GET', `/v1/resolve/${encodeURIComponent(did)}`, { auth: false });
  },

  getSchema(schemaId = TRACEWELL_SCHEMA_ID) {
    return sethuRequest('GET', `/v1/schemas/${encodeURIComponent(schemaId)}`);
  },

  getSchemaDocument(schemaId = TRACEWELL_SCHEMA_ID) {
    return sethuRequest('GET', `/schemas/${encodeURIComponent(schemaId)}`, { auth: false });
  },

  getIssuerStatus(issuerDid, schemaId = TRACEWELL_SCHEMA_ID) {
    return sethuRequest(
      'GET',
      `/v1/issuers/${encodeURIComponent(issuerDid)}/schemas/${encodeURIComponent(schemaId)}`
    );
  },

  createAsset({ assetId, creatorDid, ownerDid, metadataHash, mediaHash, metadataUri, mediaUri }) {
    const payload = {
      asset_id: assetId,
      creator_did: creatorDid,
      metadata_hash: metadataHash,
      media_hash: mediaHash,
    };
    if (ownerDid) payload.owner_did = ownerDid;
    if (metadataUri) payload.metadata_uri = metadataUri;
    if (mediaUri) payload.media_uri = mediaUri;
    return sethuRequest('POST', '/v1/assets', { body: payload });
  },

  getAsset(assetId) {
    return sethuRequest('GET', `/v1/assets/${encodeURIComponent(assetId)}`);
  },

  transferAsset({ assetId, newOwnerDid, expectedOwnerDid }) {
    const payload = { new_owner_did: newOwnerDid };
    if (expectedOwnerDid) payload.expected_owner_did = expectedOwnerDid;
    return sethuRequest('POST', `/v1/assets/${encodeURIComponent(assetId)}/transfer`, {
      body: payload,
    });
  },

  getAssetHistory(assetId) {
    return sethuRequest('GET', `/v1/assets/${encodeURIComponent(assetId)}/history`);
  },

  getAssetProofBundle(assetId) {
    return sethuRequest('GET', `/v1/assets/${encodeURIComponent(assetId)}/proof-bundle`);
  },

  issueCredential({ issuerDid, schemaId = TRACEWELL_SCHEMA_ID, holderDid, claims, validUntil }) {
    const payload = {
      issuer_did: issuerDid,
      schema_id: schemaId,
      holder_did: holderDid,
      claims,
    };
    if (validUntil) payload.valid_until = validUntil;
    return sethuRequest('POST', '/v1/credentials', { body: payload });
  },

  listCredentials(role = 'issued', did) {
    const params = new URLSearchParams({ role });
    if (did) params.set('did', did);
    return sethuRequest('GET', `/v1/credentials?${params.toString()}`);
  },

  getCredential(credentialId) {
    return sethuRequest('GET', `/v1/credentials/${encodeURIComponent(credentialId)}`);
  },

  exportCredential(credentialId) {
    return sethuRequest('GET', `/v1/credentials/${encodeURIComponent(credentialId)}/export`);
  },

  getCredentialStatus(credentialId) {
    return sethuRequest('GET', `/v1/credentials/${encodeURIComponent(credentialId)}/status`);
  },

  suspendCredential(credentialId) {
    return sethuRequest('POST', `/v1/credentials/${encodeURIComponent(credentialId)}/suspend`);
  },

  reinstateCredential(credentialId) {
    return sethuRequest('POST', `/v1/credentials/${encodeURIComponent(credentialId)}/reinstate`);
  },

  revokeCredential(credentialId) {
    return sethuRequest('POST', `/v1/credentials/${encodeURIComponent(credentialId)}/revoke`);
  },

  createPresentation({ credentialId, holderDid, disclose, nonce, audience }) {
    return sethuRequest('POST', '/v1/presentations', {
      body: {
        credential_id: credentialId,
        holder_did: holderDid,
        disclose,
        nonce,
        audience,
      },
    });
  },

  verifyCredential({ credential, nonce, audience }) {
    const body = { credential };
    if (nonce) body.nonce = nonce;
    if (audience) body.audience = audience;
    return sethuRequest('POST', '/v1/verify', { body, auth: false });
  },
};
