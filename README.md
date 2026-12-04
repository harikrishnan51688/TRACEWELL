# TRACEWELL

**TRACEWELL** creates verifiable digital twins for physical samples, tracking their journey from collection to analytical testing. It prevents mislabeling, sample mix-ups, and incorrect handling through automated gatekeeper checks, on-chain asset custody, and Sethu-based Verifiable Credentials (`vc+sd-jwt`).

## Features

- **Digital Twin Minting (`POST /v1/assets` + `vc+sd-jwt`)**: Mints an on-chain Sethu asset with canonical SHA-256 metadata/evidence hashes and issues a `SampleLifecycleAttestation` credential at collection.
- **9-Point Automated Guardrail Engine**: Blocks custody progression before chain writes if barcode/checksum mislabeling, physical container mix-ups, stage skips, on-chain custody mismatches, invalid prior credentials, thermal excursions, broken tamper seals, or transit SLA breaches occur.
- **Auto-Quarantine & On-Chain Status Lists**: Violations automatically quarantine the sample twin and suspend its active credential on Sethu (`/suspend`), with QA controls to clear & reinstate (`/reinstate`) or permanently revoke (`/revoke`).
- **Selective Disclosure & Live Verification**: Generates SD-JWT presentations with Key Binding JWTs (`POST /v1/presentations`) revealing only selected claims to an auditor, verified live via `POST /v1/verify`.
- **On-Chain Proof Explorer & QR Labels**: Generates scannable twin QR labels and queries live Sethu asset state, custody history, proof bundles, and W3C DID resolutions.

## Tech Stack

- **Backend**: Node.js 22+, Express, `node:sqlite`, `qrcode`
- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons
- **Trust Layer**: Sethu Platform API (Ed25519 DIDs, SD-JWT VCs, Bitstring Status Lists, On-Chain Assets)

## Setup & Running

1. Copy `.env.example` to `.env` and fill in your Sethu `BASE_URL` and `API_KEY`:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Build and start the production server (serves API + UI on `http://127.0.0.1:4000`):
   ```bash
   npm run build
   npm start
   ```
   Or run in development mode with Vite HMR (`http://localhost:5173`):
   ```bash
   npm run dev
   ```
