import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

describe('Firestore Security Rules & Blueprint Verification (Dirty Dozen Invariants)', () => {
  const rules = readFileSync(rulesPath, 'utf-8');
  const blueprint = JSON.parse(readFileSync(blueprintPath, 'utf-8'));

  it('enforces rules_version 2 and global default-deny catch-all', () => {
    expect(rules).toContain("rules_version = '2';");
    expect(rules).toContain('match /{document=**} {\n      allow read, write: if false;\n    }');
  });

  it('covers every collection path declared in firebase-blueprint.json', () => {
    const collectionMatches = [
      'match /systemConfig/{configId}',
      'match /studentIds/{rollKey}',
      'match /users/{userId}',
      'match /private/{docId}',
      'match /studentProfiles/{userId}',
      'match /employeeProfiles/{employeeId}',
      'match /roleInvites/{inviteId}',
      'match /complaintCategories/{categoryId}',
      'match /complaints/{complaintId}',
      'match /statusHistory/{historyId}',
      'match /assignments/{assignmentId}',
      'match /escalationRules/{ruleId}',
      'match /escalationHistory/{escalationId}',
      'match /notifications/{notificationId}',
      'match /emergencies/{emergencyId}',
      'match /externalStaff/{staffId}',
      'match /externalStaffVisits/{visitId}',
      'match /auditLogs/{logId}',
    ];
    for (const m of collectionMatches) {
      expect(rules).toContain(m);
    }
    expect(Object.keys(blueprint.firestore).length).toBeGreaterThanOrEqual(18);
  });

  it('prevents self-assigned admin/employee roles, duplicate student IDs, and shadow fields', () => {
    expect(rules).toContain('request.auth.token.email_verified == true');
    expect(rules).toContain('isInitialAdminBootstrap()');
    expect(rules).toContain('!exists(/databases/$(database)/documents/studentIds/$(rollKey))');
    expect(rules).toContain("incoming().role == 'student'");
    expect(rules).toContain('data.assignedCategories.size() <= 20');
    expect(rules).toContain('data.keys().hasAll(');
    expect(rules).toContain('data.keys().hasOnly(');
    expect(rules).toContain('affectedKeys().hasOnly(');
  });

  it('enforces temporal integrity, ID hardening, terminal locking, and append-only audit trails', () => {
    expect(rules).toContain('request.time');
    expect(rules).toContain("id.matches('^[a-zA-Z0-9_\\\\-]+$')");
    expect(rules).toContain("existing().status != 'Closed' || isAdmin()");
    expect(rules).toContain('allow update, delete: if false;');
  });

  it('isolates emergencies from employees and restricts external staff register to admins', () => {
    const emergenciesSection = rules.slice(rules.indexOf('match /emergencies/{emergencyId}'));
    expect(emergenciesSection.slice(0, 600)).not.toContain('isEmployee()');
    const externalSection = rules.slice(rules.indexOf('match /externalStaff/{staffId}'));
    expect(externalSection.slice(0, 300)).toContain('allow get, list: if isAdmin();');
  });

  it('supports hostelName (with backward-compatible hostelBlock fallback) on students and complaints', () => {
    expect(rules).toContain("('hostelName' in data || 'hostelBlock' in data)");
    expect(blueprint.entities.StudentProfile.properties.hostelName).toBeDefined();
    expect(blueprint.entities.Complaint.properties.hostelName).toBeDefined();

    const domainTypes = readFileSync(path.resolve(process.cwd(), 'src/domain/types.ts'), 'utf-8');
    expect(domainTypes).not.toContain('HOSTEL_NAMES');
  });

  it('requires active employee profile and verified email invite for Maintenance Google Sign-In provisioning', () => {
    expect(rules).toContain('employeeProfiles/$(get(/databases/$(database)/documents/roleInvites/$(incoming().inviteId)).data.employeeProfileId)).data.active == true');
    expect(rules).toContain('getAfter(/databases/$(database)/documents/users/$(request.auth.uid)).data.role == \'employee\'');
  });
});
