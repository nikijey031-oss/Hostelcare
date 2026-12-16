export type UserRole = 'student' | 'employee' | 'admin';

export type ComplaintStatus =
  | 'Submitted'
  | 'Acknowledged'
  | 'Assigned'
  | 'In Progress'
  | 'Resolved'
  | 'Closed'
  | 'Reopened';

export type PriorityLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export type EmployeeAvailability = 'Available' | 'Busy' | 'Off Duty';

export type EmergencyStatus =
  | 'Reported'
  | 'Acknowledged'
  | 'Investigating'
  | 'Resolved'
  | 'Closed';

export type NotificationType = 'complaint' | 'escalation' | 'emergency' | 'system';

export const FIELD_LIMITS = {
  ID_MAX: 128,
  NAME_MAX: 120,
  TITLE_MAX: 160,
  DESC_MAX: 3000,
  REMARKS_MAX: 1000,
  HOSTEL_NAME_MAX: 60,
  BLOCK_MAX: 60,
  FLOOR_MAX: 30,
  ROOM_MAX: 80,
  LOCATION_MAX: 140,
  PHONE_MAX: 32,
  PURPOSE_MAX: 300,
  EMAIL_MAX: 200,
  IMAGE_URL_MAX: 2000,
} as const;

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export const EMERGENCY_CATEGORIES = [
  'Electrical hazards',
  'Fire and smoke emergencies',
  'Major water leakage or flooding',
  'Security concerns',
  'Health and sanitation emergencies',
  'Harassment and bullying',
  'Personal safety concerns',
  'Other urgent situations',
] as const;

export const DEFAULT_CATEGORY_TEMPLATES: Array<{
  id: string;
  name: string;
  description: string;
  targetResolutionHours: number;
  ackThresholdHours: number;
}> = [
  {
    id: 'cat_electrical',
    name: 'Electrical issues',
    description: 'Power outages, faulty switches, wiring sparks, lighting, and fans.',
    targetResolutionHours: 12,
    ackThresholdHours: 2,
  },
  {
    id: 'cat_plumbing',
    name: 'Plumbing issues',
    description: 'Leaking taps, blocked drains, washroom fixtures, and pipe repairs.',
    targetResolutionHours: 12,
    ackThresholdHours: 2,
  },
  {
    id: 'cat_water_supply',
    name: 'Water supply',
    description: 'Drinking water coolers, overhead tank supply, and low pressure.',
    targetResolutionHours: 6,
    ackThresholdHours: 1,
  },
  {
    id: 'cat_cleaning',
    name: 'Cleaning and sanitation',
    description: 'Corridor hygiene, waste collection, washroom sanitization, and pest control.',
    targetResolutionHours: 24,
    ackThresholdHours: 4,
  },
  {
    id: 'cat_wifi',
    name: 'Wi-Fi and internet',
    description: 'Router downtime, LAN port failures, and hostel network dead zones.',
    targetResolutionHours: 24,
    ackThresholdHours: 4,
  },
  {
    id: 'cat_furniture',
    name: 'Furniture and room maintenance',
    description: 'Beds, study desks, cupboards, door locks, and window latches.',
    targetResolutionHours: 48,
    ackThresholdHours: 6,
  },
  {
    id: 'cat_food',
    name: 'Food-related issues',
    description: 'Mess hygiene, dining equipment, water quality, and meal service.',
    targetResolutionHours: 12,
    ackThresholdHours: 2,
  },
  {
    id: 'cat_other',
    name: 'Other maintenance problems',
    description: 'General hostel infrastructure and miscellaneous repairs.',
    targetResolutionHours: 48,
    ackThresholdHours: 8,
  },
];

export interface UserProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  inviteId?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface StudentProfile {
  uid: string;
  fullName: string;
  rollNumber: string;
  hostelName: string;
  hostelBlock?: string;
  floor: string;
  roomNumber: string;
  email?: string;
  phone?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface EmployeeProfile {
  id: string;
  uid?: string;
  fullName: string;
  specialty: string;
  assignedCategories?: string[];
  availability: EmployeeAvailability;
  assignedCount: number;
  completedCount: number;
  active: boolean;
  email?: string;
  phone?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface RoleInvite {
  id: string;
  emailLower: string;
  role: 'employee' | 'admin';
  fullName: string;
  employeeProfileId?: string;
  claimedByUid?: string;
  createdByUid: string;
  createdAtMs: number;
}

export interface ComplaintCategory {
  id: string;
  name: string;
  description?: string;
  targetResolutionHours: number;
  ackThresholdHours: number;
  isActive: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ComplaintRecord {
  id: string;
  complaintCode: string;
  studentId: string;
  studentName: string;
  title: string;
  categoryId: string;
  categoryName: string;
  description: string;
  hostelName: string;
  hostelBlock?: string;
  floor: string;
  roomOrArea: string;
  imageUrl?: string;
  status: ComplaintStatus;
  priority: PriorityLevel;
  assignedEmployeeId?: string;
  assignedEmployeeName?: string;
  expectedResolutionAtMs: number;
  ackDeadlineAtMs: number;
  escalationLevel: number;
  lastEscalatedAtMs?: number;
  adminRemarks?: string;
  employeeRemarks?: string;
  acknowledgedAtMs?: number;
  assignedAtMs?: number;
  inProgressAtMs?: number;
  resolvedAtMs?: number;
  closedAtMs?: number;
  resolvedByEmployeeId?: string;
  lastUpdatedBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface StatusHistoryEntry {
  id: string;
  complaintId: string;
  previousStatus: string;
  newStatus: ComplaintStatus;
  performedByUid: string;
  performedByName: string;
  performedByRole: UserRole | 'system';
  remarks?: string;
  createdAtMs: number;
}

export interface EscalationRule {
  id: string;
  categoryId: string;
  categoryName: string;
  ackThresholdHours: number;
  resolutionTargetHours: number;
  level1Title: string;
  level2Title: string;
  level3Title: string;
  autoEscalateEnabled: boolean;
  updatedAtMs: number;
}

export interface EscalationHistoryEntry {
  id: string;
  complaintId: string;
  complaintCode: string;
  previousLevel: number;
  newLevel: number;
  escalatedToRole: string;
  reason: string;
  triggeredBy: 'auto' | 'manual';
  triggeredByUid: string;
  createdAtMs: number;
}

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  recipientRole: UserRole;
  title: string;
  message: string;
  type: NotificationType;
  entityId?: string;
  isRead: boolean;
  createdAtMs: number;
}

export interface EmergencyReport {
  id: string;
  emergencyCode: string;
  studentId: string;
  reporterLabel: string;
  isConfidential: boolean;
  category: string;
  title: string;
  description: string;
  location: string;
  priority: PriorityLevel;
  status: EmergencyStatus;
  assignedPersonnelName?: string;
  resolutionNotes?: string;
  imageUrl?: string;
  acknowledgedAtMs?: number;
  resolvedAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ExternalStaffRecord {
  id: string;
  fullName: string;
  organization: string;
  contactNumber: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ExternalStaffVisit {
  id: string;
  staffId: string;
  staffName: string;
  organization: string;
  contactNumber: string;
  purpose: string;
  hostelArea: string;
  authorizedByStaff?: string;
  entryDate: string;
  entryTimeMs: number;
  exitTimeMs?: number;
  status: 'Active' | 'Completed';
  registeredByUid: string;
  exitRecordedByUid?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole | 'system';
  action: string;
  targetCollection: string;
  targetId: string;
  details?: string;
  createdAtMs: number;
}
