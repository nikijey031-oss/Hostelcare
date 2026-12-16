import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';

initializeApp();
const db = getFirestore();

interface RuleDoc {
  categoryId: string;
  ackThresholdHours: number;
  resolutionTargetHours: number;
  level1Title: string;
  level2Title: string;
  level3Title: string;
  autoEscalateEnabled: boolean;
}

/**
 * Scheduled Cloud Function: runs every 15 minutes to check open complaints
 * against category acknowledgement and resolution SLA thresholds.
 */
export const evaluateOverdueComplaints = onSchedule('every 15 minutes', async () => {
  const nowMs = Date.now();
  const [rulesSnap, complaintsSnap, historySnap, adminsSnap] = await Promise.all([
    db.collection('escalationRules').get(),
    db.collection('complaints').where('status', 'not-in', ['Closed', 'Resolved']).get(),
    db.collection('escalationHistory').get(),
    db.collection('adminRecipients').where('active', '==', true).get(),
  ]);

  const rulesByCategory = new Map<string, RuleDoc>();
  rulesSnap.forEach((docSnap) => {
    const data = docSnap.data() as RuleDoc;
    rulesByCategory.set(data.categoryId, data);
  });

  const existingKeys = new Set<string>();
  historySnap.forEach((docSnap) => {
    const data = docSnap.data();
    existingKeys.add(`${data.complaintId}:${data.newLevel}`);
  });

  const adminUids: string[] = [];
  adminsSnap.forEach((docSnap) => adminUids.push(docSnap.id));

  const batch = db.batch();
  let escalationCount = 0;

  complaintsSnap.forEach((docSnap) => {
    const c = docSnap.data();
    const rule = rulesByCategory.get(c.categoryId);
    if (rule && !rule.autoEscalateEnabled) return;

    const createdMs = (c.createdAt as Timestamp).toMillis();
    const ackDeadlineMs = rule
      ? createdMs + rule.ackThresholdHours * 3600000
      : (c.ackDeadlineAt as Timestamp).toMillis();
    const resolutionDeadlineMs = rule
      ? createdMs + rule.resolutionTargetHours * 3600000
      : (c.expectedResolutionAt as Timestamp).toMillis();

    let nextLevel = c.escalationLevel as number;
    let roleLabel = '';
    let reason = '';

    if (nextLevel < 1 && c.status === 'Submitted' && nowMs > ackDeadlineMs) {
      nextLevel = 1;
      roleLabel = rule?.level1Title || 'Maintenance Supervisor';
      reason = `Complaint ${c.complaintCode} missed acknowledgement deadline.`;
    }
    if (nextLevel < 2 && nowMs > resolutionDeadlineMs) {
      nextLevel = 2;
      roleLabel = rule?.level2Title || 'Hostel Warden';
      reason = `Complaint ${c.complaintCode} exceeded resolution deadline.`;
    }
    if (nextLevel < 3 && nowMs > resolutionDeadlineMs + 12 * 3600000) {
      nextLevel = 3;
      roleLabel = rule?.level3Title || 'Chief Warden';
      reason = `Complaint ${c.complaintCode} is severely overdue (>12h past target).`;
    }

    if (nextLevel > c.escalationLevel && !existingKeys.has(`${docSnap.id}:${nextLevel}`)) {
      escalationCount++;
      batch.update(docSnap.ref, {
        escalationLevel: nextLevel,
        lastEscalatedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        lastUpdatedBy: 'system-scheduler',
      });

      const histRef = db.collection('escalationHistory').doc();
      batch.set(histRef, {
        id: histRef.id,
        complaintId: docSnap.id,
        complaintCode: c.complaintCode,
        previousLevel: c.escalationLevel,
        newLevel: nextLevel,
        escalatedToRole: roleLabel,
        reason,
        triggeredBy: 'auto',
        triggeredByUid: 'system-scheduler',
        createdAt: FieldValue.serverTimestamp(),
      });

      for (const adminUid of adminUids) {
        const notifRef = db.collection('notifications').doc();
        batch.set(notifRef, {
          id: notifRef.id,
          recipientUid: adminUid,
          recipientRole: 'admin',
          title: `Escalation Level ${nextLevel}: ${c.complaintCode}`,
          message: `${reason} Escalated to ${roleLabel}.`,
          type: 'escalation',
          entityId: docSnap.id,
          isRead: false,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    }
  });

  if (escalationCount > 0) {
    await batch.commit();
  }
});
