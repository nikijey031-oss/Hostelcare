# HostelCare Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity & Role Integrity**: A user cannot self-assign `admin` or `employee` roles during registration (`users/{userId}` creation). Self-registration allows `role == 'student'` only, unless claiming an existing admin-issued `roleInvites` document matching `request.auth.token.email` with `email_verified == true`.
2. **Complaint Ownership & Privacy**: Students can only read and create complaints where `studentId == request.auth.uid`. Students can never read, list, or modify another student's complaint.
3. **Employee Scope Isolation**: Maintenance employees can only read and update complaints explicitly assigned to their `uid` (`assignedEmployeeId == request.auth.uid`), and can only transition `status` between `Assigned -> In Progress -> Resolved` while updating `employeeRemarks`, `resolvedByEmployeeId`, `resolvedAt`, `inProgressAt`, `lastUpdatedBy`, and `updatedAt`.
4. **Immutable Status History & Audit Trail**: `complaints/{complaintId}/statusHistory`, `escalationHistory`, and `auditLogs` are strictly append-only (`allow update, delete: if false`).
5. **Terminal State Locking**: Once a complaint reaches `status == 'Closed'`, employees cannot modify it; only an Admin can reopen (`Reopened`) or edit it.
6. **Sensitive Emergency Isolation**: `emergencies/{emergencyId}` can only be read by the submitting student (`studentId == request.auth.uid`) or an authorized `admin`. Maintenance employees cannot list or read emergency reports, protecting confidential/harassment/safety complaints.
7. **External Staff Register Isolation**: `externalStaff` and `externalStaffVisits` are strictly admin-only.
8. **PII Isolation**: User email/phone (`users/{userId}/private/{docId}`) and employee contact (`employeeProfiles/{employeeId}/private/{docId}`) are readable only by the document owner or an Admin.
9. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps on write must match `request.time`.
10. **Path Variable & Payload Size Hardening**: All document IDs match `^[a-zA-Z0-9_\\-]+$` (`<= 128` chars), and all strings enforce strict `maxLength` bounds.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Privilege Escalation on Registration**: Student creates `/users/uid1` with `{ role: 'admin', ... }` -> `PERMISSION_DENIED`.
2. **Shadow Field Injection on Complaint**: Student creates `/complaints/c1` with `{ ..., isVerified: true }` -> `PERMISSION_DENIED`.
3. **Cross-Student Complaint Snooping**: Student A attempts `get` or `list` on `/complaints` without `where('studentId', '==', uidA)` or on Student B's complaint -> `PERMISSION_DENIED`.
4. **Unassigned Employee Modification**: Employee A attempts to `update` a complaint assigned to Employee B -> `PERMISSION_DENIED`.
5. **Employee Self-Assignment**: Employee A attempts to `update` an unassigned complaint to set `assignedEmployeeId: uidA` -> `PERMISSION_DENIED`.
6. **State Shortcutting / Unauthorized Close**: Student attempts to `update` their own complaint `status` directly to `'Closed'` -> `PERMISSION_DENIED`.
7. **Terminal State Tampering**: Employee attempts to `update` a `Closed` complaint -> `PERMISSION_DENIED`.
8. **Status History Overwrite**: User attempts to `update` or `delete` a document in `/complaints/{id}/statusHistory/{hid}` -> `PERMISSION_DENIED`.
9. **Sensitive Emergency Leak**: Employee or unrelated Student B attempts `get` or `list` on `/emergencies` -> `PERMISSION_DENIED`.
10. **PII Leak**: Student A attempts `get` on `/users/uidB/private/info` -> `PERMISSION_DENIED`.
11. **Timestamp Spoofing**: Student creates a complaint with `createdAt` set to a backdated client timestamp instead of `serverTimestamp()` (`request.time`) -> `PERMISSION_DENIED`.
12. **Resource Poisoning (1MB ID/String)**: User attempts to write a complaint with a `1500`-char `id` or `50000`-char `title` -> `PERMISSION_DENIED`.
