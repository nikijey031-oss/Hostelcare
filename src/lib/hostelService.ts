import {
  createUserWithEmailAndPassword,
  deleteUser,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, getSecondaryAuth, handleFirestoreError, OperationType, storage } from './firebase';
import {
  AuditLogRecord,
  ComplaintCategory,
  ComplaintRecord,
  ComplaintStatus,
  DEFAULT_CATEGORY_TEMPLATES,
  EmergencyReport,
  EmergencyStatus,
  EmployeeAvailability,
  EmployeeProfile,
  EscalationHistoryEntry,
  EscalationRule,
  ExternalStaffRecord,
  ExternalStaffVisit,
  FIELD_LIMITS,
  NotificationRecord,
  NotificationType,
  PriorityLevel,
  RoleInvite,
  StatusHistoryEntry,
  StudentProfile,
  UserProfile,
  UserRole,
} from '../domain/types';
import {
  calculateAckDeadlineMs,
  calculateExpectedResolutionMs,
  clampString,
  generateUniqueCode,
  hasActiveExternalVisit,
  validateStatusTransition,
} from '../domain/workflow';

function tsToMs(val: unknown, fallback = Date.now()): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number') return val;
  return fallback;
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

export const BOOTSTRAPPED_ADMIN_EMAIL = 'jenikg0831@gmail.com';

export function normalizeStudentIdKey(rollNumber: string): string {
  const normalized = rollNumber
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');
  return clampString(`SID_${normalized}`, FIELD_LIMITS.ID_MAX);
}

export function mapAuthErrorMessage(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err);

  if (code === 'auth/operation-not-allowed' || msg.includes('operation-not-allowed')) {
    return 'This sign-in method is not enabled yet in Firebase Console. Open Firebase Console -> Authentication -> Sign-in method and enable Google and Email/Password.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This app domain is not authorized in Firebase Authentication. Add this domain under Firebase Console -> Authentication -> Settings -> Authorized domains.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in was cancelled. Please try again.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account with this email already exists with a different sign-in provider.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email address already exists.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Invalid email or password. Please verify your credentials.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters long.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many authentication attempts. Please wait briefly and try again.';
  }
  return msg || 'Authentication failed.';
}

export async function checkAdminSetupAvailable(): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'systemConfig', 'adminSetup'));
    return !snap.exists();
  } catch {
    return false;
  }
}

export async function loginWithEmailPassword(email: string, password: string): Promise<void> {
  try {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  } catch (error) {
    throw new Error(mapAuthErrorMessage(error));
  }
}

// -----------------------------------------------------------------------------
// Image Upload Helper (Firebase Storage)
// -----------------------------------------------------------------------------
export async function uploadEvidenceImage(
  folder: 'complaints' | 'emergencies',
  uid: string,
  file: File
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Only image files are allowed.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Image size must be under 5 MB.');
  }
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
  const storageRef = ref(storage, `${folder}/${uid}/${Date.now()}_${safeName}`);
  await uploadBytes(storageRef, file);
  return await getDownloadURL(storageRef);
}

let pendingRegistrationPromise: Promise<unknown> | null = null;

export function waitForPendingRegistration(): Promise<unknown> | null {
  return pendingRegistrationPromise;
}

function trackRegistration<T>(fn: () => Promise<T>): Promise<T> {
  const p = fn().finally(() => {
    if (pendingRegistrationPromise === p) {
      pendingRegistrationPromise = null;
    }
  });
  pendingRegistrationPromise = p;
  return p;
}

// -----------------------------------------------------------------------------
// Auth Bootstrap & User Profiles
// -----------------------------------------------------------------------------
export async function resolveOrBootstrapUser(params: {
  uid: string;
  email: string;
  displayName: string;
  emailVerified?: boolean;
}): Promise<{ user: UserProfile | null; pendingInvite: RoleInvite | null; inactiveEmployee?: boolean }> {
  const userPath = `users/${params.uid}`;
  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', params.uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (userSnap.exists()) {
    const d = userSnap.data();
    // Ensure bootstrapped admin has admins & adminRecipients records
    if (d.role === 'admin') {
      await ensureAdminRecords(params.uid);
    }
    return {
      user: {
        uid: d.uid,
        displayName: d.displayName,
        role: d.role,
        active: d.active,
        inviteId: d.inviteId,
        createdAtMs: tsToMs(d.createdAt),
        updatedAtMs: tsToMs(d.updatedAt),
      },
      pendingInvite: null,
    };
  }

  const emailLower = params.email.trim().toLowerCase();

  // Auto-bootstrap designated initial admin (requires verified email per Firestore rules)
  if (params.emailVerified && emailLower === BOOTSTRAPPED_ADMIN_EMAIL) {
    try {
      const setupSnap = await getDoc(doc(db, 'systemConfig', 'adminSetup'));
      const batch = writeBatch(db);
      if (!setupSnap.exists()) {
        batch.set(doc(db, 'systemConfig', 'adminSetup'), {
          id: 'adminSetup',
          initialized: true,
          createdAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'users', params.uid), {
        uid: params.uid,
        displayName: clampString(params.displayName || 'Hostel Administrator', FIELD_LIMITS.NAME_MAX),
        role: 'admin',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', params.uid, 'private', 'info'), {
        uid: params.uid,
        email: clampString(emailLower, FIELD_LIMITS.EMAIL_MAX),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'admins', params.uid), {
        uid: params.uid,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'adminRecipients', params.uid), {
        uid: params.uid,
        active: true,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      return {
        user: {
          uid: params.uid,
          displayName: clampString(params.displayName || 'Hostel Administrator', FIELD_LIMITS.NAME_MAX),
          role: 'admin',
          active: true,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        },
        pendingInvite: null,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  }

  // Only verified-email users can query & claim admin-issued roleInvites (enforced by Firestore rules)
  if (!params.emailVerified || !emailLower) {
    return { user: null, pendingInvite: null };
  }

  try {
    const invitesQ = query(
      collection(db, 'roleInvites'),
      where('emailLower', '==', emailLower),
      limit(5)
    );
    const inviteSnap = await getDocs(invitesQ);
    let matchedInvite: RoleInvite | null = null;
    inviteSnap.forEach((docSnap) => {
      const d = docSnap.data();
      if (!d.claimedByUid && !matchedInvite) {
        matchedInvite = {
          id: d.id,
          emailLower: d.emailLower,
          role: d.role,
          fullName: d.fullName,
          employeeProfileId: d.employeeProfileId,
          claimedByUid: d.claimedByUid,
          createdByUid: d.createdByUid,
          createdAtMs: tsToMs(d.createdAt),
        };
      }
    });

    if (matchedInvite) {
      const inv: RoleInvite = matchedInvite;
      if (inv.role === 'employee' && inv.employeeProfileId) {
        const empSnap = await getDoc(doc(db, 'employeeProfiles', inv.employeeProfileId));
        if (!empSnap.exists() || !empSnap.data().active) {
          return { user: null, pendingInvite: null, inactiveEmployee: true };
        }
      }

      const batch = writeBatch(db);
      batch.set(doc(db, 'users', params.uid), {
        uid: params.uid,
        displayName: clampString(inv.fullName || params.displayName || 'Staff Member', FIELD_LIMITS.NAME_MAX),
        role: inv.role,
        active: true,
        inviteId: inv.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', params.uid, 'private', 'info'), {
        uid: params.uid,
        email: clampString(emailLower, FIELD_LIMITS.EMAIL_MAX),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'roleInvites', inv.id), {
        claimedByUid: params.uid,
      });
      if (inv.role === 'employee' && inv.employeeProfileId) {
        batch.update(doc(db, 'employeeProfiles', inv.employeeProfileId), {
          uid: params.uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();

      if (inv.role === 'admin') {
        await ensureAdminRecords(params.uid);
      }

      return {
        user: {
          uid: params.uid,
          displayName: clampString(inv.fullName || params.displayName, FIELD_LIMITS.NAME_MAX),
          role: inv.role,
          active: true,
          inviteId: inv.id,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        },
        pendingInvite: inv,
      };
    }

    return { user: null, pendingInvite: null };
  } catch {
    return { user: null, pendingInvite: null };
  }
}

export async function fetchEmployeeProfileByUid(uid: string): Promise<EmployeeProfile | null> {
  const path = 'employeeProfiles';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('uid', '==', uid), limit(1))
    );
    if (snap.empty) return null;
    const d = snap.docs[0].data();
    return {
      id: d.id,
      uid: d.uid,
      fullName: d.fullName,
      specialty: d.specialty,
      assignedCategories: Array.isArray(d.assignedCategories) ? d.assignedCategories : [],
      availability: d.availability,
      assignedCount: Number(d.assignedCount ?? 0),
      completedCount: Number(d.completedCount ?? 0),
      active: Boolean(d.active),
      createdAtMs: tsToMs(d.createdAt),
      updatedAtMs: tsToMs(d.updatedAt),
    };
  } catch {
    return null;
  }
}

async function ensureAdminRecords(uid: string): Promise<void> {
  try {
    const setupSnap = await getDoc(doc(db, 'systemConfig', 'adminSetup'));
    if (!setupSnap.exists()) {
      await setDoc(doc(db, 'systemConfig', 'adminSetup'), {
        id: 'adminSetup',
        initialized: true,
        createdAt: serverTimestamp(),
      });
    }
    const recipientSnap = await getDoc(doc(db, 'adminRecipients', uid));
    if (!recipientSnap.exists()) {
      await setDoc(doc(db, 'adminRecipients', uid), {
        uid,
        active: true,
        updatedAt: serverTimestamp(),
      });
    }
    const adminSnap = await getDoc(doc(db, 'admins', uid));
    if (!adminSnap.exists()) {
      await setDoc(doc(db, 'admins', uid), {
        uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal if already exists
  }
}

export async function setupInitialAdminWithEmailPassword(params: {
  fullName: string;
  email: string;
  password: string;
}): Promise<void> {
  const available = await checkAdminSetupAvailable();
  if (!available) {
    throw new Error(
      'Initial administrator setup has already been completed. Public administrator registration is disabled.'
    );
  }
  const cleanName = clampString(params.fullName, FIELD_LIMITS.NAME_MAX);
  const cleanEmail = clampString(params.email.trim().toLowerCase(), FIELD_LIMITS.EMAIL_MAX);
  if (!cleanName || !cleanEmail || params.password.length < 6) {
    throw new Error('Full name, valid email, and a password (min 6 characters) are required.');
  }

  return trackRegistration(async () => {
    let createdUser: import('firebase/auth').User | null = null;
    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
      createdUser = cred.user;
      await updateProfile(cred.user, { displayName: cleanName });

      const batch = writeBatch(db);
      batch.set(doc(db, 'systemConfig', 'adminSetup'), {
        id: 'adminSetup',
        initialized: true,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', cred.user.uid), {
        uid: cred.user.uid,
        displayName: cleanName,
        role: 'admin',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', cred.user.uid, 'private', 'info'), {
        uid: cred.user.uid,
        email: cleanEmail,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'admins', cred.user.uid), {
        uid: cred.user.uid,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'adminRecipients', cred.user.uid), {
        uid: cred.user.uid,
        active: true,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      // Initialize default maintenance categories once for first-time setup (zero fake complaints)
      const catSnap = await getDocs(query(collection(db, 'complaintCategories'), limit(1)));
      if (catSnap.empty) {
        await initializeDefaultCategoriesAndRules();
      }
    } catch (error) {
      if (createdUser) {
        try {
          await deleteUser(createdUser);
        } catch {
          // Ignore cleanup failure
        }
      }
      throw new Error(mapAuthErrorMessage(error));
    }
  });
}

export async function registerStudentWithEmailPassword(params: {
  fullName: string;
  rollNumber: string;
  email: string;
  hostelName: string;
  floor: string;
  roomNumber: string;
  phone?: string;
  password: string;
}): Promise<{ user: UserProfile; studentProfile: StudentProfile }> {
  const cleanName = clampString(params.fullName, FIELD_LIMITS.NAME_MAX);
  const cleanRoll = clampString(params.rollNumber, 40);
  const cleanHostel = clampString(params.hostelName, FIELD_LIMITS.HOSTEL_NAME_MAX);
  const cleanFloor = clampString(params.floor || '1', FIELD_LIMITS.FLOOR_MAX);
  const cleanRoom = clampString(params.roomNumber, 30);
  const cleanEmail = clampString(params.email.trim().toLowerCase(), FIELD_LIMITS.EMAIL_MAX);

  if (!cleanName || !cleanRoll || !cleanEmail || !cleanHostel || !cleanRoom || params.password.length < 6) {
    throw new Error(
      'Please fill in Full Name, Student ID, Email, Hostel Name, Room Number, and Password (min 6 chars).'
    );
  }

  const rollKey = normalizeStudentIdKey(cleanRoll);
  return trackRegistration(async () => {
    let createdUser: import('firebase/auth').User | null = null;

    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
      createdUser = cred.user;
      await updateProfile(cred.user, { displayName: cleanName });

      const existingIdSnap = await getDoc(doc(db, 'studentIds', rollKey));
      if (existingIdSnap.exists()) {
        await deleteUser(cred.user);
        createdUser = null;
        throw new Error(`Student ID "${cleanRoll}" is already registered to another account.`);
      }

      const batch = writeBatch(db);
      batch.set(doc(db, 'studentIds', rollKey), {
        id: rollKey,
        uid: cred.user.uid,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', cred.user.uid), {
        uid: cred.user.uid,
        displayName: cleanName,
        role: 'student',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const privatePayload: Record<string, unknown> = {
        uid: cred.user.uid,
        email: cleanEmail,
        updatedAt: serverTimestamp(),
      };
      if (params.phone && params.phone.trim()) {
        privatePayload.phone = clampString(params.phone, FIELD_LIMITS.PHONE_MAX);
      }
      batch.set(doc(db, 'users', cred.user.uid, 'private', 'info'), privatePayload);

      batch.set(doc(db, 'studentProfiles', cred.user.uid), {
        uid: cred.user.uid,
        fullName: cleanName,
        rollNumber: cleanRoll,
        hostelName: cleanHostel,
        floor: cleanFloor,
        roomNumber: cleanRoom,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      const now = Date.now();
      return {
        user: {
          uid: cred.user.uid,
          displayName: cleanName,
          role: 'student',
          active: true,
          createdAtMs: now,
          updatedAtMs: now,
        },
        studentProfile: {
          uid: cred.user.uid,
          fullName: cleanName,
          rollNumber: cleanRoll,
          hostelName: cleanHostel,
          floor: cleanFloor,
          roomNumber: cleanRoom,
          email: cleanEmail,
          phone: params.phone?.trim(),
          createdAtMs: now,
          updatedAtMs: now,
        },
      };
    } catch (error) {
      if (createdUser) {
        try {
          await deleteUser(createdUser);
        } catch {
          // Ignore rollback failure
        }
      }
      throw new Error(mapAuthErrorMessage(error));
    }
  });
}

export async function completeStudentRegistration(params: {
  uid: string;
  email: string;
  fullName: string;
  rollNumber: string;
  hostelName: string;
  floor: string;
  roomNumber: string;
  phone?: string;
}): Promise<{ user: UserProfile; studentProfile: StudentProfile }> {
  const path = `users/${params.uid}`;
  try {
    const cleanName = clampString(params.fullName, FIELD_LIMITS.NAME_MAX);
    const cleanRoll = clampString(params.rollNumber, 40);
    const cleanHostel = clampString(params.hostelName, FIELD_LIMITS.HOSTEL_NAME_MAX);
    const cleanFloor = clampString(params.floor || '1', FIELD_LIMITS.FLOOR_MAX);
    const cleanRoom = clampString(params.roomNumber, 30);
    const cleanEmail = clampString(params.email.toLowerCase(), FIELD_LIMITS.EMAIL_MAX);
    const rollKey = normalizeStudentIdKey(cleanRoll);

    const existingIdSnap = await getDoc(doc(db, 'studentIds', rollKey));
    if (existingIdSnap.exists() && existingIdSnap.data().uid !== params.uid) {
      throw new Error(`Student ID "${cleanRoll}" is already registered to another account.`);
    }

    const batch = writeBatch(db);
    if (!existingIdSnap.exists()) {
      batch.set(doc(db, 'studentIds', rollKey), {
        id: rollKey,
        uid: params.uid,
        createdAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'users', params.uid), {
      uid: params.uid,
      displayName: cleanName,
      role: 'student',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const privatePayload: Record<string, unknown> = {
      uid: params.uid,
      email: cleanEmail,
      updatedAt: serverTimestamp(),
    };
    if (params.phone && params.phone.trim()) {
      privatePayload.phone = clampString(params.phone, FIELD_LIMITS.PHONE_MAX);
    }
    batch.set(doc(db, 'users', params.uid, 'private', 'info'), privatePayload);

    batch.set(doc(db, 'studentProfiles', params.uid), {
      uid: params.uid,
      fullName: cleanName,
      rollNumber: cleanRoll,
      hostelName: cleanHostel,
      floor: cleanFloor,
      roomNumber: cleanRoom,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    const now = Date.now();
    return {
      user: {
        uid: params.uid,
        displayName: cleanName,
        role: 'student',
        active: true,
        createdAtMs: now,
        updatedAtMs: now,
      },
      studentProfile: {
        uid: params.uid,
        fullName: cleanName,
        rollNumber: cleanRoll,
        hostelName: cleanHostel,
        floor: cleanFloor,
        roomNumber: cleanRoom,
        email: cleanEmail,
        phone: params.phone?.trim(),
        createdAtMs: now,
        updatedAtMs: now,
      },
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('Student ID')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchStudentProfile(uid: string): Promise<StudentProfile | null> {
  const path = `studentProfiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'studentProfiles', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    let email: string | undefined;
    let phone: string | undefined;
    try {
      const priv = await getDoc(doc(db, 'users', uid, 'private', 'info'));
      if (priv.exists()) {
        email = priv.data().email;
        phone = priv.data().phone;
      }
    } catch {
      // Ignore optional private read if absent
    }
    const resolvedHostelName = String(d.hostelName || d.hostelBlock || '');
    return {
      uid: d.uid,
      fullName: d.fullName,
      rollNumber: d.rollNumber,
      hostelName: resolvedHostelName,
      hostelBlock: typeof d.hostelBlock === 'string' ? d.hostelBlock : undefined,
      floor: d.floor,
      roomNumber: d.roomNumber,
      email,
      phone,
      createdAtMs: tsToMs(d.createdAt),
      updatedAtMs: tsToMs(d.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateStudentProfile(params: {
  uid: string;
  fullName: string;
  rollNumber: string;
  hostelName: string;
  floor: string;
  roomNumber: string;
  phone?: string;
  email: string;
}): Promise<void> {
  const path = `studentProfiles/${params.uid}`;
  try {
    const batch = writeBatch(db);
    const cleanName = clampString(params.fullName, FIELD_LIMITS.NAME_MAX);
    batch.update(doc(db, 'users', params.uid), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'studentProfiles', params.uid), {
      fullName: cleanName,
      rollNumber: clampString(params.rollNumber, 40),
      hostelName: clampString(params.hostelName, FIELD_LIMITS.HOSTEL_NAME_MAX),
      floor: clampString(params.floor, FIELD_LIMITS.FLOOR_MAX),
      roomNumber: clampString(params.roomNumber, 30),
      updatedAt: serverTimestamp(),
    });
    const privPayload: Record<string, unknown> = {
      uid: params.uid,
      email: clampString(params.email, FIELD_LIMITS.EMAIL_MAX),
      updatedAt: serverTimestamp(),
    };
    if (params.phone && params.phone.trim()) {
      privPayload.phone = clampString(params.phone, FIELD_LIMITS.PHONE_MAX);
    }
    batch.set(doc(db, 'users', params.uid, 'private', 'info'), privPayload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Active Admin UID Lookup (Non-PII routing table)
// -----------------------------------------------------------------------------
async function getActiveAdminUids(): Promise<string[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'adminRecipients'), where('active', '==', true), limit(20))
    );
    return snap.docs.map((d) => d.id);
  } catch {
    return [];
  }
}

// -----------------------------------------------------------------------------
// Categories & Escalation Rules (Admin-Configured, Never Fake Complaints)
// -----------------------------------------------------------------------------
export function subscribeCategories(
  isAdmin: boolean,
  onData: (categories: ComplaintCategory[]) => void
): Unsubscribe {
  const path = 'complaintCategories';
  const q = isAdmin
    ? query(collection(db, path), orderBy('name', 'asc'), limit(50))
    : query(collection(db, path), where('isActive', '==', true), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      const items: ComplaintCategory[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: d.id,
          name: d.name,
          description: d.description,
          targetResolutionHours: d.targetResolutionHours,
          ackThresholdHours: d.ackThresholdHours,
          isActive: d.isActive,
          createdAtMs: tsToMs(d.createdAt),
          updatedAtMs: tsToMs(d.updatedAt),
        };
      });
      items.sort((a, b) => a.name.localeCompare(b.name));
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function initializeDefaultCategoriesAndRules(): Promise<void> {
  const path = 'complaintCategories';
  try {
    const batch = writeBatch(db);
    for (const tpl of DEFAULT_CATEGORY_TEMPLATES) {
      batch.set(doc(db, 'complaintCategories', tpl.id), {
        id: tpl.id,
        name: tpl.name,
        description: tpl.description,
        targetResolutionHours: tpl.targetResolutionHours,
        ackThresholdHours: tpl.ackThresholdHours,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const ruleId = `rule_${tpl.id}`;
      batch.set(doc(db, 'escalationRules', ruleId), {
        id: ruleId,
        categoryId: tpl.id,
        categoryName: tpl.name,
        ackThresholdHours: tpl.ackThresholdHours,
        resolutionTargetHours: tpl.targetResolutionHours,
        level1Title: 'Maintenance Supervisor',
        level2Title: 'Hostel Warden',
        level3Title: 'Chief Warden',
        autoEscalateEnabled: true,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveComplaintCategory(params: {
  id?: string;
  name: string;
  description?: string;
  targetResolutionHours: number;
  ackThresholdHours: number;
  isActive: boolean;
}): Promise<void> {
  const catId = params.id || makeDocId('cat');
  const path = `complaintCategories/${catId}`;
  try {
    const batch = writeBatch(db);
    const payload: Record<string, unknown> = {
      id: catId,
      name: clampString(params.name, 80),
      targetResolutionHours: Math.min(720, Math.max(0.5, Number(params.targetResolutionHours))),
      ackThresholdHours: Math.min(168, Math.max(0.25, Number(params.ackThresholdHours))),
      isActive: params.isActive,
      updatedAt: serverTimestamp(),
    };
    if (params.description && params.description.trim()) {
      payload.description = clampString(params.description, 300);
    }

    if (params.id) {
      batch.update(doc(db, 'complaintCategories', catId), payload);
    } else {
      payload.createdAt = serverTimestamp();
      batch.set(doc(db, 'complaintCategories', catId), payload);
    }

    const ruleId = `rule_${catId}`;
    batch.set(doc(db, 'escalationRules', ruleId), {
      id: ruleId,
      categoryId: catId,
      categoryName: clampString(params.name, 80),
      ackThresholdHours: Math.min(168, Math.max(0.25, Number(params.ackThresholdHours))),
      resolutionTargetHours: Math.min(720, Math.max(0.5, Number(params.targetResolutionHours))),
      level1Title: 'Maintenance Supervisor',
      level2Title: 'Hostel Warden',
      level3Title: 'Chief Warden',
      autoEscalateEnabled: true,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeEscalationRules(onData: (rules: EscalationRule[]) => void): Unsubscribe {
  const path = 'escalationRules';
  return onSnapshot(
    query(collection(db, path), limit(50)),
    (snap) => {
      const items: EscalationRule[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: data.id,
          categoryId: data.categoryId,
          categoryName: data.categoryName,
          ackThresholdHours: data.ackThresholdHours,
          resolutionTargetHours: data.resolutionTargetHours,
          level1Title: data.level1Title,
          level2Title: data.level2Title,
          level3Title: data.level3Title,
          autoEscalateEnabled: data.autoEscalateEnabled,
          updatedAtMs: tsToMs(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function updateEscalationRule(rule: EscalationRule): Promise<void> {
  const path = `escalationRules/${rule.id}`;
  try {
    await updateDoc(doc(db, 'escalationRules', rule.id), {
      id: rule.id,
      categoryId: rule.categoryId,
      categoryName: clampString(rule.categoryName, 80),
      ackThresholdHours: Math.min(168, Math.max(0.25, Number(rule.ackThresholdHours))),
      resolutionTargetHours: Math.min(720, Math.max(0.5, Number(rule.resolutionTargetHours))),
      level1Title: clampString(rule.level1Title, 80),
      level2Title: clampString(rule.level2Title, 80),
      level3Title: clampString(rule.level3Title, 80),
      autoEscalateEnabled: rule.autoEscalateEnabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Complaints Lifecycle
// -----------------------------------------------------------------------------
function mapComplaintDoc(d: Record<string, unknown>): ComplaintRecord {
  const resolvedHostelName = String(d.hostelName || d.hostelBlock || '');
  return {
    id: String(d.id),
    complaintCode: String(d.complaintCode),
    studentId: String(d.studentId),
    studentName: String(d.studentName),
    title: String(d.title),
    categoryId: String(d.categoryId),
    categoryName: String(d.categoryName),
    description: String(d.description),
    hostelName: resolvedHostelName,
    hostelBlock: typeof d.hostelBlock === 'string' ? d.hostelBlock : undefined,
    floor: String(d.floor),
    roomOrArea: String(d.roomOrArea),
    imageUrl: typeof d.imageUrl === 'string' ? d.imageUrl : undefined,
    status: d.status as ComplaintStatus,
    priority: d.priority as PriorityLevel,
    assignedEmployeeId: typeof d.assignedEmployeeId === 'string' ? d.assignedEmployeeId : undefined,
    assignedEmployeeName: typeof d.assignedEmployeeName === 'string' ? d.assignedEmployeeName : undefined,
    expectedResolutionAtMs: tsToMs(d.expectedResolutionAt),
    ackDeadlineAtMs: tsToMs(d.ackDeadlineAt),
    escalationLevel: Number(d.escalationLevel ?? 0),
    lastEscalatedAtMs: d.lastEscalatedAt ? tsToMs(d.lastEscalatedAt) : undefined,
    adminRemarks: typeof d.adminRemarks === 'string' ? d.adminRemarks : undefined,
    employeeRemarks: typeof d.employeeRemarks === 'string' ? d.employeeRemarks : undefined,
    acknowledgedAtMs: d.acknowledgedAt ? tsToMs(d.acknowledgedAt) : undefined,
    assignedAtMs: d.assignedAt ? tsToMs(d.assignedAt) : undefined,
    inProgressAtMs: d.inProgressAt ? tsToMs(d.inProgressAt) : undefined,
    resolvedAtMs: d.resolvedAt ? tsToMs(d.resolvedAt) : undefined,
    closedAtMs: d.closedAt ? tsToMs(d.closedAt) : undefined,
    resolvedByEmployeeId: typeof d.resolvedByEmployeeId === 'string' ? d.resolvedByEmployeeId : undefined,
    lastUpdatedBy: String(d.lastUpdatedBy),
    createdAtMs: tsToMs(d.createdAt),
    updatedAtMs: tsToMs(d.updatedAt),
  };
}

export function subscribeComplaintsForRole(
  role: UserRole,
  uid: string,
  onData: (complaints: ComplaintRecord[]) => void
): Unsubscribe {
  const path = 'complaints';
  let q;
  if (role === 'admin') {
    q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  } else if (role === 'employee') {
    q = query(collection(db, path), where('assignedEmployeeId', '==', uid), limit(100));
  } else {
    q = query(collection(db, path), where('studentId', '==', uid), limit(100));
  }

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((docSnap) => mapComplaintDoc(docSnap.data()));
      items.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function submitComplaint(params: {
  studentId: string;
  studentName: string;
  title: string;
  category: ComplaintCategory;
  description: string;
  hostelName: string;
  floor: string;
  roomOrArea: string;
  priority: PriorityLevel;
  imageUrl?: string;
  existingCount: number;
}): Promise<string> {
  const complaintId = makeDocId('cmp');
  const path = `complaints/${complaintId}`;
  try {
    const nowMs = Date.now();
    const expectedMs = calculateExpectedResolutionMs(nowMs, params.category.targetResolutionHours);
    const ackMs = calculateAckDeadlineMs(nowMs, params.category.ackThresholdHours);
    const complaintCode = generateUniqueCode('HC', params.existingCount);
    const cleanHostel = clampString(params.hostelName, FIELD_LIMITS.HOSTEL_NAME_MAX);

    const payload: Record<string, unknown> = {
      id: complaintId,
      complaintCode,
      studentId: params.studentId,
      studentName: clampString(params.studentName, FIELD_LIMITS.NAME_MAX),
      title: clampString(params.title, FIELD_LIMITS.TITLE_MAX),
      categoryId: params.category.id,
      categoryName: clampString(params.category.name, 80),
      description: clampString(params.description, FIELD_LIMITS.DESC_MAX),
      hostelName: cleanHostel,
      floor: clampString(params.floor, FIELD_LIMITS.FLOOR_MAX),
      roomOrArea: clampString(params.roomOrArea, FIELD_LIMITS.ROOM_MAX),
      status: 'Submitted',
      priority: params.priority,
      expectedResolutionAt: Timestamp.fromMillis(expectedMs),
      ackDeadlineAt: Timestamp.fromMillis(ackMs),
      escalationLevel: 0,
      lastUpdatedBy: params.studentId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (params.imageUrl && params.imageUrl.trim()) {
      payload.imageUrl = clampString(params.imageUrl, FIELD_LIMITS.IMAGE_URL_MAX);
    }

    const adminUids = await getActiveAdminUids();
    const batch = writeBatch(db);
    batch.set(doc(db, 'complaints', complaintId), payload);

    const histId = makeDocId('hist');
    batch.set(doc(db, 'complaints', complaintId, 'statusHistory', histId), {
      id: histId,
      complaintId,
      previousStatus: 'New',
      newStatus: 'Submitted',
      performedByUid: params.studentId,
      performedByName: clampString(params.studentName, FIELD_LIMITS.NAME_MAX),
      performedByRole: 'student',
      remarks: 'Complaint submitted by student.',
      createdAt: serverTimestamp(),
    });

    // Notify student
    const studentNotifId = makeDocId('notif');
    batch.set(doc(db, 'notifications', studentNotifId), {
      id: studentNotifId,
      recipientUid: params.studentId,
      recipientRole: 'student',
      title: `Complaint Submitted (${complaintCode})`,
      message: `Your ${params.category.name} complaint "${clampString(params.title, 80)}" has been logged.`,
      type: 'complaint',
      entityId: complaintId,
      isRead: false,
      createdAt: serverTimestamp(),
    });

    // Notify admins
    for (const adminUid of adminUids) {
      const adminNotifId = makeDocId('notif');
      batch.set(doc(db, 'notifications', adminNotifId), {
        id: adminNotifId,
        recipientUid: adminUid,
        recipientRole: 'admin',
        title: `New Complaint (${complaintCode})`,
        message: `${params.studentName} reported "${clampString(params.title, 80)}" in ${cleanHostel}, ${params.roomOrArea}.`,
        type: 'complaint',
        entityId: complaintId,
        isRead: false,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return complaintCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchComplaintStatusHistory(
  complaintId: string
): Promise<StatusHistoryEntry[]> {
  const path = `complaints/${complaintId}/statusHistory`;
  try {
    const snap = await getDocs(
      query(collection(db, 'complaints', complaintId, 'statusHistory'), orderBy('createdAt', 'asc'), limit(100))
    );
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: d.id,
        complaintId: d.complaintId,
        previousStatus: d.previousStatus,
        newStatus: d.newStatus,
        performedByUid: d.performedByUid,
        performedByName: d.performedByName,
        performedByRole: d.performedByRole,
        remarks: d.remarks,
        createdAtMs: tsToMs(d.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminUpdateComplaintLifecycle(params: {
  complaint: ComplaintRecord;
  nextStatus: ComplaintStatus;
  priority?: PriorityLevel;
  adminUid: string;
  adminName: string;
  remarks?: string;
  assignEmployee?: EmployeeProfile;
}): Promise<void> {
  const path = `complaints/${params.complaint.id}`;
  const check = validateStatusTransition(params.complaint.status, params.nextStatus, 'admin');
  if (!check.valid) {
    throw new Error(check.reason || 'Invalid status transition.');
  }

  try {
    const batch = writeBatch(db);
    const updates: Record<string, unknown> = {
      status: params.nextStatus,
      priority: params.priority ?? params.complaint.priority,
      lastUpdatedBy: params.adminUid,
      updatedAt: serverTimestamp(),
    };

    if (params.remarks !== undefined && params.remarks.trim() !== '') {
      updates.adminRemarks = clampString(params.remarks, FIELD_LIMITS.REMARKS_MAX);
    }

    if (params.nextStatus === 'Acknowledged' && !params.complaint.acknowledgedAtMs) {
      updates.acknowledgedAt = serverTimestamp();
    }
    if (params.nextStatus === 'Assigned' && params.assignEmployee) {
      const empTargetId = params.assignEmployee.uid || params.assignEmployee.id;
      updates.assignedEmployeeId = empTargetId;
      updates.assignedEmployeeName = clampString(params.assignEmployee.fullName, FIELD_LIMITS.NAME_MAX);
      updates.assignedAt = serverTimestamp();
      if (!params.complaint.acknowledgedAtMs) {
        updates.acknowledgedAt = serverTimestamp();
      }

      const assignId = makeDocId('asgn');
      batch.set(doc(db, 'complaints', params.complaint.id, 'assignments', assignId), {
        id: assignId,
        complaintId: params.complaint.id,
        employeeId: empTargetId,
        employeeName: clampString(params.assignEmployee.fullName, FIELD_LIMITS.NAME_MAX),
        assignedByUid: params.adminUid,
        assignedByName: clampString(params.adminName, FIELD_LIMITS.NAME_MAX),
        notes: params.remarks ? clampString(params.remarks, 500) : 'Assigned by administration.',
        createdAt: serverTimestamp(),
      });

      batch.update(doc(db, 'employeeProfiles', params.assignEmployee.id), {
        assignedCount: increment(1),
        updatedAt: serverTimestamp(),
      });

      if (params.assignEmployee.uid) {
        const empNotifId = makeDocId('notif');
        batch.set(doc(db, 'notifications', empNotifId), {
          id: empNotifId,
          recipientUid: params.assignEmployee.uid,
          recipientRole: 'employee',
          title: `Task Assigned (${params.complaint.complaintCode})`,
          message: `${params.complaint.title} at ${params.complaint.hostelName || params.complaint.hostelBlock || ''}, ${params.complaint.roomOrArea}.`,
          type: 'complaint',
          entityId: params.complaint.id,
          isRead: false,
          createdAt: serverTimestamp(),
        });
      }
    }

    if (params.nextStatus === 'In Progress' && !params.complaint.inProgressAtMs) {
      updates.inProgressAt = serverTimestamp();
    }
    if (params.nextStatus === 'Resolved' && !params.complaint.resolvedAtMs) {
      updates.resolvedAt = serverTimestamp();
    }
    if (params.nextStatus === 'Closed') {
      updates.closedAt = serverTimestamp();
    }

    batch.update(doc(db, 'complaints', params.complaint.id), updates);

    const histId = makeDocId('hist');
    const histPayload: Record<string, unknown> = {
      id: histId,
      complaintId: params.complaint.id,
      previousStatus: params.complaint.status,
      newStatus: params.nextStatus,
      performedByUid: params.adminUid,
      performedByName: clampString(params.adminName, FIELD_LIMITS.NAME_MAX),
      performedByRole: 'admin',
      createdAt: serverTimestamp(),
    };
    if (params.remarks && params.remarks.trim()) {
      histPayload.remarks = clampString(params.remarks, FIELD_LIMITS.REMARKS_MAX);
    }
    batch.set(doc(db, 'complaints', params.complaint.id, 'statusHistory', histId), histPayload);

    // Notify student of status update
    const stuNotifId = makeDocId('notif');
    batch.set(doc(db, 'notifications', stuNotifId), {
      id: stuNotifId,
      recipientUid: params.complaint.studentId,
      recipientRole: 'student',
      title: `Complaint ${params.nextStatus} (${params.complaint.complaintCode})`,
      message: params.assignEmployee
        ? `Assigned to ${params.assignEmployee.fullName}.`
        : `Status updated from ${params.complaint.status} to ${params.nextStatus}.`,
      type: 'complaint',
      entityId: params.complaint.id,
      isRead: false,
      createdAt: serverTimestamp(),
    });

    const auditId = makeDocId('aud');
    batch.set(doc(db, 'auditLogs', auditId), {
      id: auditId,
      actorUid: params.adminUid,
      actorName: clampString(params.adminName, FIELD_LIMITS.NAME_MAX),
      actorRole: 'admin',
      action: `COMPLAINT_STATUS_${params.nextStatus.toUpperCase().replace(/\s+/g, '_')}`,
      targetCollection: 'complaints',
      targetId: params.complaint.id,
      details: clampString(params.remarks || `Changed status to ${params.nextStatus}`, 500),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function employeeUpdateComplaint(params: {
  complaint: ComplaintRecord;
  nextStatus: ComplaintStatus;
  employeeUid: string;
  employeeName: string;
  remarks?: string;
}): Promise<void> {
  const path = `complaints/${params.complaint.id}`;
  const check = validateStatusTransition(params.complaint.status, params.nextStatus, 'employee');
  if (!check.valid) {
    throw new Error(check.reason || 'Unauthorized status transition.');
  }

  try {
    const batch = writeBatch(db);
    const updates: Record<string, unknown> = {
      status: params.nextStatus,
      lastUpdatedBy: params.employeeUid,
      updatedAt: serverTimestamp(),
    };
    if (params.remarks !== undefined && params.remarks.trim() !== '') {
      updates.employeeRemarks = clampString(params.remarks, FIELD_LIMITS.REMARKS_MAX);
    }
    if (params.nextStatus === 'In Progress' && !params.complaint.inProgressAtMs) {
      updates.inProgressAt = serverTimestamp();
    }
    if (params.nextStatus === 'Resolved') {
      updates.resolvedAt = serverTimestamp();
      updates.resolvedByEmployeeId = params.employeeUid;
    }

    batch.update(doc(db, 'complaints', params.complaint.id), updates);

    const histId = makeDocId('hist');
    const histPayload: Record<string, unknown> = {
      id: histId,
      complaintId: params.complaint.id,
      previousStatus: params.complaint.status,
      newStatus: params.nextStatus,
      performedByUid: params.employeeUid,
      performedByName: clampString(params.employeeName, FIELD_LIMITS.NAME_MAX),
      performedByRole: 'employee',
      createdAt: serverTimestamp(),
    };
    if (params.remarks && params.remarks.trim()) {
      histPayload.remarks = clampString(params.remarks, FIELD_LIMITS.REMARKS_MAX);
    }
    batch.set(doc(db, 'complaints', params.complaint.id, 'statusHistory', histId), histPayload);

    // Notify student
    const stuNotifId = makeDocId('notif');
    batch.set(doc(db, 'notifications', stuNotifId), {
      id: stuNotifId,
      recipientUid: params.complaint.studentId,
      recipientRole: 'student',
      title: `Work ${params.nextStatus} (${params.complaint.complaintCode})`,
      message: `${params.employeeName} updated status to ${params.nextStatus}.`,
      type: 'complaint',
      entityId: params.complaint.id,
      isRead: false,
      createdAt: serverTimestamp(),
    });

    if (params.nextStatus === 'Resolved') {
      const adminUids = await getActiveAdminUids();
      for (const adminUid of adminUids) {
        const admNotifId = makeDocId('notif');
        batch.set(doc(db, 'notifications', admNotifId), {
          id: admNotifId,
          recipientUid: adminUid,
          recipientRole: 'admin',
          title: `Work Resolved (${params.complaint.complaintCode})`,
          message: `${params.employeeName} marked "${params.complaint.title}" as Resolved. Ready for verification.`,
          type: 'complaint',
          entityId: params.complaint.id,
          isRead: false,
          createdAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Escalation History & Manual / Automated Escalation Execution
// -----------------------------------------------------------------------------
export function subscribeEscalationHistory(
  onData: (history: EscalationHistoryEntry[]) => void
): Unsubscribe {
  const path = 'escalationHistory';
  return onSnapshot(
    query(collection(db, path), orderBy('createdAt', 'desc'), limit(200)),
    (snap) => {
      const items: EscalationHistoryEntry[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: d.id,
          complaintId: d.complaintId,
          complaintCode: d.complaintCode,
          previousLevel: d.previousLevel,
          newLevel: d.newLevel,
          escalatedToRole: d.escalatedToRole,
          reason: d.reason,
          triggeredBy: d.triggeredBy,
          triggeredByUid: d.triggeredByUid,
          createdAtMs: tsToMs(d.createdAt),
        };
      });
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function commitEscalationActions(params: {
  plans: Array<{
    complaintId: string;
    complaintCode: string;
    previousLevel: number;
    newLevel: number;
    escalatedToRole: string;
    reason: string;
  }>;
  complaintsById: Map<string, ComplaintRecord>;
  triggeredBy: 'auto' | 'manual';
  actorUid: string;
}): Promise<number> {
  if (params.plans.length === 0) return 0;
  const path = 'escalationHistory';
  try {
    const adminUids = await getActiveAdminUids();
    const batch = writeBatch(db);
    let committed = 0;

    for (const item of params.plans) {
      const complaint = params.complaintsById.get(item.complaintId);
      if (!complaint || complaint.status === 'Closed' || complaint.status === 'Resolved') continue;

      committed++;
      batch.update(doc(db, 'complaints', item.complaintId), {
        escalationLevel: item.newLevel,
        lastEscalatedAt: serverTimestamp(),
        lastUpdatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      });

      const escId = makeDocId('esc');
      batch.set(doc(db, 'escalationHistory', escId), {
        id: escId,
        complaintId: item.complaintId,
        complaintCode: item.complaintCode,
        previousLevel: item.previousLevel,
        newLevel: item.newLevel,
        escalatedToRole: clampString(item.escalatedToRole, 80),
        reason: clampString(item.reason, 500),
        triggeredBy: params.triggeredBy,
        triggeredByUid: params.actorUid,
        createdAt: serverTimestamp(),
      });

      for (const adminUid of adminUids) {
        const notifId = makeDocId('notif');
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          recipientUid: adminUid,
          recipientRole: 'admin',
          title: `Escalation Level ${item.newLevel} (${item.complaintCode})`,
          message: `${item.reason} Escalated to ${item.escalatedToRole}.`,
          type: 'escalation',
          entityId: item.complaintId,
          isRead: false,
          createdAt: serverTimestamp(),
        });
      }

      if (complaint.assignedEmployeeId && complaint.assignedEmployeeId.length > 10) {
        const empNotifId = makeDocId('notif');
        batch.set(doc(db, 'notifications', empNotifId), {
          id: empNotifId,
          recipientUid: complaint.assignedEmployeeId,
          recipientRole: 'employee',
          title: `Task Escalated (${item.complaintCode})`,
          message: `Complaint reached Escalation Level ${item.newLevel} (${item.escalatedToRole}).`,
          type: 'escalation',
          entityId: item.complaintId,
          isRead: false,
          createdAt: serverTimestamp(),
        });
      }
    }

    if (committed > 0) {
      await batch.commit();
    }
    return committed;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// -----------------------------------------------------------------------------
// Emergency & Sensitive Issues Management
// -----------------------------------------------------------------------------
export function subscribeEmergenciesForRole(
  role: UserRole,
  uid: string,
  onData: (reports: EmergencyReport[]) => void
): Unsubscribe {
  const path = 'emergencies';
  if (role === 'employee') {
    onData([]);
    return () => {};
  }

  const q =
    role === 'admin'
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(150))
      : query(collection(db, path), where('studentId', '==', uid), limit(100));

  return onSnapshot(
    q,
    (snap) => {
      const items: EmergencyReport[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: d.id,
          emergencyCode: d.emergencyCode,
          studentId: d.studentId,
          reporterLabel: d.reporterLabel,
          isConfidential: Boolean(d.isConfidential),
          category: d.category,
          title: d.title,
          description: d.description,
          location: d.location,
          priority: d.priority,
          status: d.status,
          assignedPersonnelName: d.assignedPersonnelName,
          resolutionNotes: d.resolutionNotes,
          imageUrl: d.imageUrl,
          acknowledgedAtMs: d.acknowledgedAt ? tsToMs(d.acknowledgedAt) : undefined,
          resolvedAtMs: d.resolvedAt ? tsToMs(d.resolvedAt) : undefined,
          createdAtMs: tsToMs(d.createdAt),
          updatedAtMs: tsToMs(d.updatedAt),
        };
      });
      items.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function submitEmergencyReport(params: {
  studentId: string;
  studentName: string;
  isConfidential: boolean;
  category: string;
  title: string;
  description: string;
  location: string;
  priority: PriorityLevel;
  imageUrl?: string;
  existingCount: number;
}): Promise<string> {
  const emergencyId = makeDocId('emg');
  const path = `emergencies/${emergencyId}`;
  try {
    const emergencyCode = generateUniqueCode('EMG', params.existingCount);
    const payload: Record<string, unknown> = {
      id: emergencyId,
      emergencyCode,
      studentId: params.studentId,
      reporterLabel: params.isConfidential
        ? 'Confidential Reporter'
        : clampString(params.studentName, FIELD_LIMITS.NAME_MAX),
      isConfidential: params.isConfidential,
      category: clampString(params.category, 80),
      title: clampString(params.title, FIELD_LIMITS.TITLE_MAX),
      description: clampString(params.description, FIELD_LIMITS.DESC_MAX),
      location: clampString(params.location, FIELD_LIMITS.LOCATION_MAX),
      priority: params.priority,
      status: 'Reported',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.imageUrl && params.imageUrl.trim()) {
      payload.imageUrl = clampString(params.imageUrl, FIELD_LIMITS.IMAGE_URL_MAX);
    }

    const adminUids = await getActiveAdminUids();
    const batch = writeBatch(db);
    batch.set(doc(db, 'emergencies', emergencyId), payload);

    for (const adminUid of adminUids) {
      const notifId = makeDocId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientUid: adminUid,
        recipientRole: 'admin',
        title: `${params.priority} Emergency Alert (${emergencyCode})`,
        message: `${params.category} reported at ${clampString(params.location, 60)}. Immediate review requested.`,
        type: 'emergency',
        entityId: emergencyId,
        isRead: false,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return emergencyCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function adminUpdateEmergencyReport(params: {
  report: EmergencyReport;
  status: EmergencyStatus;
  assignedPersonnelName?: string;
  resolutionNotes?: string;
  adminUid: string;
  adminName: string;
}): Promise<void> {
  const path = `emergencies/${params.report.id}`;
  try {
    const batch = writeBatch(db);
    const updates: Record<string, unknown> = {
      status: params.status,
      updatedAt: serverTimestamp(),
    };
    if (params.assignedPersonnelName && params.assignedPersonnelName.trim()) {
      updates.assignedPersonnelName = clampString(params.assignedPersonnelName, FIELD_LIMITS.NAME_MAX);
    }
    if (params.resolutionNotes && params.resolutionNotes.trim()) {
      updates.resolutionNotes = clampString(params.resolutionNotes, FIELD_LIMITS.REMARKS_MAX);
    }
    if (params.status === 'Acknowledged' && !params.report.acknowledgedAtMs) {
      updates.acknowledgedAt = serverTimestamp();
    }
    if ((params.status === 'Resolved' || params.status === 'Closed') && !params.report.resolvedAtMs) {
      updates.resolvedAt = serverTimestamp();
    }

    batch.update(doc(db, 'emergencies', params.report.id), updates);

    const stuNotifId = makeDocId('notif');
    batch.set(doc(db, 'notifications', stuNotifId), {
      id: stuNotifId,
      recipientUid: params.report.studentId,
      recipientRole: 'student',
      title: `Emergency Report ${params.status} (${params.report.emergencyCode})`,
      message: `Administration updated your emergency report status to ${params.status}.`,
      type: 'emergency',
      entityId: params.report.id,
      isRead: false,
      createdAt: serverTimestamp(),
    });

    const auditId = makeDocId('aud');
    batch.set(doc(db, 'auditLogs', auditId), {
      id: auditId,
      actorUid: params.adminUid,
      actorName: clampString(params.adminName, FIELD_LIMITS.NAME_MAX),
      actorRole: 'admin',
      action: `EMERGENCY_${params.status.toUpperCase()}`,
      targetCollection: 'emergencies',
      targetId: params.report.id,
      details: clampString(
        params.resolutionNotes || `Updated emergency ${params.report.emergencyCode} to ${params.status}`,
        500
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function logSensitiveRecordAccess(params: {
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  targetCollection: string;
  targetId: string;
  details: string;
}): Promise<void> {
  const auditId = makeDocId('aud');
  try {
    await setDoc(doc(db, 'auditLogs', auditId), {
      id: auditId,
      actorUid: params.actorUid,
      actorName: clampString(params.actorName, FIELD_LIMITS.NAME_MAX),
      actorRole: params.actorRole,
      action: 'SENSITIVE_RECORD_VIEWED',
      targetCollection: params.targetCollection,
      targetId: params.targetId,
      details: clampString(params.details, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auditLogs/${auditId}`);
  }
}

// -----------------------------------------------------------------------------
// Maintenance Employees & Role Invites
// -----------------------------------------------------------------------------
export function subscribeStudents(onData: (students: StudentProfile[]) => void): Unsubscribe {
  const path = 'studentProfiles';
  return onSnapshot(
    query(collection(db, path), orderBy('fullName', 'asc'), limit(150)),
    (snap) => {
      onData(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            uid: d.uid,
            fullName: d.fullName,
            rollNumber: d.rollNumber,
            hostelName: String(d.hostelName || d.hostelBlock || ''),
            hostelBlock: typeof d.hostelBlock === 'string' ? d.hostelBlock : undefined,
            floor: d.floor,
            roomNumber: d.roomNumber,
            createdAtMs: tsToMs(d.createdAt),
            updatedAtMs: tsToMs(d.updatedAt),
          };
        })
      );
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function adminCreateStudentAccount(params: {
  fullName: string;
  rollNumber: string;
  email: string;
  hostelName: string;
  floor: string;
  roomNumber: string;
  phone?: string;
  password: string;
}): Promise<void> {
  const cleanName = clampString(params.fullName, FIELD_LIMITS.NAME_MAX);
  const cleanRoll = clampString(params.rollNumber, 40);
  const cleanHostel = clampString(params.hostelName, FIELD_LIMITS.HOSTEL_NAME_MAX);
  const cleanFloor = clampString(params.floor || '1', FIELD_LIMITS.FLOOR_MAX);
  const cleanRoom = clampString(params.roomNumber, 30);
  const cleanEmail = clampString(params.email.trim().toLowerCase(), FIELD_LIMITS.EMAIL_MAX);

  if (!cleanName || !cleanRoll || !cleanEmail || !cleanHostel || !cleanRoom || params.password.length < 6) {
    throw new Error('All student fields and a password (min 6 characters) are required.');
  }

  const rollKey = normalizeStudentIdKey(cleanRoll);
  const existingIdSnap = await getDoc(doc(db, 'studentIds', rollKey));
  if (existingIdSnap.exists()) {
    throw new Error(`Student ID "${cleanRoll}" is already registered to another student.`);
  }

  const secondaryAuth = getSecondaryAuth();
  let createdStuUser: import('firebase/auth').User | null = null;
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, params.password);
    createdStuUser = cred.user;
    await updateProfile(cred.user, { displayName: cleanName });

    const batch = writeBatch(db);
    batch.set(doc(db, 'studentIds', rollKey), {
      id: rollKey,
      uid: cred.user.uid,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', cred.user.uid), {
      uid: cred.user.uid,
      displayName: cleanName,
      role: 'student',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const privPayload: Record<string, unknown> = {
      uid: cred.user.uid,
      email: cleanEmail,
      updatedAt: serverTimestamp(),
    };
    if (params.phone && params.phone.trim()) {
      privPayload.phone = clampString(params.phone, FIELD_LIMITS.PHONE_MAX);
    }
    batch.set(doc(db, 'users', cred.user.uid, 'private', 'info'), privPayload);

    batch.set(doc(db, 'studentProfiles', cred.user.uid), {
      uid: cred.user.uid,
      fullName: cleanName,
      rollNumber: cleanRoll,
      hostelName: cleanHostel,
      floor: cleanFloor,
      roomNumber: cleanRoom,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    if (createdStuUser) {
      try {
        await deleteUser(createdStuUser);
      } catch {
        // Ignore rollback error
      }
    }
    throw new Error(mapAuthErrorMessage(error));
  } finally {
    try {
      await firebaseSignOut(secondaryAuth);
    } catch {
      // Ignore secondary signout failure
    }
  }
}

export function subscribeEmployees(
  isAdmin: boolean,
  onData: (employees: EmployeeProfile[]) => void
): Unsubscribe {
  const path = 'employeeProfiles';
  const q = isAdmin
    ? query(collection(db, path), orderBy('fullName', 'asc'), limit(100))
    : query(collection(db, path), where('active', '==', true), limit(100));

  return onSnapshot(
    q,
    async (snap) => {
      const baseItems: EmployeeProfile[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: d.id,
          uid: d.uid,
          fullName: d.fullName,
          specialty: d.specialty,
          assignedCategories: Array.isArray(d.assignedCategories) ? d.assignedCategories : [],
          availability: d.availability,
          assignedCount: Number(d.assignedCount ?? 0),
          completedCount: Number(d.completedCount ?? 0),
          active: Boolean(d.active),
          createdAtMs: tsToMs(d.createdAt),
          updatedAtMs: tsToMs(d.updatedAt),
        };
      });

      if (isAdmin && baseItems.length > 0) {
        const enriched = await Promise.all(
          baseItems.map(async (emp) => {
            try {
              const contactSnap = await getDoc(doc(db, 'employeeProfiles', emp.id, 'private', 'contact'));
              if (contactSnap.exists()) {
                const cData = contactSnap.data();
                return {
                  ...emp,
                  email: typeof cData.email === 'string' ? cData.email : undefined,
                  phone: typeof cData.phone === 'string' ? cData.phone : undefined,
                };
              }
            } catch {
              // Ignore optional contact read failure
            }
            return emp;
          })
        );
        enriched.sort((a, b) => a.fullName.localeCompare(b.fullName));
        onData(enriched);
        return;
      }

      baseItems.sort((a, b) => a.fullName.localeCompare(b.fullName));
      onData(baseItems);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function createOrUpdateEmployee(params: {
  id?: string;
  uid?: string;
  fullName: string;
  specialty: string;
  assignedCategories: string[];
  availability: EmployeeAvailability;
  active: boolean;
  email: string;
  password?: string;
  phone?: string;
  adminUid: string;
}): Promise<void> {
  const empId = params.id || makeDocId('emp');
  const cleanName = clampString(params.fullName, FIELD_LIMITS.NAME_MAX);
  const cleanSpecialty = clampString(params.specialty, 100);
  const cleanEmail = clampString(params.email.trim().toLowerCase(), FIELD_LIMITS.EMAIL_MAX);
  const cleanCategories = params.assignedCategories.slice(0, 20);

  if (params.id) {
    const path = `employeeProfiles/${empId}`;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'employeeProfiles', empId), {
        fullName: cleanName,
        specialty: cleanSpecialty,
        assignedCategories: cleanCategories,
        availability: params.availability,
        active: params.active,
        updatedAt: serverTimestamp(),
      });
      if (params.uid) {
        batch.update(doc(db, 'users', params.uid), {
          displayName: cleanName,
          active: params.active,
          updatedAt: serverTimestamp(),
        });
      }
      if (cleanEmail) {
        const contactPayload: Record<string, unknown> = {
          employeeId: empId,
          email: cleanEmail,
          updatedAt: serverTimestamp(),
        };
        if (params.phone && params.phone.trim()) {
          contactPayload.phone = clampString(params.phone, FIELD_LIMITS.PHONE_MAX);
        }
        batch.set(doc(db, 'employeeProfiles', empId, 'private', 'contact'), contactPayload);
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    return;
  }

  if (!cleanEmail) {
    throw new Error('A valid employee email address is required.');
  }

  const trimmedPassword = params.password?.trim() || '';
  if (trimmedPassword.length > 0 && trimmedPassword.length < 6) {
    throw new Error('If setting a password, it must be at least 6 characters long.');
  }

  const inviteId = makeDocId('inv');

  if (!trimmedPassword) {
    // Google Sign-In authorized employee provisioning (no password credential created)
    const path = `employeeProfiles/${empId}`;
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'employeeProfiles', empId), {
        id: empId,
        fullName: cleanName,
        specialty: cleanSpecialty,
        assignedCategories: cleanCategories,
        availability: params.availability,
        assignedCount: 0,
        completedCount: 0,
        active: params.active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const contactPayload: Record<string, unknown> = {
        employeeId: empId,
        email: cleanEmail,
        updatedAt: serverTimestamp(),
      };
      if (params.phone && params.phone.trim()) {
        contactPayload.phone = clampString(params.phone, FIELD_LIMITS.PHONE_MAX);
      }
      batch.set(doc(db, 'employeeProfiles', empId, 'private', 'contact'), contactPayload);

      batch.set(doc(db, 'roleInvites', inviteId), {
        id: inviteId,
        emailLower: cleanEmail,
        role: 'employee',
        fullName: cleanName,
        employeeProfileId: empId,
        createdByUid: params.adminUid,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  const secondaryAuth = getSecondaryAuth();
  let createdEmpUser: import('firebase/auth').User | null = null;
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, trimmedPassword);
    createdEmpUser = cred.user;
    await updateProfile(cred.user, { displayName: cleanName });

    const batch = writeBatch(db);
    batch.set(doc(db, 'users', cred.user.uid), {
      uid: cred.user.uid,
      displayName: cleanName,
      role: 'employee',
      active: params.active,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const userPriv: Record<string, unknown> = {
      uid: cred.user.uid,
      email: cleanEmail,
      updatedAt: serverTimestamp(),
    };
    if (params.phone && params.phone.trim()) {
      userPriv.phone = clampString(params.phone, FIELD_LIMITS.PHONE_MAX);
    }
    batch.set(doc(db, 'users', cred.user.uid, 'private', 'info'), userPriv);

    batch.set(doc(db, 'employeeProfiles', empId), {
      id: empId,
      uid: cred.user.uid,
      fullName: cleanName,
      specialty: cleanSpecialty,
      assignedCategories: cleanCategories,
      availability: params.availability,
      assignedCount: 0,
      completedCount: 0,
      active: params.active,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const contactPayload: Record<string, unknown> = {
      employeeId: empId,
      email: cleanEmail,
      updatedAt: serverTimestamp(),
    };
    if (params.phone && params.phone.trim()) {
      contactPayload.phone = clampString(params.phone, FIELD_LIMITS.PHONE_MAX);
    }
    batch.set(doc(db, 'employeeProfiles', empId, 'private', 'contact'), contactPayload);

    // Also store an authorized invite so Google Sign-In resolves seamlessly even if Auth issues a separate UID
    batch.set(doc(db, 'roleInvites', inviteId), {
      id: inviteId,
      emailLower: cleanEmail,
      role: 'employee',
      fullName: cleanName,
      employeeProfileId: empId,
      createdByUid: params.adminUid,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    if (createdEmpUser) {
      try {
        await deleteUser(createdEmpUser);
      } catch {
        // Ignore rollback failure
      }
    }
    throw new Error(mapAuthErrorMessage(error));
  } finally {
    try {
      await firebaseSignOut(secondaryAuth);
    } catch {
      // Ignore secondary signout failure
    }
  }
}

export async function updateMyEmployeeAvailability(
  employeeProfileId: string,
  availability: EmployeeAvailability
): Promise<void> {
  const path = `employeeProfiles/${employeeProfileId}`;
  try {
    await updateDoc(doc(db, 'employeeProfiles', employeeProfileId), {
      availability,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// External Staff Entry & Exit Management (Admin Only)
// -----------------------------------------------------------------------------
export function subscribeExternalStaff(onData: (staff: ExternalStaffRecord[]) => void): Unsubscribe {
  const path = 'externalStaff';
  return onSnapshot(
    query(collection(db, path), orderBy('fullName', 'asc'), limit(150)),
    (snap) => {
      onData(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: d.id,
            fullName: d.fullName,
            organization: d.organization,
            contactNumber: d.contactNumber,
            createdAtMs: tsToMs(d.createdAt),
            updatedAtMs: tsToMs(d.updatedAt),
          };
        })
      );
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeExternalVisits(onData: (visits: ExternalStaffVisit[]) => void): Unsubscribe {
  const path = 'externalStaffVisits';
  return onSnapshot(
    query(collection(db, path), orderBy('entryTime', 'desc'), limit(200)),
    (snap) => {
      onData(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: d.id,
            staffId: d.staffId,
            staffName: d.staffName,
            organization: d.organization,
            contactNumber: d.contactNumber,
            purpose: d.purpose,
            hostelArea: d.hostelArea,
            authorizedByStaff: d.authorizedByStaff,
            entryDate: d.entryDate,
            entryTimeMs: tsToMs(d.entryTime),
            exitTimeMs: d.exitTime ? tsToMs(d.exitTime) : undefined,
            status: d.status,
            registeredByUid: d.registeredByUid,
            exitRecordedByUid: d.exitRecordedByUid,
            createdAtMs: tsToMs(d.createdAt),
            updatedAtMs: tsToMs(d.updatedAt),
          };
        })
      );
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function registerExternalStaffEntry(params: {
  existingStaff: ExternalStaffRecord[];
  existingVisits: ExternalStaffVisit[];
  fullName: string;
  organization: string;
  contactNumber: string;
  purpose: string;
  hostelArea: string;
  authorizedByStaff?: string;
  adminUid: string;
}): Promise<void> {
  const cleanName = clampString(params.fullName, FIELD_LIMITS.NAME_MAX);
  const cleanOrg = clampString(params.organization, FIELD_LIMITS.NAME_MAX);
  const cleanContact = clampString(params.contactNumber, FIELD_LIMITS.PHONE_MAX);

  const matchedStaff = params.existingStaff.find(
    (s) =>
      s.fullName.toLowerCase() === cleanName.toLowerCase() &&
      s.contactNumber === cleanContact
  );

  const staffId = matchedStaff?.id || makeDocId('ext');
  if (hasActiveExternalVisit(params.existingVisits, staffId)) {
    throw new Error(
      `${cleanName} already has an active entry inside the hostel. Record their exit before logging a new entry.`
    );
  }

  const visitId = makeDocId('vis');
  const path = `externalStaffVisits/${visitId}`;
  try {
    const batch = writeBatch(db);
    if (!matchedStaff) {
      batch.set(doc(db, 'externalStaff', staffId), {
        id: staffId,
        fullName: cleanName,
        organization: cleanOrg,
        contactNumber: cleanContact,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const visitPayload: Record<string, unknown> = {
      id: visitId,
      staffId,
      staffName: cleanName,
      organization: cleanOrg,
      contactNumber: cleanContact,
      purpose: clampString(params.purpose, FIELD_LIMITS.PURPOSE_MAX),
      hostelArea: clampString(params.hostelArea, 120),
      entryDate: todayStr,
      entryTime: serverTimestamp(),
      status: 'Active',
      registeredByUid: params.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.authorizedByStaff && params.authorizedByStaff.trim()) {
      visitPayload.authorizedByStaff = clampString(params.authorizedByStaff, FIELD_LIMITS.NAME_MAX);
    }

    batch.set(doc(db, 'externalStaffVisits', visitId), visitPayload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function recordExternalStaffExit(
  visitId: string,
  adminUid: string
): Promise<void> {
  const path = `externalStaffVisits/${visitId}`;
  try {
    await updateDoc(doc(db, 'externalStaffVisits', visitId), {
      status: 'Completed',
      exitTime: serverTimestamp(),
      exitRecordedByUid: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Notifications & Audit Logs
// -----------------------------------------------------------------------------
export function subscribeNotifications(
  uid: string,
  onData: (items: NotificationRecord[]) => void
): Unsubscribe {
  const path = 'notifications';
  return onSnapshot(
    query(collection(db, path), where('recipientUid', '==', uid), limit(100)),
    (snap) => {
      const items: NotificationRecord[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: d.id,
          recipientUid: d.recipientUid,
          recipientRole: d.recipientRole,
          title: d.title,
          message: d.message,
          type: d.type as NotificationType,
          entityId: d.entityId,
          isRead: Boolean(d.isRead),
          createdAtMs: tsToMs(d.createdAt),
        };
      });
      items.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { isRead: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(notifications: NotificationRecord[]): Promise<void> {
  const unread = notifications.filter((n) => !n.isRead);
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const item of unread.slice(0, 50)) {
      batch.update(doc(db, 'notifications', item.id), { isRead: true });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications');
  }
}

export function subscribeAuditLogs(onData: (logs: AuditLogRecord[]) => void): Unsubscribe {
  const path = 'auditLogs';
  return onSnapshot(
    query(collection(db, path), orderBy('createdAt', 'desc'), limit(100)),
    (snap) => {
      onData(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: d.id,
            actorUid: d.actorUid,
            actorName: d.actorName,
            actorRole: d.actorRole,
            action: d.action,
            targetCollection: d.targetCollection,
            targetId: d.targetId,
            details: d.details,
            createdAtMs: tsToMs(d.createdAt),
          };
        })
      );
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}
