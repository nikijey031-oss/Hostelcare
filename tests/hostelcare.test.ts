import { describe, expect, it } from 'vitest';
import {
  calculateAckDeadlineMs,
  calculateAnalytics,
  calculateExpectedResolutionMs,
  canAccessComplaint,
  canAccessEmergency,
  canModifyComplaint,
  computeRuleBasedPriority,
  evaluateEscalations,
  generateUniqueCode,
  hasActiveExternalVisit,
  isComplaintOverdue,
  resolveAuthorizedRoute,
  validateStatusTransition,
} from '../src/domain/workflow.ts';
import type {
  ComplaintRecord,
  EmergencyReport,
  EscalationHistoryEntry,
  EscalationRule,
  ExternalStaffVisit,
} from '../src/domain/types.ts';
import { createApp } from '../server.ts';

function makeComplaint(overrides: Partial<ComplaintRecord> = {}): ComplaintRecord {
  const created = 1_700_000_000_000;
  return {
    id: 'cmp_1',
    complaintCode: 'HC-2026-0001-ABCD',
    studentId: 'student_1',
    studentName: 'Aarav Patel',
    title: 'Ceiling fan not working',
    categoryId: 'cat_electrical',
    categoryName: 'Electrical issues',
    description: 'Ceiling fan stopped spinning in Room 204.',
    hostelName: 'Boys Hostel',
    floor: '2',
    roomOrArea: 'Room 204',
    status: 'Submitted',
    priority: 'MEDIUM',
    expectedResolutionAtMs: calculateExpectedResolutionMs(created, 12),
    ackDeadlineAtMs: calculateAckDeadlineMs(created, 2),
    escalationLevel: 0,
    lastUpdatedBy: 'student_1',
    createdAtMs: created,
    updatedAtMs: created,
    ...overrides,
  };
}

function makeEmergency(overrides: Partial<EmergencyReport> = {}): EmergencyReport {
  const created = 1_700_000_000_000;
  return {
    id: 'emg_1',
    emergencyCode: 'EMG-2026-0001-XYZ1',
    studentId: 'student_1',
    reporterLabel: 'Confidential Reporter',
    isConfidential: true,
    category: 'Personal safety concerns',
    title: 'Corridor security lock damaged',
    description: 'Main rear staircase access door lock is broken.',
    location: 'Block B Ground Exit',
    priority: 'CRITICAL',
    status: 'Reported',
    createdAtMs: created,
    updatedAtMs: created,
    ...overrides,
  };
}

describe('HostelCare Authentication & Authorization RBAC', () => {
  it('allows students to view only their own complaints and blocks other students', () => {
    const c = makeComplaint({ studentId: 'student_1', assignedEmployeeId: 'emp_1' });
    expect(canAccessComplaint({ uid: 'student_1', role: 'student' }, c)).toBe(true);
    expect(canAccessComplaint({ uid: 'student_2', role: 'student' }, c)).toBe(false);
    expect(canModifyComplaint({ uid: 'student_1', role: 'student' }, c)).toBe(false);
  });

  it('restricts maintenance employees strictly to assigned, non-closed complaints', () => {
    const c = makeComplaint({ assignedEmployeeId: 'emp_1', status: 'Assigned' });
    expect(canAccessComplaint({ uid: 'emp_1', role: 'employee' }, c)).toBe(true);
    expect(canAccessComplaint({ uid: 'emp_2', role: 'employee' }, c)).toBe(false);
    expect(canModifyComplaint({ uid: 'emp_1', role: 'employee' }, c)).toBe(true);
    expect(canModifyComplaint({ uid: 'emp_2', role: 'employee' }, c)).toBe(false);

    const closed = makeComplaint({ assignedEmployeeId: 'emp_1', status: 'Closed' });
    expect(canModifyComplaint({ uid: 'emp_1', role: 'employee' }, closed)).toBe(false);
  });

  it('grants hostel administrators full complaint and emergency access', () => {
    const c = makeComplaint();
    const e = makeEmergency();
    expect(canAccessComplaint({ uid: 'admin_1', role: 'admin' }, c)).toBe(true);
    expect(canModifyComplaint({ uid: 'admin_1', role: 'admin' }, c)).toBe(true);
    expect(canAccessEmergency({ uid: 'admin_1', role: 'admin' }, e)).toBe(true);
  });

  it('blocks unauthorized role status transitions', () => {
    expect(validateStatusTransition('Submitted', 'Closed', 'student').valid).toBe(false);
    expect(validateStatusTransition('Submitted', 'Assigned', 'employee').valid).toBe(false);
    expect(validateStatusTransition('Closed', 'In Progress', 'employee').valid).toBe(false);
    expect(validateStatusTransition('Assigned', 'Closed', 'employee').valid).toBe(false);
  });

  it('enforces protected route redirection strictly by verified role', () => {
    expect(resolveAuthorizedRoute(null, '/admin')).toEqual({
      targetPath: '/login',
      blockedUnauthorized: true,
    });
    expect(resolveAuthorizedRoute('student', '/admin')).toEqual({
      targetPath: '/student',
      blockedUnauthorized: true,
    });
    expect(resolveAuthorizedRoute('employee', '/admin')).toEqual({
      targetPath: '/employee',
      blockedUnauthorized: true,
    });
    expect(resolveAuthorizedRoute('student', '/employee')).toEqual({
      targetPath: '/student',
      blockedUnauthorized: true,
    });
    expect(resolveAuthorizedRoute('admin', '/admin')).toEqual({
      targetPath: '/admin',
      blockedUnauthorized: false,
    });
    expect(resolveAuthorizedRoute(null, '/login/student')).toEqual({
      targetPath: '/login/student',
      blockedUnauthorized: false,
    });
    expect(resolveAuthorizedRoute(null, '/login/employee')).toEqual({
      targetPath: '/login/employee',
      blockedUnauthorized: false,
    });
    expect(resolveAuthorizedRoute(null, '/login/admin')).toEqual({
      targetPath: '/login/admin',
      blockedUnauthorized: false,
    });
    expect(resolveAuthorizedRoute(null, '/register')).toEqual({
      targetPath: '/register',
      blockedUnauthorized: false,
    });
    expect(resolveAuthorizedRoute('student', '/login/admin')).toEqual({
      targetPath: '/student',
      blockedUnauthorized: false,
    });
  });

  it('computes rule-based complaint priority from category SLA and issue type', () => {
    expect(computeRuleBasedPriority({ name: 'Water supply issues', targetResolutionHours: 12 })).toBe('HIGH');
    expect(computeRuleBasedPriority({ name: 'Electrical issues', targetResolutionHours: 6 })).toBe('HIGH');
    expect(computeRuleBasedPriority({ name: 'Plumbing leaks', targetResolutionHours: 12 })).toBe('MEDIUM');
    expect(computeRuleBasedPriority({ name: 'Furniture repairs', targetResolutionHours: 48 })).toBe('LOW');
  });
});

describe('HostelCare Complaint Lifecycle & SLA Calculation', () => {
  it('generates unique complaint IDs and accurate expected resolution timestamps', () => {
    const id1 = generateUniqueCode('HC', 0);
    const id2 = generateUniqueCode('HC', 1);
    expect(id1).toMatch(/^HC-\d{4}-0001-/);
    expect(id2).toMatch(/^HC-\d{4}-0002-/);
    expect(id1).not.toBe(id2);

    const base = 1_700_000_000_000;
    expect(calculateExpectedResolutionMs(base, 12)).toBe(base + 12 * 3_600_000);
    expect(calculateAckDeadlineMs(base, 2)).toBe(base + 2 * 3_600_000);
  });

  it('enforces full lifecycle transitions and admin reopening', () => {
    expect(validateStatusTransition('Submitted', 'Acknowledged', 'admin').valid).toBe(true);
    expect(validateStatusTransition('Submitted', 'Resolved', 'admin').valid).toBe(true);
    expect(validateStatusTransition('Acknowledged', 'Assigned', 'admin').valid).toBe(true);
    expect(validateStatusTransition('Assigned', 'In Progress', 'employee').valid).toBe(true);
    expect(validateStatusTransition('In Progress', 'Resolved', 'employee').valid).toBe(true);
    expect(validateStatusTransition('Resolved', 'Closed', 'admin').valid).toBe(true);
    expect(validateStatusTransition('Closed', 'Reopened', 'admin').valid).toBe(true);
    expect(validateStatusTransition('Reopened', 'In Progress', 'employee').valid).toBe(true);
  });

  it('starts analytics at zero when database is empty and computes live metrics from records', () => {
    const empty = calculateAnalytics([], [], [], []);
    expect(empty.totalComplaints).toBe(0);
    expect(empty.overdueCount).toBe(0);
    expect(empty.averageResolutionHours).toBeNull();
    expect(empty.externalStaffInsideCount).toBe(0);

    const base = 1_700_000_000_000;
    const resolved = makeComplaint({
      status: 'Resolved',
      createdAtMs: base,
      resolvedAtMs: base + 4 * 3_600_000,
    });
    const active = makeComplaint({
      id: 'cmp_2',
      status: 'Assigned',
      createdAtMs: base,
      expectedResolutionAtMs: base + 6 * 3_600_000,
    });
    const summary = calculateAnalytics([resolved, active], [], [], [], base + 10 * 3_600_000);
    expect(summary.totalComplaints).toBe(2);
    expect(summary.averageResolutionHours).toBe(4);
    expect(summary.overdueCount).toBe(1);
  });
});

describe('HostelCare Automated Escalation Engine', () => {
  const base = 1_700_000_000_000;
  const rules: EscalationRule[] = [
    {
      id: 'rule_cat_electrical',
      categoryId: 'cat_electrical',
      categoryName: 'Electrical issues',
      ackThresholdHours: 2,
      resolutionTargetHours: 12,
      level1Title: 'Maintenance Supervisor',
      level2Title: 'Hostel Warden',
      level3Title: 'Chief Warden',
      autoEscalateEnabled: true,
      updatedAtMs: base,
    },
  ];

  it('detects missed acknowledgement threshold (Level 1)', () => {
    const c = makeComplaint({ createdAtMs: base, status: 'Submitted', escalationLevel: 0 });
    const plans = evaluateEscalations([c], rules, [], base + 3 * 3_600_000);
    expect(plans).toHaveLength(1);
    expect(plans[0].newLevel).toBe(1);
    expect(plans[0].escalatedToRole).toBe('Maintenance Supervisor');
  });

  it('detects missed resolution target (Level 2) and severe overdue (Level 3)', () => {
    const c = makeComplaint({ createdAtMs: base, status: 'In Progress', escalationLevel: 1 });
    const level2Plans = evaluateEscalations([c], rules, [], base + 14 * 3_600_000);
    expect(level2Plans).toHaveLength(1);
    expect(level2Plans[0].newLevel).toBe(2);
    expect(level2Plans[0].escalatedToRole).toBe('Hostel Warden');

    const level3Plans = evaluateEscalations([c], rules, [], base + 26 * 3_600_000);
    expect(level3Plans).toHaveLength(1);
    expect(level3Plans[0].newLevel).toBe(3);
    expect(level3Plans[0].escalatedToRole).toBe('Chief Warden');
  });

  it('prevents duplicate escalations and stops escalation after closure or resolution', () => {
    const c = makeComplaint({ createdAtMs: base, status: 'Submitted', escalationLevel: 0 });
    const existingHistory: EscalationHistoryEntry[] = [
      {
        id: 'esc_1',
        complaintId: 'cmp_1',
        complaintCode: c.complaintCode,
        previousLevel: 0,
        newLevel: 1,
        escalatedToRole: 'Maintenance Supervisor',
        reason: 'Already sent',
        triggeredBy: 'auto',
        triggeredByUid: 'admin_1',
        createdAtMs: base + 2.5 * 3_600_000,
      },
    ];
    const dupCheck = evaluateEscalations([c], rules, existingHistory, base + 3 * 3_600_000);
    expect(dupCheck).toHaveLength(0);

    const closed = makeComplaint({ createdAtMs: base, status: 'Closed', escalationLevel: 0 });
    expect(evaluateEscalations([closed], rules, [], base + 40 * 3_600_000)).toHaveLength(0);
    expect(isComplaintOverdue(closed, base + 40 * 3_600_000)).toBe(false);
  });
});

describe('HostelCare Emergency Privacy & External Staff Management', () => {
  it('protects sensitive emergency reports from employees and unrelated students', () => {
    const e = makeEmergency({ studentId: 'student_1', isConfidential: true });
    expect(canAccessEmergency({ uid: 'student_1', role: 'student' }, e)).toBe(true);
    expect(canAccessEmergency({ uid: 'student_2', role: 'student' }, e)).toBe(false);
    expect(canAccessEmergency({ uid: 'emp_1', role: 'employee' }, e)).toBe(false);
    expect(canAccessEmergency({ uid: 'admin_1', role: 'admin' }, e)).toBe(true);
  });

  it('prevents duplicate active external staff entries until exit is recorded', () => {
    const visits: ExternalStaffVisit[] = [
      {
        id: 'vis_1',
        staffId: 'ext_1',
        staffName: 'Ramesh Verma',
        organization: 'Metro Power Services',
        contactNumber: '+15550112',
        purpose: 'Transformer check',
        hostelArea: 'Block A Substation',
        entryDate: '2026-12-15',
        entryTimeMs: 1_700_000_000_000,
        status: 'Active',
        registeredByUid: 'admin_1',
        createdAtMs: 1_700_000_000_000,
        updatedAtMs: 1_700_000_000_000,
      },
    ];

    expect(hasActiveExternalVisit(visits, 'ext_1')).toBe(true);
    expect(hasActiveExternalVisit(visits, 'ext_2')).toBe(false);

    const completedVisits: ExternalStaffVisit[] = [
      { ...visits[0], status: 'Completed', exitTimeMs: 1_700_003_600_000 },
    ];
    expect(hasActiveExternalVisit(completedVisits, 'ext_1')).toBe(false);
  });
});

describe('HostelCare Backend API Routes', () => {
  it('blocks dev test-data generator by default and validates SLA/transitions', async () => {
    const app = createApp();
    const server = app.listen(0);
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      expect(healthRes.status).toBe(200);
      const health = await healthRes.json();
      expect(health.devTestGeneratorEnabled).toBe(false);

      const devRes = await fetch(`${baseUrl}/api/dev/generate-test-payload`, { method: 'POST' });
      expect(devRes.status).toBe(403);

      const slaRes = await fetch(`${baseUrl}/api/complaints/calculate-sla`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submittedAtMs: 1_700_000_000_000,
          targetResolutionHours: 12,
          ackThresholdHours: 2,
        }),
      });
      expect(slaRes.status).toBe(200);
      const sla = await slaRes.json();
      expect(sla.expectedResolutionAtMs).toBe(1_700_000_000_000 + 12 * 3_600_000);

      const badTrans = await fetch(`${baseUrl}/api/complaints/validate-transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentStatus: 'Submitted',
          nextStatus: 'Closed',
          actorRole: 'student',
        }),
      });
      expect(badTrans.status).toBe(403);

      const noAuthVerify = await fetch(`${baseUrl}/api/auth/verify-role`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      expect(noAuthVerify.status).toBe(401);

      const badAuthVerify = await fetch(`${baseUrl}/api/auth/verify-role`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer invalid.jwt.token',
        },
      });
      expect(badAuthVerify.status).toBe(401);
    } finally {
      server.close();
    }
  });
});
