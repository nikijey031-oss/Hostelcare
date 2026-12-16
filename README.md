# HostelCare — Smart Hostel Complaint & Maintenance Management System

## 1. Project Overview
HostelCare is a centralized, full-stack institutional web application designed to replace WhatsApp-based maintenance reporting, verbal issue tracking, and handwritten external-staff entry/exit registers. It connects **Students**, **Maintenance Employees**, and **Hostel Administration** on a single real-time database with strict role-based access control, configurable SLA deadlines, automated multi-level escalation, confidential emergency reporting, external vendor tracking, and live administrative analytics.

The live database starts completely empty—every complaint, assignment, status transition, emergency alert, escalation, and external visit is generated exclusively through authenticated user actions.

---

## 2. Technology Stack & Rationale
- **Frontend**: React 19, TypeScript, Tailwind CSS v4 — strongly typed modular components, responsive sidebar layouts, and fast institutional UI.
- **Backend Server**: Node.js + Express (`server.ts`) — hosts deterministic SLA calculation, status transition verification, escalation evaluation endpoints, optional Gemini AI advisory triage, and serves the Vite SPA.
- **Database & Auth**: Firebase Firestore & Firebase Authentication — real-time synchronization (`onSnapshot`), server-side timestamps (`serverTimestamp()`), and cryptographic rule enforcement (`firestore.rules`).
- **File Storage**: Firebase Storage (`storage.rules`) — bounded image evidence uploads (`<= 5 MB`) for complaints and emergencies.
- **Backend Automation**: Firebase Cloud Functions (`functions/src/index.ts`) — scheduled `onSchedule('every 15 minutes')` escalation evaluator alongside the Admin/API evaluation sweep.
- **Optional AI Integration**: `@google/genai` (`gemini-4-hydrogen` via Interactions API) — optional advisory category & priority suggestion when `GEMINI_API_KEY` is configured. AI never auto-closes complaints or dismisses emergencies, and the system functions fully when AI is disabled.
- **Testing & Security Linting**: Vitest (`tests/hostelcare.test.ts`, `tests/firestore.rules.test.ts`) and `@firebase/eslint-plugin-security-rules`.

---

## 3. Application Architecture
- `src/App.tsx`: Authentication readiness gate, role resolution, and isolated role portals.
- `src/domain/types.ts` & `src/domain/workflow.ts`: Shared TypeScript contracts, field size bounds (synchronized with `firebase-blueprint.json`), status transition state machine, SLA math, escalation engine, and live analytics aggregator.
- `src/lib/firebase.ts` & `src/lib/hostelService.ts`: Firebase SDK initialization (`firestoreDatabaseId` explicit binding), startup connection test, structured `handleFirestoreError`, and atomic `writeBatch` Firestore operations.
- `src/components/StudentPortal.tsx`, `EmployeePortal.tsx`, `AdminPortal.tsx`, `AdminAnalytics.tsx`, `AdminExternalStaff.tsx`, `AdminEmergencies.tsx`: Dedicated role-specific interfaces.
- `server.ts`: Express server mounted with Vite middleware in dev and static `dist/` serving in production.
- `functions/src/index.ts`: Firebase Cloud Functions scheduled escalation job.

---

## 4. Installation Instructions
```bash
npm install
```

---

## 5. Environment Variable Configuration
Copy `.env.example` or configure secrets in your hosting environment:
- `GEMINI_API_KEY`: Optional server-side Gemini API key for advisory complaint categorization. Never exposed to the browser.
- `APP_URL`: Hosted application URL.
- `ENABLE_DEV_TEST_GENERATOR`: Optional development-only flag (`false` by default; strictly blocked when `NODE_ENV=production`).

---

## 6. Firebase Project Setup
1. Provision Firestore & Firebase Authentication.
2. In the **Firebase Console -> Authentication -> Sign-in method**, enable **Email/Password** (in addition to Google Sign-In if desired) so students, maintenance staff, and administrators can sign in with email and password.
3. Ensure `firebase-applet-config.json` contains your project credentials including `firestoreDatabaseId`.
4. Deploy Firestore & Storage rules:
   ```bash
   firebase deploy --only firestore:rules,storage
   ```
5. Deploy scheduled Cloud Functions (Blaze plan):
   ```bash
   cd functions && npm install && cd .. && firebase deploy --only functions
   ```

---

## 7. Database Structure
Defined canonically in `firebase-blueprint.json`:
1. `users/{userId}` + `users/{userId}/private/{docId}` (isolated PII)
2. `studentProfiles/{userId}`
3. `employeeProfiles/{employeeId}` + `employeeProfiles/{employeeId}/private/{docId}` (isolated PII)
4. `roleInvites/{inviteId}` (admin-issued invites for employee/admin onboarding)
5. `admins/{adminUid}` & `adminRecipients/{uid}`
6. `complaintCategories/{categoryId}`
7. `complaints/{complaintId}`
8. `complaints/{complaintId}/statusHistory/{historyId}` (append-only)
9. `complaints/{complaintId}/assignments/{assignmentId}`
10. `escalationRules/{ruleId}`
11. `escalationHistory/{escalationId}` (append-only)
12. `notifications/{notificationId}`
13. `emergencies/{emergencyId}`
14. `externalStaff/{staffId}`
15. `externalStaffVisits/{visitId}`
16. `auditLogs/{logId}` (append-only)
17. `studentIds/{rollKey}` (atomic unique Student ID registry)
18. `systemConfig/{configId}` (`adminSetup` one-time initial administrator lock)

---

## 8. Authentication Setup
- Users sign in via **Email & Password** (or optional Google Sign-In) on `/login`.
- **Protected Routing & Role Verification**: After authentication, users are routed strictly by their verified Firestore database role (`/student`, `/employee`, or `/admin`), cross-checked via `/api/auth/verify-role`. Students and employees are blocked from accessing administrator routes.
- **One-Time Initial Administrator Setup**: Public administrator registration is disabled by `firestore.rules`. On first deployment, when `systemConfig/adminSetup` does not yet exist, an authorized setup operator can use the **Initial Admin Setup** tab on the login screen once to provision the initial administrator account and permanently lock public admin creation.
- **Maintenance Employee Provisioning**: Administrators create Maintenance Staff accounts (full name, email, password, specialty, assigned maintenance categories, availability) directly in **Admin -> Employee Management** using a secondary Firebase Auth instance so the admin session remains active.
- **Student Registration**: Students can self-register via **Student Registration** on `/register` (or be created by an Administrator in **Student Directory**). Duplicate Student IDs are rejected atomically via `studentIds/{rollKey}`, and self-assignment to `admin` or `employee` is blocked by `firestore.rules`.

---

## 9. Complaint Category Configuration
Administrators manage categories in **Settings**:
- Add, edit, or deactivate categories (e.g., Electrical, Plumbing, Water supply, Cleaning, Wi-Fi, Furniture, Food, Other).
- Click **Initialize Standard Hostel Categories** in Settings for first-time setup of standard categories without creating any fake complaints.

---

## 10. Resolution Target Configuration
Each category defines `targetResolutionHours` and `ackThresholdHours`. When a student submits a complaint:
- `expectedResolutionAt = submittedAt + targetResolutionHours`
- `ackDeadlineAt = submittedAt + ackThresholdHours`

---

## 11. Escalation Threshold Configuration
In **Escalation Management**, admins configure per-category:
- **Level 1** (Maintenance Supervisor): Triggered if unacknowledged past `ackThresholdHours`.
- **Level 2** (Hostel Warden): Triggered if unresolved past `targetResolutionHours`.
- **Level 3** (Chief Warden): Triggered if unresolved more than 12 hours past `targetResolutionHours`.
- Automatic escalation stops once a complaint is `Resolved` or `Closed`, and `escalationHistory` prevents duplicate notifications for the same `(complaintId, level)`.

---

## 12. Role and Permission Explanation
- **Student**: Submit complaints/emergencies, upload evidence, track own complaints/timeline, edit own residency profile. Blocked by `firestore.rules` from reading other students' records or modifying complaint status.
- **Maintenance Employee**: View and update only complaints where `assignedEmployeeId == request.auth.uid`, transition `Assigned -> In Progress -> Resolved`, toggle own availability. Blocked from viewing unassigned complaints, emergencies, or external staff registers.
- **Hostel Administrator**: Full complaint triage, assignment, verification/closure, reopening, category/escalation configuration, employee management, emergency command desk, external staff register, analytics, and audit logs.

---

## 13. Testing Instructions
```bash
npm test          # Run automated Vitest unit, workflow, API, and rules verification suites
npm run lint      # TypeScript type-check
npm run lint:rules # Lint firestore.rules with @firebase/eslint-plugin-security-rules
```

---

## 14. Deployment Instructions
```bash
npm run build
npm start
```
Ensure `PORT=3000` (default) and production environment secrets (`GEMINI_API_KEY` if using optional AI triage) are set in the deployment environment.

---

## 15. Assumptions & Design Decisions
1. **No Pre-Seeded Complaints**: `complaints`, `emergencies`, and `externalStaffVisits` start completely empty. Admins can explicitly initialize category templates in Settings, never fictional complaint data.
2. **PII Split Collections**: User email/phone and employee contact records are stored in `private` subcollections readable only by the owner or admin.
3. **Confidential Emergency Isolation**: Sensitive reports hide student identity labels on admin lists (`Confidential Reporter`), log admin inspection events to `auditLogs`, and are completely inaccessible to maintenance employees.
4. **Dual Escalation Execution**: Scheduled Cloud Functions (`functions/src/index.ts`) handle unattended background sweeps when deployed, while the Express `/api/escalation/evaluate` + Admin portal sweep ensures live automated escalation inside web preview environments.
