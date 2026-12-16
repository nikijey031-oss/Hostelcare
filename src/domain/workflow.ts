import {
  ComplaintCategory,
  ComplaintRecord,
  ComplaintStatus,
  EmergencyReport,
  EmployeeProfile,
  EscalationHistoryEntry,
  EscalationRule,
  ExternalStaffVisit,
  FIELD_LIMITS,
  ID_PATTERN,
  PriorityLevel,
  UserRole,
} from './types.ts';

export function isValidEntityId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= FIELD_LIMITS.ID_MAX && ID_PATTERN.test(id);
}

export function clampString(value: string, maxLen: number): string {
  return (value ?? '').trim().slice(0, maxLen);
}

export function generateUniqueCode(prefix: string, existingCount = 0): string {
  const year = new Date().getFullYear();
  const seq = String(existingCount + 1).padStart(4, '0');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${year}-${seq}-${suffix}`;
}

export function calculateExpectedResolutionMs(submittedAtMs: number, targetResolutionHours: number): number {
  const safeHours = Math.max(0.5, targetResolutionHours);
  return submittedAtMs + Math.round(safeHours * 60 * 60 * 1000);
}

export function calculateAckDeadlineMs(submittedAtMs: number, ackThresholdHours: number): number {
  const safeHours = Math.max(0.25, ackThresholdHours);
  return submittedAtMs + Math.round(safeHours * 60 * 60 * 1000);
}

export function computeRuleBasedPriority(
  category?: Pick<ComplaintCategory, 'name' | 'targetResolutionHours'> | null
): PriorityLevel {
  if (!category) return 'MEDIUM';
  const name = category.name.toLowerCase();
  if (category.targetResolutionHours <= 6 || name.includes('water supply')) {
    return 'HIGH';
  }
  if (category.targetResolutionHours <= 24) {
    return 'MEDIUM';
  }
  return 'LOW';
}

const ADMIN_ALLOWED_TRANSITIONS: Record<ComplaintStatus, ComplaintStatus[]> = {
  Submitted: ['Acknowledged', 'Assigned', 'In Progress', 'Resolved', 'Closed'],
  Acknowledged: ['Assigned', 'In Progress', 'Resolved', 'Closed'],
  Assigned: ['In Progress', 'Resolved', 'Closed', 'Acknowledged'],
  'In Progress': ['Resolved', 'Closed', 'Assigned'],
  Resolved: ['Closed', 'Reopened'],
  Closed: ['Reopened'],
  Reopened: ['Acknowledged', 'Assigned', 'In Progress', 'Resolved', 'Closed'],
};

const EMPLOYEE_ALLOWED_TRANSITIONS: Record<ComplaintStatus, ComplaintStatus[]> = {
  Submitted: [],
  Acknowledged: [],
  Assigned: ['In Progress'],
  'In Progress': ['Resolved'],
  Resolved: [],
  Closed: [],
  Reopened: ['In Progress'],
};

export function validateStatusTransition(
  currentStatus: ComplaintStatus,
  nextStatus: ComplaintStatus,
  actorRole: UserRole
): { valid: boolean; reason?: string } {
  if (currentStatus === nextStatus) {
    return { valid: true };
  }

  if (actorRole === 'student') {
    return { valid: false, reason: 'Students cannot modify complaint status after submission.' };
  }

  if (actorRole === 'employee') {
    const allowed = EMPLOYEE_ALLOWED_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(nextStatus)) {
      return {
        valid: false,
        reason: `Maintenance employees cannot transition status from ${currentStatus} to ${nextStatus}.`,
      };
    }
    return { valid: true };
  }

  const allowedAdmin = ADMIN_ALLOWED_TRANSITIONS[currentStatus] || [];
  if (!allowedAdmin.includes(nextStatus)) {
    return {
      valid: false,
      reason: `Invalid administrative transition from ${currentStatus} to ${nextStatus}.`,
    };
  }
  return { valid: true };
}

export function canAccessComplaint(
  user: { uid: string; role: UserRole },
  complaint: Pick<ComplaintRecord, 'studentId' | 'assignedEmployeeId'>
): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'student') return complaint.studentId === user.uid;
  if (user.role === 'employee') return complaint.assignedEmployeeId === user.uid;
  return false;
}

export function canModifyComplaint(
  user: { uid: string; role: UserRole },
  complaint: Pick<ComplaintRecord, 'studentId' | 'assignedEmployeeId' | 'status'>
): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'student') return false;
  if (user.role === 'employee') {
    return complaint.assignedEmployeeId === user.uid && complaint.status !== 'Closed';
  }
  return false;
}

export function canAccessEmergency(
  user: { uid: string; role: UserRole },
  emergency: Pick<EmergencyReport, 'studentId'>
): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'student') return emergency.studentId === user.uid;
  // Maintenance employees never automatically receive access to sensitive emergency reports
  return false;
}

export const ROLE_HOME_PATHS: Record<UserRole, string> = {
  student: '/student',
  employee: '/employee',
  admin: '/admin',
};

const PUBLIC_AUTH_PATHS = new Set([
  '/login',
  '/login/student',
  '/login/employee',
  '/login/admin',
  '/register',
]);

export function resolveAuthorizedRoute(
  role: UserRole | null | undefined,
  pathname: string
): { targetPath: string; blockedUnauthorized: boolean } {
  if (!role) {
    const isPortalPath =
      pathname.startsWith('/admin') ||
      pathname.startsWith('/employee') ||
      pathname.startsWith('/student');
    return {
      targetPath: PUBLIC_AUTH_PATHS.has(pathname) ? pathname : '/login',
      blockedUnauthorized: isPortalPath,
    };
  }
  const home = ROLE_HOME_PATHS[role];
  const attemptingOtherRoleRoute =
    (pathname.startsWith('/admin') && role !== 'admin') ||
    (pathname.startsWith('/employee') && role !== 'employee') ||
    (pathname.startsWith('/student') && role !== 'student');

  if (attemptingOtherRoleRoute) {
    return { targetPath: home, blockedUnauthorized: true };
  }
  if (!pathname.startsWith(home)) {
    return { targetPath: home, blockedUnauthorized: false };
  }
  return { targetPath: pathname, blockedUnauthorized: false };
}

export function hasActiveExternalVisit(
  visits: Array<Pick<ExternalStaffVisit, 'staffId' | 'status'>>,
  staffId: string
): boolean {
  return visits.some((v) => v.staffId === staffId && v.status === 'Active');
}

export function isComplaintOverdue(complaint: ComplaintRecord, nowMs = Date.now()): boolean {
  if (complaint.status === 'Closed' || complaint.status === 'Resolved') {
    return false;
  }
  return nowMs > complaint.expectedResolutionAtMs;
}

export interface EscalationPlanItem {
  complaintId: string;
  complaintCode: string;
  previousLevel: number;
  newLevel: number;
  escalatedToRole: string;
  reason: string;
}

export function evaluateEscalations(
  complaints: ComplaintRecord[],
  rules: EscalationRule[],
  existingHistory: EscalationHistoryEntry[],
  nowMs = Date.now()
): EscalationPlanItem[] {
  const ruleByCategory = new Map<string, EscalationRule>();
  for (const r of rules) {
    ruleByCategory.set(r.categoryId, r);
  }

  const alreadyEscalatedKeys = new Set<string>();
  for (const entry of existingHistory) {
    alreadyEscalatedKeys.add(`${entry.complaintId}:${entry.newLevel}`);
  }

  const plans: EscalationPlanItem[] = [];

  for (const complaint of complaints) {
    // Stop automatic escalation once resolved or closed
    if (complaint.status === 'Closed' || complaint.status === 'Resolved') {
      continue;
    }

    const rule = ruleByCategory.get(complaint.categoryId);
    if (rule && !rule.autoEscalateEnabled) {
      continue;
    }

    const level1Title = rule?.level1Title || 'Maintenance Supervisor';
    const level2Title = rule?.level2Title || 'Hostel Warden';
    const level3Title = rule?.level3Title || 'Chief Warden';

    const ackDeadline = rule
      ? calculateAckDeadlineMs(complaint.createdAtMs, rule.ackThresholdHours)
      : complaint.ackDeadlineAtMs;

    const resolutionDeadline = rule
      ? calculateExpectedResolutionMs(complaint.createdAtMs, rule.resolutionTargetHours)
      : complaint.expectedResolutionAtMs;

    const severeOverdueMs = resolutionDeadline + 12 * 60 * 60 * 1000;

    let targetLevel = complaint.escalationLevel;
    let escalatedToRole = '';
    let reason = '';

    // Level 1: Unacknowledged past ack threshold
    if (
      complaint.escalationLevel < 1 &&
      complaint.status === 'Submitted' &&
      nowMs > ackDeadline
    ) {
      targetLevel = 1;
      escalatedToRole = level1Title;
      reason = `Complaint ${complaint.complaintCode} was not acknowledged within the configured acknowledgement threshold.`;
    }
    // Level 2: Unresolved past target resolution time
    if (
      complaint.escalationLevel < 2 &&
      nowMs > resolutionDeadline
    ) {
      targetLevel = 2;
      escalatedToRole = level2Title;
      reason = `Complaint ${complaint.complaintCode} exceeded its expected resolution deadline.`;
    }
    // Level 3: Severely overdue (> 12h past resolution target)
    if (
      complaint.escalationLevel < 3 &&
      nowMs > severeOverdueMs
    ) {
      targetLevel = 3;
      escalatedToRole = level3Title;
      reason = `Complaint ${complaint.complaintCode} remains unresolved more than 12 hours past its target resolution time.`;
    }

    if (
      targetLevel > complaint.escalationLevel &&
      !alreadyEscalatedKeys.has(`${complaint.id}:${targetLevel}`)
    ) {
      plans.push({
        complaintId: complaint.id,
        complaintCode: complaint.complaintCode,
        previousLevel: complaint.escalationLevel,
        newLevel: targetLevel,
        escalatedToRole,
        reason,
      });
    }
  }

  return plans;
}

export interface HostelAnalyticsSummary {
  totalComplaints: number;
  byCategory: Array<{ category: string; count: number }>;
  byStatus: Array<{ status: ComplaintStatus; count: number }>;
  monthlyTrends: Array<{ month: string; submitted: number; resolved: number; overdue: number }>;
  averageResolutionHours: number | null;
  overdueCount: number;
  employeePerformance: Array<{
    employeeId: string;
    employeeName: string;
    assignedActive: number;
    completedTotal: number;
    avgResolutionHours: number | null;
  }>;
  emergencyMetrics: {
    total: number;
    activeCritical: number;
    activeHigh: number;
    unacknowledged: number;
    avgResponseMinutes: number | null;
  };
  externalStaffInsideCount: number;
}

export function calculateAnalytics(
  complaints: ComplaintRecord[],
  emergencies: EmergencyReport[],
  employees: EmployeeProfile[],
  visits: ExternalStaffVisit[],
  nowMs = Date.now()
): HostelAnalyticsSummary {
  const categoryMap = new Map<string, number>();
  const statusCounts: Record<ComplaintStatus, number> = {
    Submitted: 0,
    Acknowledged: 0,
    Assigned: 0,
    'In Progress': 0,
    Resolved: 0,
    Closed: 0,
    Reopened: 0,
  };
  const monthMap = new Map<string, { submitted: number; resolved: number; overdue: number }>();

  let resolvedDurationSumMs = 0;
  let resolvedDurationCount = 0;
  let overdueCount = 0;

  for (const c of complaints) {
    categoryMap.set(c.categoryName, (categoryMap.get(c.categoryName) ?? 0) + 1);
    statusCounts[c.status] = (statusCounts[c.status] ?? 0) + 1;

    const overdue = isComplaintOverdue(c, nowMs);
    if (overdue) overdueCount++;

    const createdDate = new Date(c.createdAtMs);
    const monthKey = `${createdDate.getFullYear()}-${String(createdDate.getMonth() + 1).padStart(2, '0')}`;
    const bucket = monthMap.get(monthKey) ?? { submitted: 0, resolved: 0, overdue: 0 };
    bucket.submitted += 1;
    if (c.status === 'Resolved' || c.status === 'Closed') {
      bucket.resolved += 1;
    }
    if (overdue) {
      bucket.overdue += 1;
    }
    monthMap.set(monthKey, bucket);

    if (c.resolvedAtMs && c.resolvedAtMs >= c.createdAtMs) {
      resolvedDurationSumMs += c.resolvedAtMs - c.createdAtMs;
      resolvedDurationCount += 1;
    }
  }

  const byCategory = Array.from(categoryMap.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);

  const byStatus = (Object.keys(statusCounts) as ComplaintStatus[]).map((status) => ({
    status,
    count: statusCounts[status],
  }));

  const monthlyTrends = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, counts]) => ({ month, ...counts }));

  const averageResolutionHours =
    resolvedDurationCount > 0
      ? Number((resolvedDurationSumMs / resolvedDurationCount / (1000 * 60 * 60)).toFixed(1))
      : null;

  const employeePerformance = employees.map((emp) => {
    const empUid = emp.uid || emp.id;
    const empComplaints = complaints.filter(
      (c) => c.assignedEmployeeId === empUid || c.resolvedByEmployeeId === empUid
    );
    const assignedActive = empComplaints.filter(
      (c) => c.status !== 'Resolved' && c.status !== 'Closed'
    ).length;
    const completed = empComplaints.filter(
      (c) => c.status === 'Resolved' || c.status === 'Closed'
    );
    let empDurationSum = 0;
    let empDurationCount = 0;
    for (const item of completed) {
      if (item.resolvedAtMs && item.resolvedAtMs >= item.createdAtMs) {
        empDurationSum += item.resolvedAtMs - item.createdAtMs;
        empDurationCount += 1;
      }
    }
    return {
      employeeId: emp.id,
      employeeName: emp.fullName,
      assignedActive,
      completedTotal: completed.length,
      avgResolutionHours:
        empDurationCount > 0
          ? Number((empDurationSum / empDurationCount / (1000 * 60 * 60)).toFixed(1))
          : null,
    };
  });

  let emergencyResponseSumMs = 0;
  let emergencyResponseCount = 0;
  for (const e of emergencies) {
    if (e.acknowledgedAtMs && e.acknowledgedAtMs >= e.createdAtMs) {
      emergencyResponseSumMs += e.acknowledgedAtMs - e.createdAtMs;
      emergencyResponseCount += 1;
    }
  }

  const emergencyMetrics = {
    total: emergencies.length,
    activeCritical: emergencies.filter(
      (e) => e.priority === 'CRITICAL' && e.status !== 'Resolved' && e.status !== 'Closed'
    ).length,
    activeHigh: emergencies.filter(
      (e) => e.priority === 'HIGH' && e.status !== 'Resolved' && e.status !== 'Closed'
    ).length,
    unacknowledged: emergencies.filter((e) => e.status === 'Reported').length,
    avgResponseMinutes:
      emergencyResponseCount > 0
        ? Math.round(emergencyResponseSumMs / emergencyResponseCount / (1000 * 60))
        : null,
  };

  const externalStaffInsideCount = visits.filter((v) => v.status === 'Active').length;

  return {
    totalComplaints: complaints.length,
    byCategory,
    byStatus,
    monthlyTrends,
    averageResolutionHours,
    overdueCount,
    employeePerformance,
    emergencyMetrics,
    externalStaffInsideCount,
  };
}
