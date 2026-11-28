# Gyan Arena

**Gyan Arena** is an institute-managed AI learning, assessment, and live competition platform built with React, TypeScript, Tailwind CSS, Firebase (Auth, Firestore, Storage), WebSockets, and server-side Google Gemini AI (`@google/genai`).

---

## Core Architecture

- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 (`src/`) + PWA offline support (`vite-plugin-pwa`).
- **Backend Server (`server.ts`)**: Express + WebSocket (`ws`) server on port `3000`:
  - Serves the Vite dev middleware in development and `dist/` static bundle in production.
  - Exposes server-side Gemini AI proxy endpoints (`/api/ai/generate-quiz`, `/api/ai/explain`, `/api/ai/summarize`, `/api/ai/grade-short-answer`, `/api/ai/analytics-insight`, `/api/ai/study-plan`) with daily per-student quota enforcement and 20 MB payload checks.
  - Runs the real-time Battle Room WebSocket hub (`/ws/battle`) with server-authoritative timers, speed-bonus scoring, 50/50 & 2x power-ups, and anti-leak question broadcasting.
- **Firebase Integration (`firebase-applet-config.json`, `firestore.rules`, `storage.rules`)**:
  - Multi-tenant institute isolation (`instituteAdminUid` and `teacherIds` scopes).
  - Secondary Firebase Auth instance (`getSecondaryAppAndAuth()`) so admins/teachers can provision student and teacher accounts without signing themselves out.

---

## Setup & Deployment Guide

### 1. Environment Variables
Copy `.env.example` to `.env` (or configure secrets in your deployment environment):

```bash
GEMINI_API_KEY="your-google-gemini-api-key"
APP_URL="http://localhost:3000"
PORT=3000
```

> **Security**: `GEMINI_API_KEY` is only ever read inside `server.ts` on the backend. Never expose it in client-side `VITE_*` variables.

### 2. Firebase Configuration
The repository includes `firebase-applet-config.json` wired to the provisioned Firebase project and Firestore database.

1. Open the **Firebase Console** for your project (`gen-lang-client-0897293006`).
2. Navigate to **Authentication -> Sign-in method** and enable:
   - **Email/Password** (used for Institute Admin/Teacher login and Student ID synthetic email login `@students.quizforge.local`).
   - **Google** (optional).
3. Ensure **Cloud Firestore** and **Cloud Storage** are enabled.

### 3. Deploying Security Rules
Review `firestore.rules` and `storage.rules`, then deploy with the Firebase CLI:

```bash
firebase deploy --only firestore:rules,storage
```

To verify Firestore rules locally with ESLint and the test suite:

```bash
npx eslint firestore.rules
npx tsx --test firestore.rules.test.ts
```

### 4. Creating Your First Institute Admin
1. Launch the application (`npm run dev` or production URL).
2. Click **Register your institute** on the landing page.
3. Enter your Institute Name, Institute Code (e.g., `NIS`), Admin Name, Email, and Password (8+ characters).
4. Once logged in as Admin, open **Batches** to create batches with subjects/chapters, then open **Students** to provision individual students or bulk-import via CSV (`Name, Roll No, Batch, Phone, Email`) and print QR-coded ID cards.

### 5. Running Locally & Testing

```bash
# Install dependencies
npm install

# Run unit tests (ID generation, scoring, Leitner SRS, CSV parser)
npx tsx --test src/utils/gyanLogic.test.ts

# Typecheck & build production bundle
npm run lint
npm run build

# Start development server (Express + WS + Vite on port 3000)
npm run dev

# Start production server
npm start
```

### 6. Deploying to Production (Cloud Run / Node Host)
1. Build the static frontend bundle:
   ```bash
   npm run build
   ```
2. Set `NODE_ENV=production`, `GEMINI_API_KEY`, and `APP_URL` on your Node.js / Cloud Run host.
3. Start the combined Express + WebSocket + static server:
   ```bash
   npm start
   ```
   All `/api/ai/*` Gemini proxy endpoints and `/ws/battle` WebSocket connections run on the same origin (`port 3000` or `$PORT`), eliminating CORS issues.
