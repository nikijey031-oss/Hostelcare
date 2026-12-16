import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User as FirebaseUser } from 'firebase/auth';
import { auth } from './lib/firebase';
import {
  fetchEmployeeProfileByUid,
  fetchStudentProfile,
  resolveOrBootstrapUser,
  subscribeAuditLogs,
  subscribeCategories,
  subscribeComplaintsForRole,
  subscribeEmergenciesForRole,
  subscribeEmployees,
  subscribeEscalationHistory,
  subscribeEscalationRules,
  subscribeExternalStaff,
  subscribeExternalVisits,
  subscribeNotifications,
  subscribeStudents,
  waitForPendingRegistration,
} from './lib/hostelService';
import {
  AuditLogRecord,
  ComplaintCategory,
  ComplaintRecord,
  EmergencyReport,
  EmployeeProfile,
  EscalationHistoryEntry,
  EscalationRule,
  ExternalStaffRecord,
  ExternalStaffVisit,
  NotificationRecord,
  StudentProfile,
  UserProfile,
  UserRole,
} from './domain/types';
import { resolveAuthorizedRoute } from './domain/workflow';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { StudentPortal } from './components/StudentPortal';
import { EmployeePortal } from './components/EmployeePortal';
import { AdminPortal } from './components/AdminPortal';

function HostelCareShell() {
  const [authReady, setAuthReady] = useState(false);
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [studentProfile, setStudentProfile] = useState<StudentProfile | null>(null);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [routeNotice, setRouteNotice] = useState<string | null>(null);
  const [portalAuthError, setPortalAuthError] = useState<string | null>(null);
  const attemptedPortalRef = useRef<UserRole | null>(null);

  const [categories, setCategories] = useState<ComplaintCategory[]>([]);
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeProfile[]>([]);
  const [students, setStudents] = useState<StudentProfile[]>([]);
  const [emergencies, setEmergencies] = useState<EmergencyReport[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [escalationRules, setEscalationRules] = useState<EscalationRule[]>([]);
  const [escalationHistory, setEscalationHistory] = useState<EscalationHistoryEntry[]>([]);
  const [externalStaff, setExternalStaff] = useState<ExternalStaffRecord[]>([]);
  const [externalVisits, setExternalVisits] = useState<ExternalStaffVisit[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);

  const enforceProtectedRoute = useCallback((activeRole: UserProfile['role'] | null) => {
    const decision = resolveAuthorizedRoute(activeRole, window.location.pathname);
    if (window.location.pathname !== decision.targetPath) {
      window.history.replaceState(null, '', decision.targetPath);
    }
    if (decision.blockedUnauthorized && activeRole) {
      setRouteNotice(
        `Protected Route Notice: Unauthorized route blocked. Redirected to your verified ${activeRole} portal.`
      );
    } else if (
      activeRole &&
      attemptedPortalRef.current &&
      attemptedPortalRef.current !== activeRole
    ) {
      setRouteNotice(
        `Role Verification Notice: Your account is registered as "${activeRole}". Redirected strictly to your verified ${activeRole} portal.`
      );
    }
    if (activeRole) {
      attemptedPortalRef.current = null;
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (current) => {
      setFbUser(current);
      if (!current) {
        setUserProfile(null);
        setStudentProfile(null);
        setNeedsOnboarding(false);
        enforceProtectedRoute(null);
        setAuthReady(true);
        return;
      }

      setAuthReady(false);
      const pathname = window.location.pathname;
      const attemptedRole =
        attemptedPortalRef.current ??
        (pathname === '/login/employee'
          ? 'employee'
          : pathname === '/login/admin'
          ? 'admin'
          : pathname === '/login/student' || pathname === '/register'
          ? 'student'
          : null);
      const isGoogleSignIn = current.providerData.some((p) => p?.providerId === 'google.com');

      try {
        const pendingReg = waitForPendingRegistration();
        if (pendingReg) {
          try {
            await pendingReg;
          } catch {
            // Registration failed and rolled back; abort if user was deleted/signed out
          }
          if (auth.currentUser?.uid !== current.uid) {
            return;
          }
        }

        const { user, inactiveEmployee } = await resolveOrBootstrapUser({
          uid: current.uid,
          email: current.email || '',
          displayName: current.displayName || 'HostelCare User',
          emailVerified: current.emailVerified,
        });

        if (attemptedRole === 'employee') {
          if (inactiveEmployee) {
            attemptedPortalRef.current = null;
            setPortalAuthError(
              'This maintenance employee account is inactive. Please contact the hostel administrator.'
            );
            await signOut(auth);
            return;
          }
          if (!user || user.role !== 'employee') {
            attemptedPortalRef.current = null;
            setPortalAuthError(
              isGoogleSignIn || !user
                ? 'This Google account is not registered as a maintenance employee. Please contact the hostel administrator.'
                : 'This account is not authorized as a maintenance employee. Please use the appropriate portal login.'
            );
            await signOut(auth);
            return;
          }
          const empProf = await fetchEmployeeProfileByUid(current.uid);
          if (!user.active || (empProf && !empProf.active)) {
            attemptedPortalRef.current = null;
            setPortalAuthError(
              'This maintenance employee account is inactive. Please contact the hostel administrator.'
            );
            await signOut(auth);
            return;
          }
        }

        if (attemptedRole === 'admin' && !user) {
          attemptedPortalRef.current = null;
          setPortalAuthError(
            'This account is not registered as an administrator. Public administrator registration is disabled.'
          );
          await signOut(auth);
          return;
        }

        if (!user) {
          if (inactiveEmployee) {
            attemptedPortalRef.current = null;
            setPortalAuthError(
              'This maintenance employee account is inactive. Please contact the hostel administrator.'
            );
            await signOut(auth);
            return;
          }
          const allowStudentOnboarding =
            attemptedRole === 'student' ||
            pathname === '/login/student' ||
            pathname === '/register' ||
            pathname === '/login';
          if (!allowStudentOnboarding) {
            attemptedPortalRef.current = null;
            setPortalAuthError('This account is not authorized for the selected portal.');
            await signOut(auth);
            return;
          }
          setPortalAuthError(null);
          setUserProfile(null);
          setNeedsOnboarding(true);
        } else {
          // Backend role cross-check via Express Firebase ID token verification
          try {
            const idToken = await current.getIdToken();
            const verifyResp = await fetch('/api/auth/verify-role', {
              method: 'POST',
              headers: { Authorization: `Bearer ${idToken}` },
            });
            if (verifyResp.ok) {
              const verified = (await verifyResp.json()) as { role?: string };
              if (verified.role && verified.role !== user.role) {
                user.role = verified.role as UserProfile['role'];
              }
            }
          } catch {
            // Firestore rules remain authoritative if offline verification is unreachable
          }

          if (user.role === 'employee') {
            const empProf = await fetchEmployeeProfileByUid(current.uid);
            if (empProf && !empProf.active) {
              user.active = false;
            }
          }

          setPortalAuthError(null);
          setUserProfile(user);
          setNeedsOnboarding(false);
          enforceProtectedRoute(user.role);

          if (user.role === 'student') {
            const stu = await fetchStudentProfile(current.uid);
            setStudentProfile(stu);
          }
        }
      } catch (err) {
        attemptedPortalRef.current = null;
        const rawMsg = err instanceof Error ? err.message : '';
        const friendlyMsg =
          rawMsg.startsWith('{') || rawMsg.includes('Missing or insufficient permissions')
            ? 'Unable to verify account permissions. Please sign in again or contact Hostel Administration.'
            : rawMsg || 'Unable to verify account permissions.';
        setPortalAuthError(friendlyMsg);
        await signOut(auth);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [enforceProtectedRoute]);

  const role = userProfile?.role;
  const uid = userProfile?.uid;

  useEffect(() => {
    if (!authReady) return;
    const onPopState = () => {
      enforceProtectedRoute(role ?? null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [authReady, role, enforceProtectedRoute]);

  useEffect(() => {
    if (!authReady || !uid || !role) return;

    const unsubs: Array<() => void> = [];
    const isAdmin = role === 'admin';

    unsubs.push(subscribeCategories(isAdmin, setCategories));
    unsubs.push(subscribeComplaintsForRole(role, uid, setComplaints));
    unsubs.push(subscribeEmployees(isAdmin, setEmployees));
    unsubs.push(subscribeNotifications(uid, setNotifications));

    if (role === 'student' || role === 'admin') {
      unsubs.push(subscribeEmergenciesForRole(role, uid, setEmergencies));
    } else {
      setEmergencies([]);
    }

    if (isAdmin) {
      unsubs.push(subscribeStudents(setStudents));
      unsubs.push(subscribeEscalationRules(setEscalationRules));
      unsubs.push(subscribeEscalationHistory(setEscalationHistory));
      unsubs.push(subscribeExternalStaff(setExternalStaff));
      unsubs.push(subscribeExternalVisits(setExternalVisits));
      unsubs.push(subscribeAuditLogs(setAuditLogs));
    } else {
      setStudents([]);
    }

    return () => {
      for (const u of unsubs) u();
    };
  }, [authReady, uid, role]);

  const myEmployeeProfile = useMemo(() => {
    if (role !== 'employee' || !uid) return null;
    return employees.find((e) => e.uid === uid) || null;
  }, [employees, role, uid]);

  async function handleSignOut() {
    setRouteNotice(null);
    setPortalAuthError(null);
    attemptedPortalRef.current = null;
    await signOut(auth);
    window.history.replaceState(null, '', '/login');
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F5F5F5] flex items-center justify-center p-6">
        <div className="bg-white border border-[#E5E5E5] rounded-lg px-6 py-5 text-sm text-[#666666]">
          Verifying session and permissions...
        </div>
      </div>
    );
  }

  if (!fbUser || needsOnboarding || !userProfile) {
    return (
      <AuthGate
        firebaseUser={
          fbUser
            ? {
                uid: fbUser.uid,
                email: fbUser.email || '',
                displayName: fbUser.displayName || '',
              }
            : null
        }
        needsStudentOnboarding={Boolean(fbUser && needsOnboarding)}
        externalError={portalAuthError}
        onClearExternalError={() => setPortalAuthError(null)}
        onAttemptPortalLogin={(selectedRole) => {
          setPortalAuthError(null);
          attemptedPortalRef.current = selectedRole;
        }}
        onCompletedRegistration={(u, stu) => {
          setPortalAuthError(null);
          setUserProfile(u);
          setStudentProfile(stu);
          setNeedsOnboarding(false);
          enforceProtectedRoute(u.role);
        }}
      />
    );
  }

  if (!userProfile.active || (userProfile.role === 'employee' && myEmployeeProfile && !myEmployeeProfile.active)) {
    return (
      <div className="min-h-screen bg-[#F5F5F5] flex items-center justify-center p-6">
        <div className="max-w-md bg-white border border-[#E5E5E5] rounded-lg p-6 space-y-3 text-center">
          <h2 className="text-lg font-bold text-black">Account Deactivated</h2>
          <p className="text-sm text-[#666666]">
            Your HostelCare access has been deactivated by Hostel Administration.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="px-4 py-2 text-sm font-medium text-white bg-black rounded-md hover:bg-[#222222]"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {routeNotice && (
        <div className="bg-[#222222] text-white border-b border-black px-6 py-2.5 text-xs flex items-center justify-between gap-4">
          <span className="font-medium">{routeNotice}</span>
          <button
            type="button"
            onClick={() => setRouteNotice(null)}
            className="underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {userProfile.role === 'student' ? (
        <StudentPortal
          user={userProfile}
          studentProfile={studentProfile}
          userEmail={fbUser.email || ''}
          categories={categories}
          complaints={complaints}
          emergencies={emergencies}
          notifications={notifications}
          onProfileUpdated={setStudentProfile}
          onSignOut={handleSignOut}
        />
      ) : userProfile.role === 'employee' ? (
        <EmployeePortal
          user={userProfile}
          userEmail={fbUser.email || ''}
          myEmployeeProfile={myEmployeeProfile}
          complaints={complaints}
          notifications={notifications}
          onSignOut={handleSignOut}
        />
      ) : (
        <AdminPortal
          user={userProfile}
          userEmail={fbUser.email || ''}
          categories={categories}
          complaints={complaints}
          employees={employees}
          students={students}
          emergencies={emergencies}
          escalationRules={escalationRules}
          escalationHistory={escalationHistory}
          externalStaff={externalStaff}
          externalVisits={externalVisits}
          notifications={notifications}
          auditLogs={auditLogs}
          onSignOut={handleSignOut}
        />
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <HostelCareShell />
    </ErrorBoundary>
  );
}
