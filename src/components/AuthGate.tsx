import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  GraduationCap,
  KeyRound,
  Lock,
  LogIn,
  ShieldCheck,
  UserPlus,
  Wrench,
} from 'lucide-react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import {
  checkAdminSetupAvailable,
  completeStudentRegistration,
  loginWithEmailPassword,
  mapAuthErrorMessage,
  registerStudentWithEmailPassword,
  setupInitialAdminWithEmailPassword,
} from '../lib/hostelService';
import { StudentProfile, UserProfile, UserRole } from '../domain/types';

function GoogleLogo() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

type AuthView =
  | 'selector'
  | 'login_student'
  | 'login_employee'
  | 'login_admin'
  | 'register'
  | 'admin_setup';

function viewFromPathname(pathname: string): AuthView {
  if (pathname === '/login/student') return 'login_student';
  if (pathname === '/login/employee') return 'login_employee';
  if (pathname === '/login/admin') return 'login_admin';
  if (pathname === '/register') return 'register';
  return 'selector';
}

function pathForView(view: AuthView): string {
  switch (view) {
    case 'login_student':
      return '/login/student';
    case 'login_employee':
      return '/login/employee';
    case 'login_admin':
      return '/login/admin';
    case 'register':
      return '/register';
    default:
      return '/login';
  }
}

export function AuthGate({
  firebaseUser,
  needsStudentOnboarding,
  externalError,
  onClearExternalError,
  onCompletedRegistration,
  onAttemptPortalLogin,
}: {
  firebaseUser: { uid: string; email: string; displayName: string } | null;
  needsStudentOnboarding: boolean;
  externalError?: string | null;
  onClearExternalError?: () => void;
  onCompletedRegistration: (user: UserProfile, studentProfile: StudentProfile) => void;
  onAttemptPortalLogin?: (selectedRole: UserRole) => void;
}) {
  const [view, setView] = useState<AuthView>(() => viewFromPathname(window.location.pathname));
  const [adminSetupAvailable, setAdminSetupAvailable] = useState(false);

  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Login Form State
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Student Registration Form State
  const [fullName, setFullName] = useState(firebaseUser?.displayName || '');
  const [rollNumber, setRollNumber] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [hostelName, setHostelName] = useState('');
  const [floor, setFloor] = useState('1');
  const [roomNumber, setRoomNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');

  // Initial Admin Setup Form State
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');

  const visibleError = authError || externalError || null;

  function navigateView(nextView: AuthView) {
    setView(nextView);
    setAuthError(null);
    onClearExternalError?.();
    const nextPath = pathForView(nextView);
    if (window.location.pathname !== nextPath) {
      window.history.replaceState(null, '', nextPath);
    }
  }

  useEffect(() => {
    let active = true;
    checkAdminSetupAvailable().then((avail) => {
      if (active) setAdminSetupAvailable(avail);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleEmailLogin(e: React.FormEvent, intendedRole: UserRole) {
    e.preventDefault();
    setAuthError(null);
    onClearExternalError?.();
    setSubmitting(true);
    onAttemptPortalLogin?.(intendedRole);
    try {
      await loginWithEmailPassword(loginEmail, loginPassword);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSignIn(intendedRole: UserRole) {
    setAuthError(null);
    onClearExternalError?.();
    setSubmitting(true);
    onAttemptPortalLogin?.(intendedRole);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(mapAuthErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStudentEmailRegister(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    onClearExternalError?.();
    const cleanHostel = hostelName.trim();
    if (!cleanHostel) {
      setAuthError('Please enter your Hostel Name.');
      return;
    }
    if (regPassword.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await registerStudentWithEmailPassword({
        fullName: fullName.trim(),
        rollNumber: rollNumber.trim(),
        email: regEmail.trim(),
        hostelName: cleanHostel,
        floor: floor.trim() || '1',
        roomNumber: roomNumber.trim(),
        phone: phone.trim() || undefined,
        password: regPassword,
      });
      onCompletedRegistration(result.user, result.studentProfile);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not complete student registration.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleInitialAdminSetup(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    onClearExternalError?.();
    if (adminPassword.length < 6) {
      setAuthError('Administrator password must be at least 6 characters.');
      return;
    }
    if (adminPassword !== adminConfirmPassword) {
      setAuthError('Administrator passwords do not match.');
      return;
    }
    setSubmitting(true);
    onAttemptPortalLogin?.('admin');
    try {
      await setupInitialAdminWithEmailPassword({
        fullName: adminName.trim(),
        email: adminEmail.trim(),
        password: adminPassword,
      });
      setAdminSetupAvailable(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Initial admin setup failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleStudentOnboarding(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser) return;
    const cleanHostel = hostelName.trim();
    if (!cleanHostel) {
      setAuthError('Please enter your Hostel Name.');
      return;
    }
    setAuthError(null);
    onClearExternalError?.();
    setSubmitting(true);
    try {
      const result = await completeStudentRegistration({
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        fullName: fullName.trim() || firebaseUser.displayName || 'Student',
        rollNumber: rollNumber.trim(),
        hostelName: cleanHostel,
        floor: floor.trim() || '1',
        roomNumber: roomNumber.trim(),
        phone: phone.trim() || undefined,
      });
      onCompletedRegistration(result.user, result.studentProfile);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not complete registration.');
    } finally {
      setSubmitting(false);
    }
  }

  if (firebaseUser && needsStudentOnboarding) {
    return (
      <div className="min-h-screen bg-[#F5F5F5] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-[#E5E5E5] rounded-lg p-8 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
                Student Residency Setup
              </div>
              <h1 className="text-2xl font-bold text-black">Complete Your Hostel Profile</h1>
              <p className="text-sm text-[#666666]">
                Signed in as {firebaseUser.email}. Enter your hostel name and room details to activate your Student Portal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="text-xs font-medium text-[#666666] hover:text-black underline shrink-0"
            >
              Sign Out
            </button>
          </div>

          {visibleError && (
            <div className="bg-[#F5F5F5] border border-black text-black text-sm rounded-md px-4 py-3">
              {visibleError}
            </div>
          )}

          <form onSubmit={handleGoogleStudentOnboarding} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder="Enter full name"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Student ID
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={rollNumber}
                  onChange={(e) => setRollNumber(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder="e.g. STU2026-104"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Hostel Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={hostelName}
                  onChange={(e) => setHostelName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder="Enter your hostel name"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">Floor</label>
                <input
                  type="text"
                  required
                  maxLength={30}
                  value={floor}
                  onChange={(e) => setFloor(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder="2"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Room Number
                </label>
                <input
                  type="text"
                  required
                  maxLength={30}
                  value={roomNumber}
                  onChange={(e) => setRoomNumber(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder="204"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#222222] mb-1">
                Contact Number (Optional)
              </label>
              <input
                type="tel"
                maxLength={32}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                placeholder="+1 555 0140"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60 transition-colors"
            >
              {submitting ? 'Saving Profile...' : 'Continue to Student Portal'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const portalMeta: Record<'login_student' | 'login_employee' | 'login_admin', {
    role: UserRole;
    title: string;
    subtitle: string;
    placeholder: string;
    allowGoogle: boolean;
    icon: React.ReactNode;
  }> = {
    login_student: {
      role: 'student',
      title: 'Student Portal Login',
      subtitle: 'Sign in to submit maintenance complaints, track repair progress, and report urgent issues.',
      placeholder: 'student@institution.edu',
      allowGoogle: true,
      icon: <GraduationCap className="w-5 h-5" />,
    },
    login_employee: {
      role: 'employee',
      title: 'Maintenance Staff Login',
      subtitle:
        'Sign in with your authorized Google account or administrator-issued credentials to view and complete assigned work orders.',
      placeholder: 'staff@institution.edu',
      allowGoogle: true,
      icon: <Wrench className="w-5 h-5" />,
    },
    login_admin: {
      role: 'admin',
      title: 'Administrator Portal Login',
      subtitle: 'Restricted institutional access for hostel management, escalation control, and staff dispatch.',
      placeholder: 'warden@institution.edu',
      allowGoogle: true,
      icon: <ShieldCheck className="w-5 h-5" />,
    },
  };

  return (
    <div className="min-h-screen bg-[#F5F5F5] text-black flex flex-col">
      <header className="bg-white border-b border-[#E5E5E5] px-6 py-4 flex items-center justify-between gap-6">
        <button
          type="button"
          onClick={() => navigateView('selector')}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left"
        >
          <div className="w-8 h-8 rounded-md bg-black text-white flex items-center justify-center">
            <Building2 className="w-4 h-4" />
          </div>
          <span className="text-lg font-bold tracking-tight text-black">HostelCare</span>
        </button>
        <div className="text-xs text-[#666666] hidden sm:block">
          Hostel Complaint &amp; Maintenance Management Portal
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        {view === 'selector' && (
          <div className="max-w-4xl w-full space-y-8">
            <div className="text-center space-y-2 max-w-2xl mx-auto">
              <div className="text-xs font-semibold uppercase tracking-widest text-[#666666]">
                Role-Based Access Control
              </div>
              <h1 className="text-3xl font-bold tracking-tight text-black">
                Select Your Portal to Sign In
              </h1>
              <p className="text-sm text-[#666666]">
                Each role operates in an isolated workspace verified against your Firestore account profile.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <button
                type="button"
                onClick={() => navigateView('login_student')}
                className="bg-white border border-[#E5E5E5] hover:border-black rounded-lg p-6 text-left flex flex-col justify-between gap-6 transition-colors group"
              >
                <div className="space-y-3">
                  <div className="w-10 h-10 rounded-md bg-[#F5F5F5] border border-[#E5E5E5] text-black flex items-center justify-center group-hover:bg-black group-hover:text-white transition-colors">
                    <GraduationCap className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-black">Student Login</h2>
                    <p className="text-xs text-[#666666] mt-1 leading-relaxed">
                      Submit maintenance issues, view SLA timelines, report emergencies, and update your hostel room profile.
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs font-semibold text-black pt-4 border-t border-[#E5E5E5]">
                  <span>Enter Student Login</span>
                  <ArrowRight className="w-4 h-4" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigateView('login_employee')}
                className="bg-white border border-[#E5E5E5] hover:border-black rounded-lg p-6 text-left flex flex-col justify-between gap-6 transition-colors group"
              >
                <div className="space-y-3">
                  <div className="w-10 h-10 rounded-md bg-[#F5F5F5] border border-[#E5E5E5] text-black flex items-center justify-center group-hover:bg-black group-hover:text-white transition-colors">
                    <Wrench className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-black">Maintenance Staff Login</h2>
                    <p className="text-xs text-[#666666] mt-1 leading-relaxed">
                      View assigned maintenance tasks, acknowledge repair orders, update progress notes, and mark work completed.
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs font-semibold text-black pt-4 border-t border-[#E5E5E5]">
                  <span>Enter Staff Login</span>
                  <ArrowRight className="w-4 h-4" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigateView('login_admin')}
                className="bg-white border border-[#E5E5E5] hover:border-black rounded-lg p-6 text-left flex flex-col justify-between gap-6 transition-colors group"
              >
                <div className="space-y-3">
                  <div className="w-10 h-10 rounded-md bg-[#F5F5F5] border border-[#E5E5E5] text-black flex items-center justify-center group-hover:bg-black group-hover:text-white transition-colors">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-black">Administrator Login</h2>
                    <p className="text-xs text-[#666666] mt-1 leading-relaxed">
                      Manage hostel complaints, assign technicians, monitor escalations, emergencies, and external staff logs.
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs font-semibold text-black pt-4 border-t border-[#E5E5E5]">
                  <span>Enter Admin Login</span>
                  <ArrowRight className="w-4 h-4" />
                </div>
              </button>
            </div>

            <div className="bg-white border border-[#E5E5E5] rounded-lg px-6 py-4 flex flex-wrap items-center justify-between gap-4">
              <div className="text-xs text-[#666666]">
                New hostel resident? Register your student account with your Student ID and Hostel Name.
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => navigateView('register')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222] transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Student Registration
                </button>
                {adminSetupAvailable && (
                  <button
                    type="button"
                    onClick={() => navigateView('admin_setup')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-black bg-[#F5F5F5] border border-[#E5E5E5] rounded-md hover:border-black transition-colors"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Initial Admin Setup
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {(view === 'login_student' || view === 'login_employee' || view === 'login_admin') && (
          <div className="max-w-md w-full bg-white border border-[#E5E5E5] rounded-lg p-7 space-y-6">
            <div className="flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => navigateView('selector')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#666666] hover:text-black"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                All Portals
              </button>
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#666666]">
                {portalMeta[view].role}
              </span>
            </div>

            <div className="space-y-2">
              <div className="w-10 h-10 rounded-md bg-black text-white flex items-center justify-center">
                {portalMeta[view].icon}
              </div>
              <h1 className="text-xl font-bold text-black">{portalMeta[view].title}</h1>
              <p className="text-xs text-[#666666] leading-relaxed">
                {portalMeta[view].subtitle}
              </p>
            </div>

            {visibleError && (
              <div className="bg-[#F5F5F5] border border-black text-black text-xs sm:text-sm rounded-md px-4 py-3 leading-relaxed">
                {visibleError}
              </div>
            )}

            {view === 'login_employee' && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => handleGoogleSignIn('employee')}
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-black bg-white border border-black rounded-md hover:bg-[#F5F5F5] disabled:opacity-60 transition-colors"
                >
                  <GoogleLogo />
                  Continue with Google
                </button>

                <div className="relative flex items-center">
                  <div className="flex-grow border-t border-[#E5E5E5]" />
                  <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-[#666666]">
                    or sign in with email and password
                  </span>
                  <div className="flex-grow border-t border-[#E5E5E5]" />
                </div>
              </div>
            )}

            <form
              onSubmit={(e) => handleEmailLogin(e, portalMeta[view].role)}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder={portalMeta[view].placeholder}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder="Enter password"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60 transition-colors"
              >
                <LogIn className="w-4 h-4" />
                {submitting
                  ? 'Verifying Role...'
                  : view === 'login_employee'
                  ? 'Sign in with Email and Password'
                  : 'Sign In'}
              </button>
            </form>

            {portalMeta[view].allowGoogle && view !== 'login_employee' && (
              <>
                <div className="relative flex items-center">
                  <div className="flex-grow border-t border-[#E5E5E5]" />
                  <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-[#666666]">
                    or
                  </span>
                  <div className="flex-grow border-t border-[#E5E5E5]" />
                </div>

                <button
                  type="button"
                  onClick={() => handleGoogleSignIn(portalMeta[view].role)}
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-black bg-white border border-[#E5E5E5] rounded-md hover:border-black disabled:opacity-60 transition-colors"
                >
                  <GoogleLogo />
                  Continue with Google
                </button>
              </>
            )}

            {view === 'login_student' && (
              <div className="pt-3 border-t border-[#E5E5E5] flex items-center justify-between text-xs">
                <span className="text-[#666666]">New student resident?</span>
                <button
                  type="button"
                  onClick={() => navigateView('register')}
                  className="font-semibold text-black hover:underline"
                >
                  Create Student Account
                </button>
              </div>
            )}

            {view === 'login_admin' && adminSetupAvailable && (
              <div className="pt-3 border-t border-[#E5E5E5] flex items-center justify-between text-xs">
                <span className="text-[#666666]">First-time deployment?</span>
                <button
                  type="button"
                  onClick={() => navigateView('admin_setup')}
                  className="font-semibold text-black hover:underline"
                >
                  Initial Admin Setup
                </button>
              </div>
            )}

            <div className="pt-2 border-t border-[#E5E5E5] text-[11px] text-[#666666] flex items-start gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-black" />
              <span>
                Your verified Firestore account role determines dashboard access regardless of the login screen used.
              </span>
            </div>
          </div>
        )}

        {view === 'register' && (
          <div className="max-w-lg w-full bg-white border border-[#E5E5E5] rounded-lg p-7 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => navigateView('login_student')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#666666] hover:text-black"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Student Login
              </button>
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#666666]">
                Student Registration
              </span>
            </div>

            <div>
              <h1 className="text-xl font-bold text-black">Student Account Registration</h1>
              <p className="text-xs text-[#666666] mt-1">
                Register as a hostel resident. Maintenance staff and administrator accounts cannot be registered publicly.
              </p>
            </div>

            {visibleError && (
              <div className="bg-[#F5F5F5] border border-black text-black text-xs sm:text-sm rounded-md px-4 py-3">
                {visibleError}
              </div>
            )}

            <form onSubmit={handleStudentEmailRegister} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                    placeholder="Aarav Patel"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Student ID
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    value={rollNumber}
                    onChange={(e) => setRollNumber(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                    placeholder="STU2026-104"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  maxLength={200}
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder="student@institution.edu"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Hostel Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={hostelName}
                    onChange={(e) => setHostelName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                    placeholder="Enter your hostel name"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Floor
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={30}
                    value={floor}
                    onChange={(e) => setFloor(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                    placeholder="2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Room Number
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={30}
                    value={roomNumber}
                    onChange={(e) => setRoomNumber(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                    placeholder="204"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Contact Number (Optional)
                </label>
                <input
                  type="tel"
                  maxLength={32}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder="+1 555 0140"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                    placeholder="Min 6 characters"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Confirm Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                    placeholder="Repeat password"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60 transition-colors"
              >
                {submitting ? 'Creating Student Account...' : 'Create Student Account'}
              </button>
            </form>
          </div>
        )}

        {view === 'admin_setup' && adminSetupAvailable && (
          <div className="max-w-md w-full bg-white border border-[#E5E5E5] rounded-lg p-7 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => navigateView('login_admin')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#666666] hover:text-black"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Admin Login
              </button>
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#666666]">
                One-Time Setup
              </span>
            </div>

            <div>
              <h1 className="text-xl font-bold text-black">Initial Administrator Setup</h1>
              <p className="text-xs text-[#666666] mt-1 leading-relaxed">
                Once the initial administrator account is created, this setup option permanently locks and public administrator registration is blocked by Firestore security rules.
              </p>
            </div>

            {visibleError && (
              <div className="bg-[#F5F5F5] border border-black text-black text-xs sm:text-sm rounded-md px-4 py-3">
                {visibleError}
              </div>
            )}

            <form onSubmit={handleInitialAdminSetup} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Administrator Full Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder="Chief Hostel Warden"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Administrator Email
                </label>
                <input
                  type="email"
                  required
                  maxLength={200}
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder="warden@institution.edu"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                    placeholder="Min 6 characters"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Confirm Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={adminConfirmPassword}
                    onChange={(e) => setAdminConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                    placeholder="Repeat password"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60 transition-colors"
              >
                {submitting
                  ? 'Provisioning Administrator...'
                  : 'Initialize Administrator Account'}
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
