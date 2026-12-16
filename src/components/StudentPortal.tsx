import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Clock,
  FilePlus2,
  History,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Search,
  ShieldAlert,
  Sparkles,
  Upload,
  User,
  X,
} from 'lucide-react';
import {
  ComplaintCategory,
  ComplaintRecord,
  EMERGENCY_CATEGORIES,
  EmergencyReport,
  NotificationRecord,
  PriorityLevel,
  StudentProfile,
  UserProfile,
} from '../domain/types';
import { computeRuleBasedPriority, isComplaintOverdue } from '../domain/workflow';
import {
  submitComplaint,
  submitEmergencyReport,
  updateStudentProfile,
  uploadEvidenceImage,
} from '../lib/hostelService';
import {
  ComplaintTimelineModal,
  EmptyState,
  formatDateTime,
  PriorityLabel,
  StatusLabel,
} from './StatusUi';
import { NotificationsView } from './NotificationsView';

type StudentTab =
  | 'dashboard'
  | 'raise'
  | 'complaints'
  | 'history'
  | 'emergency'
  | 'notifications'
  | 'profile';

export function StudentPortal({
  user,
  studentProfile,
  userEmail,
  categories,
  complaints,
  emergencies,
  notifications,
  onProfileUpdated,
  onSignOut,
}: {
  user: UserProfile;
  studentProfile: StudentProfile | null;
  userEmail: string;
  categories: ComplaintCategory[];
  complaints: ComplaintRecord[];
  emergencies: EmergencyReport[];
  notifications: NotificationRecord[];
  onProfileUpdated: (profile: StudentProfile) => void;
  onSignOut: () => void;
}) {
  const [activeTab, setActiveTab] = useState<StudentTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedComplaint, setSelectedComplaint] = useState<ComplaintRecord | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Complaint Form State
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const initialHostel = studentProfile?.hostelName || studentProfile?.hostelBlock || '';
  const [complaintHostel, setComplaintHostel] = useState(initialHostel);
  const [floor, setFloor] = useState(studentProfile?.floor || '');
  const [roomOrArea, setRoomOrArea] = useState(studentProfile?.roomNumber || '');
  const [complaintFile, setComplaintFile] = useState<File | null>(null);
  const [submittingComplaint, setSubmittingComplaint] = useState(false);
  const submitLockRef = useRef(false);
  const [aiSuggesting, setAiSuggesting] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);

  // Search/Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Emergency Form State
  const [emgCategory, setEmgCategory] = useState<string>(EMERGENCY_CATEGORIES[0]);
  const [emgTitle, setEmgTitle] = useState('');
  const [emgDescription, setEmgDescription] = useState('');
  const [emgLocation, setEmgLocation] = useState(
    studentProfile ? `${initialHostel}, Room ${studentProfile.roomNumber}` : ''
  );
  const [emgPriority, setEmgPriority] = useState<PriorityLevel>('CRITICAL');
  const [emgConfidential, setEmgConfidential] = useState(false);
  const [emgFile, setEmgFile] = useState<File | null>(null);
  const [submittingEmergency, setSubmittingEmergency] = useState(false);

  // Profile Edit State
  const [profName, setProfName] = useState(studentProfile?.fullName || user.displayName);
  const [profHostel, setProfHostel] = useState(initialHostel);
  const [profFloor, setProfFloor] = useState(studentProfile?.floor || '');
  const [profRoom, setProfRoom] = useState(studentProfile?.roomNumber || '');
  const [profPhone, setProfPhone] = useState(studentProfile?.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (!studentProfile) return;
    const hName = studentProfile.hostelName || studentProfile.hostelBlock || '';
    setComplaintHostel((prev) => prev || hName);
    setFloor((prev) => prev || studentProfile.floor);
    setRoomOrArea((prev) => prev || studentProfile.roomNumber);
    setEmgLocation((prev) => prev || `${hName}, Room ${studentProfile.roomNumber}`);

    setProfName(studentProfile.fullName);
    setProfHostel(hName);
    setProfFloor(studentProfile.floor);
    setProfRoom(studentProfile.roomNumber);
    setProfPhone(studentProfile.phone || '');
  }, [studentProfile]);

  const resolvedComplaintHostel = complaintHostel.trim();
  const resolvedProfileHostel = profHostel.trim();

  const activeCategories = useMemo(
    () => categories.filter((c) => c.isActive),
    [categories]
  );

  const effectiveCategoryId =
    categoryId && activeCategories.some((c) => c.id === categoryId)
      ? categoryId
      : activeCategories[0]?.id || '';

  const selectedCategory = activeCategories.find((c) => c.id === effectiveCategoryId);
  const rulePriority = useMemo(
    () => computeRuleBasedPriority(selectedCategory),
    [selectedCategory]
  );

  const stats = useMemo(() => {
    const total = complaints.length;
    const pending = complaints.filter((c) =>
      ['Submitted', 'Acknowledged', 'Assigned', 'Reopened'].includes(c.status)
    ).length;
    const inProgress = complaints.filter((c) => c.status === 'In Progress').length;
    const resolved = complaints.filter(
      (c) => c.status === 'Resolved' || c.status === 'Closed'
    ).length;
    const activeEmergencies = emergencies.filter(
      (e) => e.status !== 'Resolved' && e.status !== 'Closed'
    ).length;
    return { total, pending, inProgress, resolved, activeEmergencies };
  }, [complaints, emergencies]);

  const unreadNotifications = notifications.filter((n) => !n.isRead).length;

  const activeComplaints = useMemo(
    () => complaints.filter((c) => c.status !== 'Resolved' && c.status !== 'Closed'),
    [complaints]
  );

  const historyComplaints = useMemo(
    () => complaints.filter((c) => c.status === 'Resolved' || c.status === 'Closed'),
    [complaints]
  );

  const filteredMyComplaints = useMemo(() => {
    return complaints.filter((c) => {
      const matchesStatus = statusFilter === 'ALL' || c.status === statusFilter;
      const q = searchTerm.trim().toLowerCase();
      const hostelStr = (c.hostelName || c.hostelBlock || '').toLowerCase();
      const matchesQuery =
        !q ||
        c.complaintCode.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.categoryName.toLowerCase().includes(q) ||
        hostelStr.includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [complaints, statusFilter, searchTerm]);

  async function handleAiSuggestion() {
    if (!title.trim() && !description.trim()) return;
    setAiSuggesting(true);
    setAiNote(null);
    try {
      const resp = await fetch('/api/ai/analyze-complaint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          description,
          availableCategories: activeCategories.map((c) => c.name),
        }),
      });
      const data = await resp.json();
      if (!data.available) {
        setAiNote(data.message || 'Optional AI assistant is currently disabled.');
        return;
      }
      const matched = activeCategories.find(
        (c) => c.name.toLowerCase() === String(data.suggestedCategory).toLowerCase()
      );
      if (matched) setCategoryId(matched.id);
      setAiNote(`Suggested Category: ${data.suggestedCategory} — ${data.summary}`);
    } catch {
      setAiNote('AI category suggestion unavailable right now; please select category manually.');
    } finally {
      setAiSuggesting(false);
    }
  }

  async function handleCreateComplaint(e: React.FormEvent) {
    e.preventDefault();
    if (submitLockRef.current || submittingComplaint) return;

    if (!selectedCategory) {
      setBannerMsg({
        type: 'error',
        text: 'No active complaint categories are configured yet. Please contact Hostel Administration.',
      });
      return;
    }
    if (
      title.trim().length < 3 ||
      description.trim().length < 5 ||
      !resolvedComplaintHostel ||
      !floor.trim() ||
      !roomOrArea.trim()
    ) {
      setBannerMsg({
        type: 'error',
        text: 'Please complete Title (min 3 chars), Description (min 5 chars), Hostel Name, Floor, and Room/Location.',
      });
      return;
    }

    submitLockRef.current = true;
    setBannerMsg(null);
    setSubmittingComplaint(true);
    try {
      let uploadedUrl: string | undefined;
      if (complaintFile) {
        try {
          uploadedUrl = await uploadEvidenceImage('complaints', user.uid, complaintFile);
        } catch (uploadErr) {
          throw new Error(
            uploadErr instanceof Error
              ? `Image upload failed (${uploadErr.message}). You may submit without an image or verify Firebase Storage rules.`
              : 'Image upload failed.'
          );
        }
      }

      const code = await submitComplaint({
        studentId: user.uid,
        studentName: studentProfile?.fullName || user.displayName,
        title: title.trim(),
        category: selectedCategory,
        description: description.trim(),
        hostelName: resolvedComplaintHostel,
        floor: floor.trim(),
        roomOrArea: roomOrArea.trim(),
        priority: rulePriority,
        imageUrl: uploadedUrl,
        existingCount: complaints.length,
      });

      setTitle('');
      setDescription('');
      setComplaintFile(null);
      setAiNote(null);
      setBannerMsg({
        type: 'success',
        text: `Complaint ${code} submitted with priority ${rulePriority}. Administration has been notified.`,
      });
      setActiveTab('complaints');
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit complaint.',
      });
    } finally {
      submitLockRef.current = false;
      setSubmittingComplaint(false);
    }
  }

  async function handleCreateEmergency(e: React.FormEvent) {
    e.preventDefault();
    setBannerMsg(null);
    setSubmittingEmergency(true);
    try {
      let uploadedUrl: string | undefined;
      if (emgFile) {
        uploadedUrl = await uploadEvidenceImage('emergencies', user.uid, emgFile);
      }

      const code = await submitEmergencyReport({
        studentId: user.uid,
        studentName: studentProfile?.fullName || user.displayName,
        isConfidential: emgConfidential,
        category: emgCategory,
        title: emgTitle.trim(),
        description: emgDescription.trim(),
        location: emgLocation.trim(),
        priority: emgPriority,
        imageUrl: uploadedUrl,
        existingCount: emergencies.length,
      });

      setEmgTitle('');
      setEmgDescription('');
      setEmgFile(null);
      setBannerMsg({
        type: 'success',
        text: `Emergency report ${code} transmitted directly to authorized Hostel Administration.`,
      });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit emergency report.',
      });
    } finally {
      setSubmittingEmergency(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!resolvedProfileHostel) {
      setBannerMsg({ type: 'error', text: 'Please enter your Hostel Name.' });
      return;
    }
    setSavingProfile(true);
    setBannerMsg(null);
    try {
      const rollToKeep = studentProfile?.rollNumber || 'N/A';
      await updateStudentProfile({
        uid: user.uid,
        fullName: profName.trim(),
        rollNumber: rollToKeep,
        hostelName: resolvedProfileHostel,
        floor: profFloor.trim(),
        roomNumber: profRoom.trim(),
        phone: profPhone.trim() || undefined,
        email: userEmail,
      });
      onProfileUpdated({
        uid: user.uid,
        fullName: profName.trim(),
        rollNumber: rollToKeep,
        hostelName: resolvedProfileHostel,
        floor: profFloor.trim(),
        roomNumber: profRoom.trim(),
        phone: profPhone.trim() || undefined,
        email: userEmail,
        createdAtMs: studentProfile?.createdAtMs ?? Date.now(),
        updatedAtMs: Date.now(),
      });
      setBannerMsg({ type: 'success', text: 'Student residency profile updated.' });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update profile.',
      });
    } finally {
      setSavingProfile(false);
    }
  }

  const navItems: Array<{ id: StudentTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'raise', label: 'Raise a Complaint', icon: <FilePlus2 className="w-4 h-4" /> },
    { id: 'complaints', label: 'My Complaints', icon: <ListChecks className="w-4 h-4" /> },
    { id: 'history', label: 'Complaint History', icon: <History className="w-4 h-4" /> },
    {
      id: 'emergency',
      label: 'Emergency Reporting',
      icon: <ShieldAlert className="w-4 h-4" />,
      badge: stats.activeEmergencies || undefined,
    },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: <Bell className="w-4 h-4" />,
      badge: unreadNotifications || undefined,
    },
    { id: 'profile', label: 'My Profile', icon: <User className="w-4 h-4" /> },
  ];

  const displayHostel = studentProfile?.hostelName || studentProfile?.hostelBlock || '—';

  return (
    <div className="min-h-screen bg-[#F5F5F5] text-black flex">
      {/* Black Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-black text-white flex flex-col transition-transform lg:translate-x-0 lg:static border-r border-[#222222] ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-4 border-b border-[#222222] flex items-center justify-between">
          <div>
            <div className="text-base font-bold tracking-tight text-white">HostelCare</div>
            <div className="text-xs text-[#A3A3A3]">Student Portal</div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-[#A3A3A3] hover:text-white"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-black'
                    : 'text-[#D4D4D4] hover:bg-[#222222] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`text-xs font-mono tabular-nums px-1.5 py-0.5 rounded ${
                      active ? 'bg-black text-white' : 'bg-[#222222] text-white'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#222222] space-y-3">
          <div className="text-xs">
            <div className="font-medium text-white truncate">
              {studentProfile?.fullName || user.displayName}
            </div>
            <div className="text-[#A3A3A3] truncate mt-0.5">
              {studentProfile
                ? `${displayHostel} · Room ${studentProfile.roomNumber}`
                : userEmail}
            </div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-white bg-[#222222] rounded-md hover:bg-[#333333] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-[#E5E5E5] px-6 py-3.5 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-[#222222] hover:bg-[#F5F5F5] rounded-md"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-[#666666] truncate">
              Student Portal <span aria-hidden="true">/</span>{' '}
              <span className="font-semibold text-black">
                {navItems.find((n) => n.id === activeTab)?.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('emergency')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-black bg-white border border-black rounded-md hover:bg-[#F5F5F5] transition-colors whitespace-nowrap shrink-0"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Report an Emergency
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('raise')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222] transition-colors whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              Raise a Complaint
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full mx-auto space-y-6">
          {bannerMsg && (
            <div
              className={`rounded-md px-4 py-3 text-sm border flex items-center justify-between gap-4 ${
                bannerMsg.type === 'success'
                  ? 'bg-white border-black text-black'
                  : 'bg-[#222222] border-black text-white'
              }`}
            >
              <span>{bannerMsg.text}</span>
              <button
                type="button"
                onClick={() => setBannerMsg(null)}
                className="text-xs underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              {/* Student Identification & Quick Actions */}
              <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 flex flex-wrap items-center justify-between gap-6">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 flex-1 min-w-[260px]">
                  <div>
                    <div className="text-xs text-[#666666]">Student Name</div>
                    <div className="text-sm font-semibold text-black mt-0.5">
                      {studentProfile?.fullName || user.displayName}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#666666]">Student ID</div>
                    <div className="text-sm font-mono font-semibold text-black mt-0.5 tabular-nums">
                      {studentProfile?.rollNumber || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#666666]">Hostel Name</div>
                    <div className="text-sm font-semibold text-black mt-0.5">
                      {displayHostel}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#666666]">Room Number</div>
                    <div className="text-sm font-mono font-semibold text-black mt-0.5 tabular-nums">
                      {studentProfile?.roomNumber || '—'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('raise')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222] transition-colors"
                  >
                    <FilePlus2 className="w-4 h-4" />
                    Raise a Complaint
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('emergency')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-black bg-white border border-black rounded-md hover:bg-[#F5F5F5] transition-colors"
                  >
                    <ShieldAlert className="w-4 h-4" />
                    Report an Emergency
                  </button>
                </div>
              </div>

              {/* 4 Key Stats */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                  <div className="text-xs text-[#666666]">Total Complaints</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.total}
                  </div>
                </div>
                <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                  <div className="text-xs text-[#666666]">Pending Complaints</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.pending}
                  </div>
                </div>
                <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                  <div className="text-xs text-[#666666]">In-Progress Complaints</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.inProgress}
                  </div>
                </div>
                <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                  <div className="text-xs text-[#666666]">Resolved Complaints</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.resolved}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-black">Recent Complaints</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('complaints')}
                      className="text-xs font-medium text-black hover:underline"
                    >
                      View all
                    </button>
                  </div>

                  {complaints.length === 0 ? (
                    <EmptyState
                      title="No complaints submitted yet"
                      description="Your submitted maintenance complaints will appear here with real-time technician assignment and expected resolution timestamps."
                      actionLabel="Raise a Complaint"
                      onAction={() => setActiveTab('raise')}
                    />
                  ) : (
                    <div className="bg-white border border-[#E5E5E5] rounded-lg divide-y divide-[#E5E5E5]">
                      {(activeComplaints.length > 0 ? activeComplaints : complaints)
                        .slice(0, 6)
                        .map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setSelectedComplaint(c)}
                            className="w-full text-left p-4 hover:bg-[#F5F5F5] transition-colors flex items-start justify-between gap-4"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-xs text-[#666666]">
                                <span className="font-mono tabular-nums">{c.complaintCode}</span>
                                <span aria-hidden="true">·</span>
                                <span>{c.categoryName}</span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">
                                  Target {formatDateTime(c.expectedResolutionAtMs)}
                                </span>
                              </div>
                              <div className="text-sm font-semibold text-black truncate mt-1">
                                {c.title}
                              </div>
                              <div className="text-xs text-[#666666] mt-0.5">
                                {c.hostelName || c.hostelBlock} · {c.roomOrArea}
                                {c.assignedEmployeeName ? ` · Assigned to ${c.assignedEmployeeName}` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {isComplaintOverdue(c) && (
                                <span className="text-xs font-semibold text-black underline">
                                  Overdue
                                </span>
                              )}
                              <StatusLabel status={c.status} />
                            </div>
                          </button>
                        ))}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-black">Recent Notifications</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('notifications')}
                      className="text-xs font-medium text-black hover:underline"
                    >
                      Open inbox
                    </button>
                  </div>

                  {notifications.length === 0 ? (
                    <div className="bg-white border border-[#E5E5E5] rounded-lg p-6 text-center text-sm text-[#666666]">
                      No notifications yet.
                    </div>
                  ) : (
                    <div className="bg-white border border-[#E5E5E5] rounded-lg divide-y divide-[#E5E5E5]">
                      {notifications.slice(0, 5).map((n) => (
                        <div key={n.id} className="p-3.5">
                          <div className="text-xs font-semibold text-black">{n.title}</div>
                          <p className="text-xs text-[#666666] mt-0.5 line-clamp-2">{n.message}</p>
                          <div className="text-[11px] text-[#888888] mt-1 tabular-nums">
                            {formatDateTime(n.createdAtMs)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'raise' && (
            <div className="max-w-2xl bg-white border border-[#E5E5E5] rounded-lg p-6 space-y-6">
              <div>
                <h2 className="text-xl font-bold text-black">Raise a Maintenance Complaint</h2>
                <p className="text-sm text-[#666666] mt-1">
                  Submit a hostel maintenance request directly to administration. Priority and expected resolution times are assigned automatically by category rules.
                </p>
              </div>

              {activeCategories.length === 0 ? (
                <div className="bg-[#F5F5F5] border border-[#E5E5E5] rounded-md p-4 text-sm text-[#222222]">
                  Complaint categories have not been initialized by Hostel Administration yet. Please notify an administrator to activate categories in Settings.
                </div>
              ) : (
                <form onSubmit={handleCreateComplaint} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#222222] mb-1">
                      Complaint Title
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={160}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                      placeholder="e.g. Ceiling fan regulator sparking in Room 204"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Category
                      </label>
                      <select
                        value={effectiveCategoryId}
                        onChange={(e) => setCategoryId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-white focus:outline-none focus:border-black"
                      >
                        {activeCategories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name} (Target: {cat.targetResolutionHours}h)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Assigned Priority (Rule-Based)
                      </label>
                      <div className="px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-[#F5F5F5] flex items-center justify-between gap-2">
                        <PriorityLabel priority={rulePriority} />
                        <span className="text-xs text-[#666666]">Auto-assigned by SLA</span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-medium text-[#222222]">
                        Detailed Description
                      </label>
                      <button
                        type="button"
                        onClick={handleAiSuggestion}
                        disabled={aiSuggesting || (!title.trim() && !description.trim())}
                        className="inline-flex items-center gap-1 text-xs font-medium text-black hover:underline disabled:opacity-40"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {aiSuggesting ? 'Analyzing...' : 'Suggest Category'}
                      </button>
                    </div>
                    <textarea
                      required
                      minLength={5}
                      maxLength={3000}
                      rows={4}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                      placeholder="Describe the exact issue, severity, and best time for technician access..."
                    />
                    {aiNote && (
                      <div className="mt-2 text-xs bg-[#F5F5F5] border border-[#E5E5E5] rounded-md px-3 py-2 text-[#222222]">
                        {aiNote}
                      </div>
                    )}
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
                        value={complaintHostel}
                        onChange={(e) => setComplaintHostel(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                        placeholder="Enter your hostel name"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Floor Number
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
                        Room Number / Common Area
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={roomOrArea}
                        onChange={(e) => setRoomOrArea(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                        placeholder="Room 204"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#222222] mb-1">
                      Optional Photo Evidence (Max 5 MB)
                    </label>
                    <label className="flex items-center gap-2 px-3 py-2 text-sm border border-dashed border-[#CCCCCC] rounded-md cursor-pointer hover:bg-[#F5F5F5]">
                      <Upload className="w-4 h-4 text-[#666666]" />
                      <span className="text-[#666666] truncate">
                        {complaintFile ? complaintFile.name : 'Choose an image file (optional)'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => setComplaintFile(e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>

                  {selectedCategory && (
                    <div className="bg-[#F5F5F5] border border-[#E5E5E5] rounded-md p-3.5 text-xs text-[#222222] flex items-center justify-between gap-4">
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-black" />
                        Expected SLA Resolution: {selectedCategory.targetResolutionHours} hours from submission
                      </span>
                      <span className="font-mono tabular-nums text-[#666666]">
                        Auto-timestamped on submit
                      </span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submittingComplaint}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60 transition-colors"
                  >
                    {submittingComplaint ? 'Submitting Complaint...' : 'Submit Complaint'}
                  </button>
                </form>
              )}
            </div>
          )}

          {activeTab === 'complaints' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-black">My Complaints</h2>
                  <p className="text-sm text-[#666666]">
                    Track live progress, expected resolution times, and administrator updates.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#666666] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search ID, title, hostel..."
                      className="pl-9 pr-3 py-2 text-sm bg-white border border-[#E5E5E5] rounded-md w-56 focus:outline-none focus:border-black"
                    />
                  </div>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-3 py-2 text-sm bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="Submitted">Submitted</option>
                    <option value="Acknowledged">Acknowledged</option>
                    <option value="Assigned">Assigned</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Resolved">Resolved</option>
                    <option value="Closed">Closed</option>
                    <option value="Reopened">Reopened</option>
                  </select>
                </div>
              </div>

              {filteredMyComplaints.length === 0 ? (
                <EmptyState
                  title="No matching complaints"
                  description="Complaints you submit through HostelCare will appear here."
                  actionLabel="Raise a Complaint"
                  onAction={() => setActiveTab('raise')}
                />
              ) : (
                <div className="bg-white border border-[#E5E5E5] rounded-lg overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E5E5E5] text-xs font-semibold text-[#666666] bg-[#F5F5F5]">
                        <th className="py-3 px-4">Complaint ID</th>
                        <th className="py-3 px-4">Title &amp; Hostel Location</th>
                        <th className="py-3 px-4">Category</th>
                        <th className="py-3 px-4">Submitted</th>
                        <th className="py-3 px-4">Priority</th>
                        <th className="py-3 px-4">Expected Resolution</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E5E5] text-sm">
                      {filteredMyComplaints.map((c) => (
                        <tr
                          key={c.id}
                          onClick={() => setSelectedComplaint(c)}
                          className="hover:bg-[#F5F5F5] cursor-pointer transition-colors"
                        >
                          <td className="py-3 px-4 font-mono text-xs text-[#222222] tabular-nums whitespace-nowrap">
                            {c.complaintCode}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-black">{c.title}</div>
                            <div className="text-xs text-[#666666]">
                              {c.hostelName || c.hostelBlock} · Floor {c.floor} · {c.roomOrArea}
                              {c.assignedEmployeeName ? ` · Staff: ${c.assignedEmployeeName}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-[#222222] whitespace-nowrap">
                            {c.categoryName}
                          </td>
                          <td className="py-3 px-4 text-xs text-[#666666] tabular-nums whitespace-nowrap">
                            {formatDateTime(c.createdAtMs)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <PriorityLabel priority={c.priority} />
                          </td>
                          <td className="py-3 px-4 text-xs text-[#666666] tabular-nums whitespace-nowrap">
                            {formatDateTime(c.expectedResolutionAtMs)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <StatusLabel status={c.status} />
                              {isComplaintOverdue(c) && (
                                <AlertTriangle className="w-3.5 h-3.5 text-black" />
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedComplaint(c);
                              }}
                              className="px-2.5 py-1 text-xs font-semibold text-black bg-white border border-[#E5E5E5] rounded hover:border-black"
                            >
                              View Details
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-black">Complaint History</h2>
                <p className="text-sm text-[#666666]">
                  Resolved and closed maintenance complaints submitted from your account.
                </p>
              </div>

              {historyComplaints.length === 0 ? (
                <EmptyState
                  title="No resolved complaints yet"
                  description="Completed and verified complaints from your room or hostel will be archived here."
                />
              ) : (
                <div className="bg-white border border-[#E5E5E5] rounded-lg divide-y divide-[#E5E5E5]">
                  {historyComplaints.map((c) => (
                    <div
                      key={c.id}
                      className="p-4 hover:bg-[#F5F5F5] flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-[#666666]">
                          <span className="font-mono tabular-nums">{c.complaintCode}</span>
                          <span aria-hidden="true">·</span>
                          <span>{c.categoryName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{c.hostelName || c.hostelBlock}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            Submitted {formatDateTime(c.createdAtMs)}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-black mt-1">{c.title}</div>
                        <div className="text-xs text-[#666666] mt-0.5">
                          Resolved by {c.assignedEmployeeName || 'Maintenance Team'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <PriorityLabel priority={c.priority} />
                        <StatusLabel status={c.status} />
                        <button
                          type="button"
                          onClick={() => setSelectedComplaint(c)}
                          className="px-2.5 py-1 text-xs font-semibold text-black bg-white border border-[#E5E5E5] rounded hover:border-black"
                        >
                          View Details
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'emergency' && (
            <div className="space-y-6">
              <div className="bg-black text-white rounded-lg p-4 flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-white shrink-0 mt-0.5" />
                <div className="text-sm">
                  <div className="font-semibold">Emergency &amp; Sensitive Issue Reporting</div>
                  <p className="mt-1 text-[#D4D4D4]">
                    HostelCare is not a substitute for immediate emergency services (fire, medical, police) or direct assistance from on-duty hostel authorities. In life-threatening situations, contact emergency responders immediately.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-6 bg-white border border-[#E5E5E5] rounded-lg p-6 space-y-4">
                  <h3 className="text-lg font-semibold text-black">
                    Submit Emergency or Sensitive Issue
                  </h3>
                  <form onSubmit={handleCreateEmergency} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-[#222222] mb-1">
                          Emergency Category
                        </label>
                        <select
                          value={emgCategory}
                          onChange={(e) => setEmgCategory(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-white focus:outline-none focus:border-black"
                        >
                          {EMERGENCY_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#222222] mb-1">
                          Priority Level
                        </label>
                        <select
                          value={emgPriority}
                          onChange={(e) => setEmgPriority(e.target.value as PriorityLevel)}
                          className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-white focus:outline-none focus:border-black"
                        >
                          <option value="CRITICAL">CRITICAL — Immediate</option>
                          <option value="HIGH">HIGH — Urgent</option>
                          <option value="MEDIUM">MEDIUM — Soon</option>
                          <option value="LOW">LOW — Normal</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Brief Title
                      </label>
                      <input
                        type="text"
                        required
                        minLength={3}
                        maxLength={160}
                        value={emgTitle}
                        onChange={(e) => setEmgTitle(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                        placeholder="Short urgent summary"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Hostel &amp; Location
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={140}
                        value={emgLocation}
                        onChange={(e) => setEmgLocation(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                        placeholder="Hostel Name / Floor / Exact area"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Detailed Description
                      </label>
                      <textarea
                        required
                        minLength={5}
                        maxLength={3000}
                        rows={4}
                        value={emgDescription}
                        onChange={(e) => setEmgDescription(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                        placeholder="Provide clear details for authorized administration..."
                      />
                    </div>

                    <label className="flex items-start gap-2.5 p-3 bg-[#F5F5F5] border border-[#E5E5E5] rounded-md cursor-pointer">
                      <input
                        type="checkbox"
                        checked={emgConfidential}
                        onChange={(e) => setEmgConfidential(e.target.checked)}
                        className="mt-0.5 rounded border-[#CCCCCC] text-black focus:ring-black"
                      />
                      <div className="text-xs">
                        <div className="font-semibold text-black">Submit Confidentially</div>
                        <div className="text-[#666666] mt-0.5">
                          Hides your identity label on administrative dashboards. Restricted strictly to authorized Hostel Administration; maintenance staff never receive access.
                        </div>
                      </div>
                    </label>

                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Optional Attachment (Max 5 MB)
                      </label>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => setEmgFile(e.target.files?.[0] || null)}
                        className="text-xs text-[#666666]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submittingEmergency}
                      className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60 transition-colors"
                    >
                      {submittingEmergency ? 'Transmitting Alert...' : 'Send Emergency Alert'}
                    </button>
                  </form>
                </div>

                <div className="lg:col-span-6 space-y-3">
                  <h3 className="text-base font-semibold text-black">
                    My Emergency &amp; Sensitive Reports
                  </h3>
                  {emergencies.length === 0 ? (
                    <EmptyState
                      title="No emergency reports submitted"
                      description="Your submitted emergency or confidential reports and their administrative resolution status will appear here."
                    />
                  ) : (
                    <div className="bg-white border border-[#E5E5E5] rounded-lg divide-y divide-[#E5E5E5]">
                      {emergencies.map((emg) => (
                        <div key={emg.id} className="p-4 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs text-[#666666]">
                              <span className="font-mono tabular-nums">{emg.emergencyCode}</span>
                              <span aria-hidden="true">·</span>
                              <span>{emg.category}</span>
                              {emg.isConfidential && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-black">Confidential</span>
                                </>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <PriorityLabel priority={emg.priority} />
                              <StatusLabel status={emg.status} />
                            </div>
                          </div>
                          <div className="text-sm font-semibold text-black">{emg.title}</div>
                          <p className="text-xs text-[#666666]">{emg.description}</p>
                          <div className="text-xs text-[#666666] tabular-nums">
                            {emg.location} · Submitted {formatDateTime(emg.createdAtMs)}
                          </div>
                          {emg.resolutionNotes && (
                            <div className="bg-[#F5F5F5] border border-[#E5E5E5] rounded-md p-2.5 text-xs text-[#222222]">
                              Admin Update: {emg.resolutionNotes}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'notifications' && <NotificationsView notifications={notifications} />}

          {activeTab === 'profile' && (
            <div className="max-w-xl bg-white border border-[#E5E5E5] rounded-lg p-6 space-y-5">
              <div>
                <h2 className="text-xl font-bold text-black">My Residency Profile</h2>
                <p className="text-sm text-[#666666] mt-0.5">
                  Review your verified student identification and update your hostel room or contact details.
                </p>
              </div>
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#222222] mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={profName}
                      onChange={(e) => setProfName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#222222] mb-1">
                      Student ID (Read-Only)
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={studentProfile?.rollNumber || '—'}
                      className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-[#F5F5F5] text-[#666666] font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Email Address (Read-Only)
                  </label>
                  <input
                    type="email"
                    readOnly
                    value={userEmail}
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-[#F5F5F5] text-[#666666]"
                  />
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
                      value={profHostel}
                      onChange={(e) => setProfHostel(e.target.value)}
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
                      value={profFloor}
                      onChange={(e) => setProfFloor(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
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
                      value={profRoom}
                      onChange={(e) => setProfRoom(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Contact Number
                  </label>
                  <input
                    type="tel"
                    maxLength={32}
                    value={profPhone}
                    onChange={(e) => setProfPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-4 py-2 text-sm font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60"
                >
                  {savingProfile ? 'Saving...' : 'Save Changes'}
                </button>
              </form>
            </div>
          )}
        </main>
      </div>

      <ComplaintTimelineModal
        complaint={selectedComplaint}
        onClose={() => setSelectedComplaint(null)}
      />
    </div>
  );
}
