import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bell,
  ClipboardCheck,
  Clock,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AuditLogRecord,
  ComplaintCategory,
  ComplaintRecord,
  ComplaintStatus,
  EmergencyReport,
  EmployeeAvailability,
  EmployeeProfile,
  EscalationHistoryEntry,
  EscalationRule,
  ExternalStaffRecord,
  ExternalStaffVisit,
  NotificationRecord,
  PriorityLevel,
  StudentProfile,
  UserProfile,
} from '../domain/types';
import { calculateAnalytics, isComplaintOverdue } from '../domain/workflow';
import {
  adminCreateStudentAccount,
  adminUpdateComplaintLifecycle,
  commitEscalationActions,
  createOrUpdateEmployee,
  initializeDefaultCategoriesAndRules,
  saveComplaintCategory,
  updateEscalationRule,
} from '../lib/hostelService';
import {
  ComplaintTimelineModal,
  EmptyState,
  formatDateTime,
  PriorityLabel,
  StatusLabel,
} from './StatusUi';
import { NotificationsView } from './NotificationsView';
import { AdminAnalytics } from './AdminAnalytics';
import { AdminExternalStaff } from './AdminExternalStaff';
import { AdminEmergencies } from './AdminEmergencies';

type AdminTab =
  | 'dashboard'
  | 'complaints'
  | 'emergencies'
  | 'employees'
  | 'external_staff'
  | 'escalations'
  | 'analytics'
  | 'notifications'
  | 'settings';

type SettingsSubTab = 'categories' | 'students' | 'audit';

export function AdminPortal({
  user,
  userEmail,
  categories,
  complaints,
  employees,
  students,
  emergencies,
  escalationRules,
  escalationHistory,
  externalStaff,
  externalVisits,
  notifications,
  auditLogs,
  onSignOut,
}: {
  user: UserProfile;
  userEmail: string;
  categories: ComplaintCategory[];
  complaints: ComplaintRecord[];
  employees: EmployeeProfile[];
  students: StudentProfile[];
  emergencies: EmergencyReport[];
  escalationRules: EscalationRule[];
  escalationHistory: EscalationHistoryEntry[];
  externalStaff: ExternalStaffRecord[];
  externalVisits: ExternalStaffVisit[];
  notifications: NotificationRecord[];
  auditLogs: AuditLogRecord[];
  onSignOut: () => void;
}) {
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('categories');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Complaint Management State
  const [searchTerm, setSearchTerm] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');
  const [hostelFilter, setHostelFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('');
  const [overdueOnlyFilter, setOverdueOnlyFilter] = useState(false);
  const [timelineComplaint, setTimelineComplaint] = useState<ComplaintRecord | null>(null);
  const [manageComplaint, setManageComplaint] = useState<ComplaintRecord | null>(null);
  const [assignEmpId, setAssignEmpId] = useState('');
  const [adminRemarks, setAdminRemarks] = useState('');
  const [editPriority, setEditPriority] = useState<PriorityLevel>('MEDIUM');
  const [actionBusy, setActionBusy] = useState(false);

  // Quick Task Assignment from Employee Management
  const [assignModalEmployee, setAssignModalEmployee] = useState<EmployeeProfile | null>(null);
  const [assignTaskComplaintId, setAssignTaskComplaintId] = useState('');
  const [assignTaskRemarks, setAssignTaskRemarks] = useState('');

  // Employee Management Form State
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [editingEmpUid, setEditingEmpUid] = useState<string | undefined>(undefined);
  const [empName, setEmpName] = useState('');
  const [empSpecialty, setEmpSpecialty] = useState('');
  const [empCategories, setEmpCategories] = useState<string[]>([]);
  const [empEmail, setEmpEmail] = useState('');
  const [empPassword, setEmpPassword] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empAvailability, setEmpAvailability] = useState<EmployeeAvailability>('Available');
  const [empActive, setEmpActive] = useState(true);
  const [savingEmp, setSavingEmp] = useState(false);

  // Admin Create Student Form State (inside Settings -> Student Directory)
  const [stuName, setStuName] = useState('');
  const [stuRoll, setStuRoll] = useState('');
  const [stuEmail, setStuEmail] = useState('');
  const [stuHostelName, setStuHostelName] = useState('');
  const [stuFloor, setStuFloor] = useState('1');
  const [stuRoom, setStuRoom] = useState('');
  const [stuPassword, setStuPassword] = useState('');
  const [savingStu, setSavingStu] = useState(false);

  // Category Form State
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catTargetHours, setCatTargetHours] = useState('24');
  const [catAckHours, setCatAckHours] = useState('4');
  const [catActive, setCatActive] = useState(true);
  const [savingCat, setSavingCat] = useState(false);

  const [runningEscalation, setRunningEscalation] = useState(false);
  const autoSweepRanRef = useRef(false);

  const analytics = useMemo(
    () => calculateAnalytics(complaints, emergencies, employees, externalVisits),
    [complaints, emergencies, employees, externalVisits]
  );

  // Dynamic KPIs calculated strictly from live database records
  const stats = useMemo(() => {
    const total = complaints.length;
    const pending = complaints.filter((c) =>
      ['Submitted', 'Acknowledged', 'Assigned', 'Reopened'].includes(c.status)
    ).length;
    const inProgress = complaints.filter((c) => c.status === 'In Progress').length;
    const resolved = complaints.filter(
      (c) => c.status === 'Resolved' || c.status === 'Closed'
    ).length;
    const overdue = complaints.filter((c) => isComplaintOverdue(c)).length;
    const activeEmergencies = emergencies.filter(
      (e) => e.status !== 'Resolved' && e.status !== 'Closed'
    ).length;
    const totalEmployees = employees.filter((e) => e.active).length;
    const externalInside = externalVisits.filter((v) => v.status === 'Active').length;

    return {
      totalStudents: students.length,
      totalEmployees,
      total,
      pending,
      inProgress,
      resolved,
      overdue,
      activeEmergencies,
      externalInside,
    };
  }, [students.length, complaints, emergencies, employees, externalVisits]);

  const unreadNotifications = notifications.filter((n) => !n.isRead).length;

  const filteredComplaints = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const hq = hostelFilter.trim().toLowerCase();
    return complaints.filter((c) => {
      const hostelStr = c.hostelName || c.hostelBlock || '';
      if (overdueOnlyFilter && !isComplaintOverdue(c)) return false;
      if (catFilter !== 'ALL' && c.categoryId !== catFilter) return false;
      if (hq && !hostelStr.toLowerCase().includes(hq)) return false;
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (priorityFilter !== 'ALL' && c.priority !== priorityFilter) return false;
      if (dateFilter) {
        const dStr = new Date(c.createdAtMs).toISOString().slice(0, 10);
        if (dStr !== dateFilter) return false;
      }
      if (
        q &&
        !c.complaintCode.toLowerCase().includes(q) &&
        !c.title.toLowerCase().includes(q) &&
        !c.studentName.toLowerCase().includes(q) &&
        !hostelStr.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    complaints,
    overdueOnlyFilter,
    catFilter,
    hostelFilter,
    statusFilter,
    priorityFilter,
    dateFilter,
    searchTerm,
  ]);

  const assignableComplaints = useMemo(
    () =>
      complaints.filter(
        (c) => c.status !== 'Resolved' && c.status !== 'Closed'
      ),
    [complaints]
  );

  // Run automated escalation evaluation on Admin load when open complaints exist
  useEffect(() => {
    if (autoSweepRanRef.current) return;
    if (complaints.length === 0) return;
    autoSweepRanRef.current = true;
    runEscalationEvaluation(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [complaints.length]);

  async function runEscalationEvaluation(silent = false) {
    setRunningEscalation(true);
    try {
      const resp = await fetch('/api/escalation/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          complaints,
          rules: escalationRules,
          existingHistory: escalationHistory,
          nowMs: Date.now(),
        }),
      });
      const data = await resp.json();
      const plans = Array.isArray(data.escalations) ? data.escalations : [];
      if (plans.length > 0) {
        const byId = new Map(complaints.map((c) => [c.id, c]));
        const committed = await commitEscalationActions({
          plans,
          complaintsById: byId,
          triggeredBy: 'auto',
          actorUid: user.uid,
        });
        if (committed > 0) {
          setBannerMsg({
            type: 'success',
            text: `Automated escalation sweep escalated ${committed} overdue or unacknowledged complaint(s).`,
          });
        }
      } else if (!silent) {
        setBannerMsg({
          type: 'success',
          text: 'Escalation check complete: no additional complaints require escalation right now.',
        });
      }
    } catch (err) {
      if (!silent) {
        setBannerMsg({
          type: 'error',
          text: err instanceof Error ? err.message : 'Escalation evaluation failed.',
        });
      }
    } finally {
      setRunningEscalation(false);
    }
  }

  function openManageModal(c: ComplaintRecord) {
    setManageComplaint(c);
    setAdminRemarks(c.adminRemarks || '');
    setEditPriority(c.priority);
    const activeEmps = employees.filter((e) => e.active);
    const matchedEmp = activeEmps.find(
      (e) => e.uid === c.assignedEmployeeId || e.id === c.assignedEmployeeId
    );
    setAssignEmpId(matchedEmp?.id || activeEmps[0]?.id || '');
  }

  async function handleAdminLifecycleAction(nextStatus: ComplaintStatus, withAssignment = false) {
    if (!manageComplaint) return;
    setActionBusy(true);
    try {
      let chosenEmp: EmployeeProfile | undefined;
      if (withAssignment) {
        chosenEmp = employees.find((e) => e.id === assignEmpId);
        if (!chosenEmp) {
          throw new Error('Please select a maintenance employee first.');
        }
      }

      await adminUpdateComplaintLifecycle({
        complaint: manageComplaint,
        nextStatus,
        priority: editPriority,
        adminUid: user.uid,
        adminName: user.displayName,
        remarks: adminRemarks.trim() || undefined,
        assignEmployee: chosenEmp,
      });

      setManageComplaint(null);
      setBannerMsg({
        type: 'success',
        text: `Complaint ${manageComplaint.complaintCode} updated to ${nextStatus}.`,
      });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update complaint.',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleAssignTaskToEmployee(e: React.FormEvent) {
    e.preventDefault();
    if (!assignModalEmployee) return;
    const targetComplaint = complaints.find((c) => c.id === assignTaskComplaintId);
    if (!targetComplaint) {
      setBannerMsg({ type: 'error', text: 'Please select a complaint to assign.' });
      return;
    }
    setActionBusy(true);
    try {
      await adminUpdateComplaintLifecycle({
        complaint: targetComplaint,
        nextStatus: 'Assigned',
        priority: targetComplaint.priority,
        adminUid: user.uid,
        adminName: user.displayName,
        remarks:
          assignTaskRemarks.trim() ||
          `Assigned to ${assignModalEmployee.fullName} from Employee Management.`,
        assignEmployee: assignModalEmployee,
      });
      setAssignModalEmployee(null);
      setAssignTaskComplaintId('');
      setAssignTaskRemarks('');
      setBannerMsg({
        type: 'success',
        text: `Complaint ${targetComplaint.complaintCode} assigned to ${assignModalEmployee.fullName}.`,
      });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to assign task.',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleManualEscalate(c: ComplaintRecord) {
    if (c.status === 'Closed' || c.status === 'Resolved') return;
    const nextLevel = Math.min(3, c.escalationLevel + 1);
    if (nextLevel === c.escalationLevel) {
      setBannerMsg({
        type: 'error',
        text: `${c.complaintCode} is already at maximum Escalation Level 3.`,
      });
      return;
    }
    const rule = escalationRules.find((r) => r.categoryId === c.categoryId);
    const roleLabel =
      nextLevel === 1
        ? rule?.level1Title || 'Maintenance Supervisor'
        : nextLevel === 2
        ? rule?.level2Title || 'Hostel Warden'
        : rule?.level3Title || 'Chief Warden';

    try {
      const byId = new Map([[c.id, c]]);
      await commitEscalationActions({
        plans: [
          {
            complaintId: c.id,
            complaintCode: c.complaintCode,
            previousLevel: c.escalationLevel,
            newLevel: nextLevel,
            escalatedToRole: roleLabel,
            reason: `Manually escalated to Level ${nextLevel} (${roleLabel}) by ${user.displayName}.`,
          },
        ],
        complaintsById: byId,
        triggeredBy: 'manual',
        actorUid: user.uid,
      });
      setManageComplaint(null);
      setBannerMsg({
        type: 'success',
        text: `${c.complaintCode} manually escalated to Level ${nextLevel} (${roleLabel}).`,
      });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Manual escalation failed.',
      });
    }
  }

  function toggleEmpCategory(catNameVal: string) {
    setEmpCategories((prev) =>
      prev.includes(catNameVal) ? prev.filter((item) => item !== catNameVal) : [...prev, catNameVal]
    );
  }

  async function handleSaveEmployee(e: React.FormEvent) {
    e.preventDefault();
    const cleanPassword = empPassword.trim();
    if (!editingEmpId && cleanPassword && cleanPassword.length < 6) {
      setBannerMsg({
        type: 'error',
        text: 'If setting an initial password, it must be at least 6 characters (or leave blank for Google Sign-In only).',
      });
      return;
    }
    setSavingEmp(true);
    setBannerMsg(null);
    try {
      await createOrUpdateEmployee({
        id: editingEmpId || undefined,
        uid: editingEmpUid,
        fullName: empName.trim(),
        specialty: empSpecialty.trim() || empCategories[0] || 'General Maintenance',
        assignedCategories: empCategories,
        availability: empAvailability,
        active: empActive,
        email: empEmail.trim(),
        password: editingEmpId ? undefined : cleanPassword || undefined,
        phone: empPhone.trim() || undefined,
        adminUid: user.uid,
      });
      setEditingEmpId(null);
      setEditingEmpUid(undefined);
      setEmpName('');
      setEmpSpecialty('');
      setEmpCategories([]);
      setEmpEmail('');
      setEmpPassword('');
      setEmpPhone('');
      setEmpAvailability('Available');
      setEmpActive(true);
      setBannerMsg({
        type: 'success',
        text: editingEmpId
          ? 'Maintenance employee profile updated.'
          : 'Maintenance employee authorized. They can sign in via Google or Email/Password on Maintenance Staff Login.',
      });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save employee.',
      });
    } finally {
      setSavingEmp(false);
    }
  }

  async function handleToggleEmployeeActive(emp: EmployeeProfile) {
    try {
      await createOrUpdateEmployee({
        id: emp.id,
        uid: emp.uid,
        fullName: emp.fullName,
        specialty: emp.specialty,
        assignedCategories: emp.assignedCategories || [],
        availability: emp.availability,
        active: !emp.active,
        email: emp.email || '',
        adminUid: user.uid,
      });
      setBannerMsg({
        type: 'success',
        text: `${emp.fullName} marked as ${!emp.active ? 'Active' : 'Deactivated'}.`,
      });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update employee status.',
      });
    }
  }

  async function handleAdminCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    const resolvedStuHostel = stuHostelName.trim();
    if (!resolvedStuHostel) {
      setBannerMsg({ type: 'error', text: 'Please enter a Hostel Name.' });
      return;
    }
    setSavingStu(true);
    setBannerMsg(null);
    try {
      await adminCreateStudentAccount({
        fullName: stuName.trim(),
        rollNumber: stuRoll.trim(),
        email: stuEmail.trim(),
        hostelName: resolvedStuHostel,
        floor: stuFloor.trim() || '1',
        roomNumber: stuRoom.trim(),
        password: stuPassword,
      });
      setStuName('');
      setStuRoll('');
      setStuEmail('');
      setStuHostelName('');
      setStuFloor('1');
      setStuRoom('');
      setStuPassword('');
      setBannerMsg({
        type: 'success',
        text: 'Student account provisioned successfully.',
      });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to create student account.',
      });
    } finally {
      setSavingStu(false);
    }
  }

  async function handleSaveCategory(e: React.FormEvent) {
    e.preventDefault();
    setSavingCat(true);
    try {
      await saveComplaintCategory({
        id: editingCatId || undefined,
        name: catName.trim(),
        description: catDesc.trim() || undefined,
        targetResolutionHours: Number(catTargetHours),
        ackThresholdHours: Number(catAckHours),
        isActive: catActive,
      });
      setEditingCatId(null);
      setCatName('');
      setCatDesc('');
      setCatTargetHours('24');
      setCatAckHours('4');
      setCatActive(true);
      setBannerMsg({
        type: 'success',
        text: 'Complaint category and escalation target saved.',
      });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save category.',
      });
    } finally {
      setSavingCat(false);
    }
  }

  async function handleInitializeDefaults() {
    try {
      await initializeDefaultCategoriesAndRules();
      setBannerMsg({
        type: 'success',
        text: 'Standard hostel categories and SLA escalation rules initialized.',
      });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to initialize categories.',
      });
    }
  }

  // Exact 10 sidebar items (9 tabs + Logout footer button)
  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    {
      id: 'complaints',
      label: 'Complaint Management',
      icon: <ClipboardCheck className="w-4 h-4" />,
      badge: stats.pending || undefined,
    },
    {
      id: 'emergencies',
      label: 'Emergency Management',
      icon: <ShieldAlert className="w-4 h-4" />,
      badge: stats.activeEmergencies || undefined,
    },
    { id: 'employees', label: 'Employee Management', icon: <Users className="w-4 h-4" /> },
    {
      id: 'external_staff',
      label: 'External Staff Management',
      icon: <UserCheck className="w-4 h-4" />,
      badge: stats.externalInside || undefined,
    },
    {
      id: 'escalations',
      label: 'Escalation Management',
      icon: <ArrowUpRight className="w-4 h-4" />,
      badge: stats.overdue || undefined,
    },
    { id: 'analytics', label: 'Analytics & Reports', icon: <BarChart3 className="w-4 h-4" /> },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: <Bell className="w-4 h-4" />,
      badge: unreadNotifications || undefined,
    },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  const maxDashCat = Math.max(1, ...analytics.byCategory.map((c) => c.count));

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
            <div className="text-xs text-[#A3A3A3]">Administrator Portal</div>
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
                  <span className="truncate">{item.label}</span>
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
            <div className="font-medium text-white truncate">{user.displayName}</div>
            <div className="text-[#A3A3A3] truncate mt-0.5">{userEmail}</div>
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
              Administrator Portal <span aria-hidden="true">/</span>{' '}
              <span className="font-semibold text-black">
                {navItems.find((n) => n.id === activeTab)?.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={runningEscalation}
              onClick={() => runEscalationEvaluation(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-black bg-white border border-[#E5E5E5] rounded-md hover:border-black disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Clock className="w-3.5 h-3.5" />
              {runningEscalation ? 'Checking SLA...' : 'Run Escalation Check'}
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6">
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

          {categories.length === 0 && (
            <div className="bg-white border border-black rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="text-sm text-black">
                <span className="font-semibold">Initial Configuration Needed:</span> No complaint categories are configured yet. Students need active categories to submit maintenance complaints.
              </div>
              <button
                type="button"
                onClick={handleInitializeDefaults}
                className="px-4 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222] whitespace-nowrap shrink-0"
              >
                Initialize Standard Hostel Categories
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              {/* 9 Real-Time KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                  <div className="text-xs text-[#666666]">Registered Students</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.totalStudents}
                  </div>
                </div>
                <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                  <div className="text-xs text-[#666666]">Maintenance Employees</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.totalEmployees}
                  </div>
                </div>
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
                <button
                  type="button"
                  onClick={() => {
                    setOverdueOnlyFilter(true);
                    setActiveTab('complaints');
                  }}
                  className="bg-white border border-black rounded-lg p-4 text-left hover:bg-[#F5F5F5] transition-colors"
                >
                  <div className="text-xs font-medium text-black">Overdue Complaints</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.overdue}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('emergencies')}
                  className="bg-black text-white rounded-lg p-4 text-left hover:bg-[#222222] transition-colors"
                >
                  <div className="text-xs font-medium text-[#D4D4D4]">Active Emergency Reports</div>
                  <div className="text-2xl font-bold text-white mt-1 tabular-nums">
                    {stats.activeEmergencies}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('external_staff')}
                  className="bg-white border border-[#E5E5E5] rounded-lg p-4 text-left hover:border-black transition-colors"
                >
                  <div className="text-xs text-[#666666]">External Staff Inside</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.externalInside}
                  </div>
                </button>
              </div>

              {/* Recent Complaints & Active Emergency Alerts */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-black">
                      Recent Maintenance Queue
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('complaints')}
                      className="text-xs font-medium text-black hover:underline"
                    >
                      Open Complaint Management
                    </button>
                  </div>

                  {complaints.length === 0 ? (
                    <EmptyState
                      title="Live database is ready (0 complaints)"
                      description="No sample complaints are pre-loaded. Complaints submitted by authenticated students will appear here in real time."
                    />
                  ) : (
                    <div className="bg-white border border-[#E5E5E5] rounded-lg divide-y divide-[#E5E5E5]">
                      {complaints.slice(0, 6).map((c) => (
                        <div
                          key={c.id}
                          className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#F5F5F5]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs text-[#666666]">
                              <span className="font-mono tabular-nums">{c.complaintCode}</span>
                              <span aria-hidden="true">·</span>
                              <span>{c.categoryName}</span>
                              <span aria-hidden="true">·</span>
                              <span>{c.studentName}</span>
                            </div>
                            <div className="text-sm font-semibold text-black mt-0.5 truncate">
                              {c.title}
                            </div>
                            <div className="text-xs text-[#666666] mt-0.5">
                              {c.hostelName || c.hostelBlock} · {c.roomOrArea}
                              {c.assignedEmployeeName ? ` · Assigned: ${c.assignedEmployeeName}` : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <PriorityLabel priority={c.priority} />
                            <StatusLabel status={c.status} />
                            <button
                              type="button"
                              onClick={() => openManageModal(c)}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222]"
                            >
                              Manage
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-black">
                      Active Emergency Alerts
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('emergencies')}
                      className="text-xs font-medium text-black hover:underline"
                    >
                      Open Alert Desk
                    </button>
                  </div>
                  {emergencies.filter((e) => e.status !== 'Closed' && e.status !== 'Resolved').length === 0 ? (
                    <div className="bg-white border border-[#E5E5E5] rounded-lg p-6 text-sm text-[#666666] text-center">
                      No active emergency alerts.
                    </div>
                  ) : (
                    <div className="bg-white border border-black rounded-lg divide-y divide-[#E5E5E5]">
                      {emergencies
                        .filter((e) => e.status !== 'Closed' && e.status !== 'Resolved')
                        .slice(0, 5)
                        .map((e) => (
                          <div key={e.id} className="p-3.5 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-xs text-[#666666]">
                                {e.emergencyCode}
                              </span>
                              <PriorityLabel priority={e.priority} />
                            </div>
                            <div className="text-sm font-semibold text-black">{e.title}</div>
                            <div className="text-xs text-[#666666]">{e.location}</div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Operational Summary: Category Distribution & Employee Performance */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-black">
                      Category Distribution &amp; Monthly Trends
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('analytics')}
                      className="text-xs font-medium text-black hover:underline"
                    >
                      Full Analytics
                    </button>
                  </div>
                  {analytics.byCategory.length === 0 ? (
                    <p className="text-xs text-[#666666]">
                      No category volume recorded yet.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {analytics.byCategory.slice(0, 5).map((item) => (
                        <div key={item.category} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-black font-medium">{item.category}</span>
                            <span className="font-mono text-[#666666] tabular-nums">
                              {item.count}
                            </span>
                          </div>
                          <div className="h-1.5 bg-[#F5F5F5] border border-[#E5E5E5] rounded overflow-hidden">
                            <div
                              className="h-full bg-black"
                              style={{ width: `${Math.round((item.count / maxDashCat) * 100)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {analytics.monthlyTrends.length > 0 && (
                    <div className="pt-3 border-t border-[#E5E5E5] flex flex-wrap gap-3 text-xs text-[#666666]">
                      {analytics.monthlyTrends.slice(-3).map((m) => (
                        <div key={m.month} className="bg-[#F5F5F5] border border-[#E5E5E5] rounded px-2.5 py-1.5 font-mono tabular-nums">
                          {m.month}: {m.submitted} sub / {m.resolved} res
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-black">
                      Employee Workload &amp; Resolution Performance
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('employees')}
                      className="text-xs font-medium text-black hover:underline"
                    >
                      Manage Staff
                    </button>
                  </div>
                  {analytics.employeePerformance.length === 0 ? (
                    <p className="text-xs text-[#666666]">
                      No maintenance employees registered yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#E5E5E5] text-xs">
                      {analytics.employeePerformance.slice(0, 5).map((emp) => (
                        <div
                          key={emp.employeeId}
                          className="py-2 flex items-center justify-between gap-4"
                        >
                          <span className="font-medium text-black truncate">
                            {emp.employeeName}
                          </span>
                          <span className="font-mono text-[#666666] tabular-nums shrink-0">
                            {emp.assignedActive} active · {emp.completedTotal} done ·{' '}
                            {emp.avgResolutionHours !== null ? `${emp.avgResolutionHours}h avg` : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'complaints' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-black">Complaint Management</h2>
                <p className="text-sm text-[#666666]">
                  Search, filter by hostel or category, assign technicians, verify resolutions, and close or reopen complaints.
                </p>
              </div>

              <div className="bg-white border border-[#E5E5E5] rounded-lg p-4 flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-[#666666] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search ID, title, student, hostel..."
                    className="w-full pl-9 pr-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  />
                </div>
                <input
                  type="text"
                  maxLength={60}
                  value={hostelFilter}
                  onChange={(e) => setHostelFilter(e.target.value)}
                  placeholder="Filter by hostel name..."
                  className="px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-white w-44 focus:outline-none focus:border-black"
                />
                <select
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value)}
                  className="px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-white focus:outline-none focus:border-black"
                >
                  <option value="ALL">All Categories</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-white focus:outline-none focus:border-black"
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
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-white focus:outline-none focus:border-black"
                >
                  <option value="ALL">All Priorities</option>
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                />
                <button
                  type="button"
                  onClick={() => setOverdueOnlyFilter((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border transition-colors ${
                    overdueOnlyFilter
                      ? 'bg-black text-white border-black'
                      : 'bg-white text-black border-[#E5E5E5] hover:border-black'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Overdue Only ({stats.overdue})
                </button>
              </div>

              {filteredComplaints.length === 0 ? (
                <EmptyState
                  title="No complaints found"
                  description="Complaints submitted by students matching your filters will appear here."
                />
              ) : (
                <div className="bg-white border border-[#E5E5E5] rounded-lg overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E5E5E5] bg-[#F5F5F5] text-xs font-semibold text-[#666666]">
                        <th className="py-3 px-4">ID</th>
                        <th className="py-3 px-4">Complaint &amp; Hostel Location</th>
                        <th className="py-3 px-4">Student</th>
                        <th className="py-3 px-4">Priority</th>
                        <th className="py-3 px-4">Assigned Staff</th>
                        <th className="py-3 px-4">SLA Deadline</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E5E5] text-sm">
                      {filteredComplaints.map((c) => {
                        const overdue = isComplaintOverdue(c);
                        return (
                          <tr key={c.id} className="hover:bg-[#F5F5F5]">
                            <td className="py-3 px-4 font-mono text-xs text-[#222222] tabular-nums whitespace-nowrap">
                              {c.complaintCode}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-medium text-black">{c.title}</div>
                              <div className="text-xs text-[#666666]">
                                {c.categoryName} · {c.hostelName || c.hostelBlock} · {c.roomOrArea}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-[#222222] whitespace-nowrap">
                              {c.studentName}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <PriorityLabel priority={c.priority} />
                            </td>
                            <td className="py-3 px-4 text-[#222222] whitespace-nowrap">
                              {c.assignedEmployeeName || 'Unassigned'}
                            </td>
                            <td className="py-3 px-4 text-xs tabular-nums whitespace-nowrap">
                              <div className={overdue ? 'text-black font-semibold underline' : 'text-[#666666]'}>
                                {formatDateTime(c.expectedResolutionAtMs)}
                              </div>
                              {c.escalationLevel > 0 && (
                                <div className="text-[11px] text-black font-medium">
                                  Esc Level {c.escalationLevel}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <StatusLabel status={c.status} />
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setTimelineComplaint(c)}
                                  className="px-2.5 py-1 text-xs font-medium text-black bg-white border border-[#E5E5E5] rounded hover:border-black"
                                >
                                  Details
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openManageModal(c)}
                                  className="px-2.5 py-1 text-xs font-semibold text-white bg-black rounded hover:bg-[#222222]"
                                >
                                  Manage
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'employees' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-black">Employee Management</h2>
                <p className="text-sm text-[#666666] mt-0.5">
                  Create maintenance employee accounts, update profiles, assign tasks, monitor workload, and activate or deactivate staff.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-5 bg-white border border-[#E5E5E5] rounded-lg p-5 space-y-4">
                  <h3 className="text-base font-semibold text-black">
                    {editingEmpId ? 'Edit Maintenance Employee' : 'Create Maintenance Employee'}
                  </h3>
                  <form onSubmit={handleSaveEmployee} className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Employee Full Name
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={empName}
                        onChange={(e) => setEmpName(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                        placeholder="Technician name"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Role / Trade Specialty
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={100}
                        value={empSpecialty}
                        onChange={(e) => setEmpSpecialty(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                        placeholder="e.g. Senior Electrician / Plumber"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Employee Login Email
                      </label>
                      <input
                        type="email"
                        required={!editingEmpId}
                        disabled={Boolean(editingEmpId)}
                        maxLength={200}
                        value={empEmail}
                        onChange={(e) => setEmpEmail(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md disabled:bg-[#F5F5F5] focus:outline-none focus:border-black"
                        placeholder="staff@institution.edu"
                      />
                    </div>
                    {!editingEmpId && (
                      <div>
                        <label className="block text-xs font-medium text-[#222222] mb-1">
                          Login Password (Optional for Google Sign-In; min 6 chars)
                        </label>
                        <input
                          type="password"
                          minLength={6}
                          value={empPassword}
                          onChange={(e) => setEmpPassword(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                          placeholder="Leave blank if employee will sign in with Google"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1.5">
                        Assigned Maintenance Categories
                      </label>
                      {categories.length === 0 ? (
                        <div className="text-xs text-[#666666] bg-[#F5F5F5] border border-[#E5E5E5] rounded-md p-2.5">
                          Initialize complaint categories in Settings to select assigned categories.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto border border-[#E5E5E5] rounded-md p-2.5 bg-[#F5F5F5]">
                          {categories.map((cat) => (
                            <label
                              key={cat.id}
                              className="inline-flex items-center gap-2 text-xs text-[#222222] cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={empCategories.includes(cat.name)}
                                onChange={() => toggleEmpCategory(cat.name)}
                              />
                              <span className="truncate">{cat.name}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Contact Phone (Optional)
                      </label>
                      <input
                        type="tel"
                        maxLength={32}
                        value={empPhone}
                        onChange={(e) => setEmpPhone(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[#222222] mb-1">
                          Availability
                        </label>
                        <select
                          value={empAvailability}
                          onChange={(e) =>
                            setEmpAvailability(e.target.value as EmployeeAvailability)
                          }
                          className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-white focus:outline-none focus:border-black"
                        >
                          <option value="Available">Available</option>
                          <option value="Busy">Busy</option>
                          <option value="Off Duty">Off Duty</option>
                        </select>
                      </div>
                      <div className="flex items-end pb-2">
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-[#222222]">
                          <input
                            type="checkbox"
                            checked={empActive}
                            onChange={(e) => setEmpActive(e.target.checked)}
                          />
                          Active Account
                        </label>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={savingEmp}
                        className="flex-1 py-2 px-4 text-sm font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60"
                      >
                        {savingEmp
                          ? 'Saving...'
                          : editingEmpId
                          ? 'Update Employee'
                          : 'Create Employee Account'}
                      </button>
                      {editingEmpId && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEmpId(null);
                            setEditingEmpUid(undefined);
                            setEmpName('');
                            setEmpSpecialty('');
                            setEmpCategories([]);
                            setEmpEmail('');
                            setEmpPassword('');
                            setEmpPhone('');
                          }}
                          className="px-3 py-2 text-xs font-medium text-black border border-[#E5E5E5] rounded-md hover:border-black"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </form>
                </div>

                <div className="lg:col-span-7">
                  {employees.length === 0 ? (
                    <EmptyState
                      title="No maintenance employees registered"
                      description="Create maintenance employee accounts on the left to assign complaints and track technician resolution times."
                    />
                  ) : (
                    <div className="bg-white border border-[#E5E5E5] rounded-lg overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#E5E5E5] bg-[#F5F5F5] text-xs font-semibold text-[#666666]">
                            <th className="py-3 px-4">Employee</th>
                            <th className="py-3 px-4">Categories / Specialty</th>
                            <th className="py-3 px-4">Availability</th>
                            <th className="py-3 px-4 text-right">Workload</th>
                            <th className="py-3 px-4 text-right">Account</th>
                            <th className="py-3 px-4 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5E5E5] text-sm">
                          {employees.map((emp) => {
                            const activeAssigned = complaints.filter(
                              (c) =>
                                (c.assignedEmployeeId === emp.uid ||
                                  c.assignedEmployeeId === emp.id) &&
                                c.status !== 'Closed' &&
                                c.status !== 'Resolved'
                            ).length;
                            return (
                              <tr key={emp.id}>
                                <td className="py-3 px-4 font-medium text-black">
                                  <div>{emp.fullName}</div>
                                  {emp.email && (
                                    <div className="text-[11px] text-[#666666]">{emp.email}</div>
                                  )}
                                  {!emp.uid && (
                                    <div className="text-[11px] font-mono text-[#666666]">
                                      Pending 1st Google Sign-In
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-[#666666] text-xs">
                                  <div className="font-medium text-black">{emp.specialty}</div>
                                  {emp.assignedCategories && emp.assignedCategories.length > 0 && (
                                    <div className="text-[#666666] mt-0.5">
                                      {emp.assignedCategories.join(', ')}
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-xs font-medium text-[#222222] whitespace-nowrap">
                                  {emp.availability}
                                </td>
                                <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                                  {activeAssigned} active
                                </td>
                                <td className="py-3 px-4 text-right text-xs whitespace-nowrap">
                                  <span
                                    className={`px-2 py-0.5 rounded border ${
                                      emp.active
                                        ? 'bg-white text-black border-black font-medium'
                                        : 'bg-[#F5F5F5] text-[#666666] border-[#E5E5E5]'
                                    }`}
                                  >
                                    {emp.active ? 'Active' : 'Deactivated'}
                                  </span>
                                </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-2">
                                    {emp.active && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAssignModalEmployee(emp);
                                          setAssignTaskComplaintId(
                                            assignableComplaints[0]?.id || ''
                                          );
                                          setAssignTaskRemarks('');
                                        }}
                                        className="px-2 py-1 text-xs font-semibold text-white bg-black rounded hover:bg-[#222222]"
                                      >
                                        Assign Task
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingEmpId(emp.id);
                                        setEditingEmpUid(emp.uid);
                                        setEmpName(emp.fullName);
                                        setEmpEmail(emp.email || '');
                                        setEmpSpecialty(emp.specialty);
                                        setEmpCategories(emp.assignedCategories || []);
                                        setEmpAvailability(emp.availability);
                                        setEmpActive(emp.active);
                                      }}
                                      className="text-xs font-medium text-black hover:underline"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleEmployeeActive(emp)}
                                      className="text-xs text-[#666666] hover:text-black hover:underline"
                                    >
                                      {emp.active ? 'Deactivate' : 'Activate'}
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'emergencies' && (
            <AdminEmergencies
              adminUid={user.uid}
              adminName={user.displayName}
              emergencies={emergencies}
              onMessage={setBannerMsg}
            />
          )}

          {activeTab === 'escalations' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-black">Escalation Management</h2>
                  <p className="text-sm text-[#666666] mt-0.5">
                    Configure per-category SLA thresholds, multi-level authority routing, and audit escalation logs.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={runningEscalation}
                  onClick={() => runEscalationEvaluation(false)}
                  className="px-4 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-50"
                >
                  {runningEscalation ? 'Evaluating...' : 'Evaluate Escalations Now'}
                </button>
              </div>

              <div className="bg-white border border-[#E5E5E5] rounded-lg overflow-x-auto">
                <div className="px-5 py-4 border-b border-[#E5E5E5]">
                  <h3 className="text-sm font-semibold text-black">
                    Category Escalation Rules
                  </h3>
                </div>
                {escalationRules.length === 0 ? (
                  <div className="p-6 text-sm text-[#666666]">
                    Initialize categories in Settings or create a category to configure escalation rules.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E5E5E5] bg-[#F5F5F5] text-xs font-semibold text-[#666666]">
                        <th className="py-3 px-4">Category</th>
                        <th className="py-3 px-4">Ack Threshold (hrs)</th>
                        <th className="py-3 px-4">Target Resolution (hrs)</th>
                        <th className="py-3 px-4">L1 / L2 / L3 Escalation Chain</th>
                        <th className="py-3 px-4">Auto-Escalate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E5E5] text-sm">
                      {escalationRules.map((rule) => (
                        <tr key={rule.id}>
                          <td className="py-3 px-4 font-medium text-black">
                            {rule.categoryName}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums">
                            {rule.ackThresholdHours}h
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums">
                            {rule.resolutionTargetHours}h
                          </td>
                          <td className="py-3 px-4 text-xs text-[#666666]">
                            {rule.level1Title} → {rule.level2Title} → {rule.level3Title}
                          </td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() =>
                                updateEscalationRule({
                                  ...rule,
                                  autoEscalateEnabled: !rule.autoEscalateEnabled,
                                })
                              }
                              className={`px-2.5 py-1 text-xs font-medium rounded border ${
                                rule.autoEscalateEnabled
                                  ? 'bg-black text-white border-black'
                                  : 'bg-[#F5F5F5] text-[#666666] border-[#E5E5E5]'
                              }`}
                            >
                              {rule.autoEscalateEnabled ? 'Enabled' : 'Paused'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="bg-white border border-[#E5E5E5] rounded-lg overflow-x-auto">
                <div className="px-5 py-4 border-b border-[#E5E5E5]">
                  <h3 className="text-sm font-semibold text-black">Escalation History</h3>
                </div>
                {escalationHistory.length === 0 ? (
                  <div className="p-6 text-sm text-[#666666]">
                    No complaint escalations have been triggered yet.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E5E5E5] bg-[#F5F5F5] text-xs font-semibold text-[#666666]">
                        <th className="py-3 px-4">Complaint</th>
                        <th className="py-3 px-4">Level Change</th>
                        <th className="py-3 px-4">Escalated To</th>
                        <th className="py-3 px-4">Reason</th>
                        <th className="py-3 px-4">Trigger</th>
                        <th className="py-3 px-4">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E5E5] text-sm">
                      {escalationHistory.map((h) => (
                        <tr key={h.id}>
                          <td className="py-3 px-4 font-mono text-xs tabular-nums">
                            {h.complaintCode}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs tabular-nums">
                            L{h.previousLevel} → L{h.newLevel}
                          </td>
                          <td className="py-3 px-4 font-medium text-black">
                            {h.escalatedToRole}
                          </td>
                          <td className="py-3 px-4 text-xs text-[#666666]">{h.reason}</td>
                          <td className="py-3 px-4 text-xs capitalize text-[#666666]">
                            {h.triggeredBy}
                          </td>
                          <td className="py-3 px-4 text-xs text-[#666666] tabular-nums whitespace-nowrap">
                            {formatDateTime(h.createdAtMs)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {activeTab === 'external_staff' && (
            <AdminExternalStaff
              adminUid={user.uid}
              externalStaff={externalStaff}
              visits={externalVisits}
              onMessage={setBannerMsg}
            />
          )}

          {activeTab === 'analytics' && (
            <AdminAnalytics
              complaints={complaints}
              emergencies={emergencies}
              employees={employees}
              visits={externalVisits}
            />
          )}

          {activeTab === 'notifications' && <NotificationsView notifications={notifications} />}

          {activeTab === 'settings' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-black">Administration Settings</h2>
                  <p className="text-sm text-[#666666] mt-0.5">
                    Configure complaint categories &amp; SLAs, manage student directory provisioning, and inspect audit logs.
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 bg-white border border-[#E5E5E5] rounded-md">
                  <button
                    type="button"
                    onClick={() => setSettingsSubTab('categories')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                      settingsSubTab === 'categories'
                        ? 'bg-black text-white'
                        : 'text-[#666666] hover:text-black'
                    }`}
                  >
                    Categories &amp; SLA
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsSubTab('students')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                      settingsSubTab === 'students'
                        ? 'bg-black text-white'
                        : 'text-[#666666] hover:text-black'
                    }`}
                  >
                    Student Directory ({students.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsSubTab('audit')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                      settingsSubTab === 'audit'
                        ? 'bg-black text-white'
                        : 'text-[#666666] hover:text-black'
                    }`}
                  >
                    Audit Logs
                  </button>
                </div>
              </div>

              {settingsSubTab === 'categories' && (
                <div className="space-y-6">
                  {categories.length === 0 && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleInitializeDefaults}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Load Standard Categories
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-4 bg-white border border-[#E5E5E5] rounded-lg p-5 space-y-4">
                      <h3 className="text-base font-semibold text-black">
                        {editingCatId ? 'Edit Category' : 'Add Complaint Category'}
                      </h3>
                      <form onSubmit={handleSaveCategory} className="space-y-3">
                        <div>
                          <label className="block text-xs font-medium text-[#222222] mb-1">
                            Category Name
                          </label>
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={80}
                            value={catName}
                            onChange={(e) => setCatName(e.target.value)}
                            className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                            placeholder="e.g. Electrical issues"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#222222] mb-1">
                            Description
                          </label>
                          <input
                            type="text"
                            maxLength={300}
                            value={catDesc}
                            onChange={(e) => setCatDesc(e.target.value)}
                            className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-[#222222] mb-1">
                              Target Resolution (h)
                            </label>
                            <input
                              type="number"
                              step="0.5"
                              min="0.5"
                              max="720"
                              required
                              value={catTargetHours}
                              onChange={(e) => setCatTargetHours(e.target.value)}
                              className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-[#222222] mb-1">
                              Ack Threshold (h)
                            </label>
                            <input
                              type="number"
                              step="0.5"
                              min="0.25"
                              max="168"
                              required
                              value={catAckHours}
                              onChange={(e) => setCatAckHours(e.target.value)}
                              className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                            />
                          </div>
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-[#222222]">
                          <input
                            type="checkbox"
                            checked={catActive}
                            onChange={(e) => setCatActive(e.target.checked)}
                          />
                          Active for student submissions
                        </label>
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            disabled={savingCat}
                            className="flex-1 py-2 px-4 text-sm font-semibold text-white bg-black rounded-md hover:bg-[#222222]"
                          >
                            {savingCat ? 'Saving...' : editingCatId ? 'Update Category' : 'Save Category'}
                          </button>
                          {editingCatId && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCatId(null);
                                setCatName('');
                                setCatDesc('');
                              }}
                              className="px-3 py-2 text-xs font-medium text-black border border-[#E5E5E5] rounded-md"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </form>
                    </div>

                    <div className="lg:col-span-8 bg-white border border-[#E5E5E5] rounded-lg overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#E5E5E5] bg-[#F5F5F5] text-xs font-semibold text-[#666666]">
                            <th className="py-3 px-4">Category</th>
                            <th className="py-3 px-4">Target SLA</th>
                            <th className="py-3 px-4">Ack SLA</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-4 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5E5E5] text-sm">
                          {categories.map((cat) => (
                            <tr key={cat.id}>
                              <td className="py-3 px-4">
                                <div className="font-medium text-black">{cat.name}</div>
                                {cat.description && (
                                  <div className="text-xs text-[#666666]">{cat.description}</div>
                                )}
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums">
                                {cat.targetResolutionHours}h
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums">
                                {cat.ackThresholdHours}h
                              </td>
                              <td className="py-3 px-4 text-xs">
                                {cat.isActive ? (
                                  <span className="text-black font-semibold">Active</span>
                                ) : (
                                  <span className="text-[#666666]">Inactive</span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCatId(cat.id);
                                    setCatName(cat.name);
                                    setCatDesc(cat.description || '');
                                    setCatTargetHours(String(cat.targetResolutionHours));
                                    setCatAckHours(String(cat.ackThresholdHours));
                                    setCatActive(cat.isActive);
                                  }}
                                  className="text-xs font-medium text-black hover:underline"
                                >
                                  Edit
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {settingsSubTab === 'students' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <div className="lg:col-span-4 bg-white border border-[#E5E5E5] rounded-lg p-5 space-y-4">
                    <h3 className="text-base font-semibold text-black">Create Student Account</h3>
                    <form onSubmit={handleAdminCreateStudent} className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-[#222222] mb-1">
                          Full Name
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={120}
                          value={stuName}
                          onChange={(e) => setStuName(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                          placeholder="Student full name"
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
                          value={stuRoll}
                          onChange={(e) => setStuRoll(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                          placeholder="STU2026-205"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#222222] mb-1">
                          Email
                        </label>
                        <input
                          type="email"
                          required
                          maxLength={200}
                          value={stuEmail}
                          onChange={(e) => setStuEmail(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                          placeholder="student@institution.edu"
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-xs font-medium text-[#222222] mb-1">
                            Hostel Name
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={60}
                            value={stuHostelName}
                            onChange={(e) => setStuHostelName(e.target.value)}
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
                            value={stuFloor}
                            onChange={(e) => setStuFloor(e.target.value)}
                            className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                            placeholder="1"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#222222] mb-1">
                            Room
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={30}
                            value={stuRoom}
                            onChange={(e) => setStuRoom(e.target.value)}
                            className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                            placeholder="104"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#222222] mb-1">
                          Initial Password (min 6 chars)
                        </label>
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={stuPassword}
                          onChange={(e) => setStuPassword(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                          placeholder="Initial password"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={savingStu}
                        className="w-full py-2 px-4 text-sm font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60"
                      >
                        {savingStu ? 'Creating Account...' : 'Create Student Account'}
                      </button>
                    </form>
                  </div>

                  <div className="lg:col-span-8">
                    {students.length === 0 ? (
                      <EmptyState
                        title="No students registered yet"
                        description="Students who self-register or are created by administration will appear here."
                      />
                    ) : (
                      <div className="bg-white border border-[#E5E5E5] rounded-lg overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-[#E5E5E5] bg-[#F5F5F5] text-xs font-semibold text-[#666666]">
                              <th className="py-3 px-4">Student ID</th>
                              <th className="py-3 px-4">Full Name</th>
                              <th className="py-3 px-4">Hostel Name &amp; Room</th>
                              <th className="py-3 px-4 text-right">Registered</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E5E5] text-sm">
                            {students.map((stu) => (
                              <tr key={stu.uid}>
                                <td className="py-3 px-4 font-mono text-xs text-[#222222]">
                                  {stu.rollNumber}
                                </td>
                                <td className="py-3 px-4 font-medium text-black">
                                  {stu.fullName}
                                </td>
                                <td className="py-3 px-4 text-[#666666] text-xs">
                                  {stu.hostelName || stu.hostelBlock} · Floor {stu.floor} · Room {stu.roomNumber}
                                </td>
                                <td className="py-3 px-4 text-right text-xs text-[#666666] tabular-nums">
                                  {formatDateTime(stu.createdAtMs)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {settingsSubTab === 'audit' && (
                <div className="bg-white border border-[#E5E5E5] rounded-lg overflow-x-auto">
                  <div className="px-5 py-4 border-b border-[#E5E5E5]">
                    <h3 className="text-sm font-semibold text-black">
                      Security &amp; Sensitive Access Audit Log
                    </h3>
                  </div>
                  {auditLogs.length === 0 ? (
                    <div className="p-6 text-sm text-[#666666]">No audit events recorded yet.</div>
                  ) : (
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E5E5E5] bg-[#F5F5F5] text-xs font-semibold text-[#666666]">
                          <th className="py-3 px-4">Actor</th>
                          <th className="py-3 px-4">Action</th>
                          <th className="py-3 px-4">Target</th>
                          <th className="py-3 px-4">Details</th>
                          <th className="py-3 px-4">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E5E5] text-xs">
                        {auditLogs.slice(0, 40).map((log) => (
                          <tr key={log.id}>
                            <td className="py-2.5 px-4 font-medium text-black">
                              {log.actorName} ({log.actorRole})
                            </td>
                            <td className="py-2.5 px-4 font-mono text-[#222222]">{log.action}</td>
                            <td className="py-2.5 px-4 font-mono text-[#666666]">
                              {log.targetCollection}/{log.targetId}
                            </td>
                            <td className="py-2.5 px-4 text-[#666666]">{log.details || '—'}</td>
                            <td className="py-2.5 px-4 text-[#666666] tabular-nums whitespace-nowrap">
                              {formatDateTime(log.createdAtMs)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Quick Assign Task Modal from Employee Management */}
      {assignModalEmployee && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E5E5] rounded-lg max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-mono text-[#666666]">Assign Work Order</div>
                <h3 className="text-lg font-bold text-black mt-0.5">
                  {assignModalEmployee.fullName}
                </h3>
                <div className="text-xs text-[#666666]">
                  {assignModalEmployee.specialty} · {assignModalEmployee.availability}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAssignModalEmployee(null)}
                className="p-1.5 text-[#666666] hover:text-black rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {assignableComplaints.length === 0 ? (
              <div className="text-sm text-[#666666] py-4">
                No active open complaints are currently available to assign.
              </div>
            ) : (
              <form onSubmit={handleAssignTaskToEmployee} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Select Open Complaint
                  </label>
                  <select
                    required
                    value={assignTaskComplaintId}
                    onChange={(e) => setAssignTaskComplaintId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-white focus:outline-none focus:border-black"
                  >
                    {assignableComplaints.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.complaintCode} — {c.title} ({c.hostelName || c.hostelBlock})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Assignment Instructions (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    value={assignTaskRemarks}
                    onChange={(e) => setAssignTaskRemarks(e.target.value)}
                    placeholder="Instructions for maintenance staff..."
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAssignModalEmployee(null)}
                    className="px-3.5 py-2 text-xs font-medium text-black border border-[#E5E5E5] rounded-md"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="px-4 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60"
                  >
                    {actionBusy ? 'Assigning...' : 'Confirm Assignment'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Admin Complaint Action Modal */}
      {manageComplaint && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E5E5] rounded-lg max-w-xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-mono text-[#666666] tabular-nums">
                  {manageComplaint.complaintCode} · {manageComplaint.categoryName}
                </div>
                <h3 className="text-lg font-bold text-black mt-0.5">
                  {manageComplaint.title}
                </h3>
                <div className="text-xs text-[#666666] mt-0.5">
                  {manageComplaint.studentName} · {manageComplaint.hostelName || manageComplaint.hostelBlock}, Floor{' '}
                  {manageComplaint.floor}, {manageComplaint.roomOrArea}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setManageComplaint(null)}
                className="p-1.5 text-[#666666] hover:text-black rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-[#222222] bg-[#F5F5F5] border border-[#E5E5E5] rounded-md p-3">
              {manageComplaint.description}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">Priority</label>
                <select
                  value={editPriority}
                  onChange={(e) => setEditPriority(e.target.value as PriorityLevel)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-white focus:outline-none focus:border-black"
                >
                  <option value="LOW">LOW</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HIGH">HIGH</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Assign Maintenance Employee
                </label>
                <select
                  value={assignEmpId}
                  onChange={(e) => setAssignEmpId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md bg-white focus:outline-none focus:border-black"
                >
                  {employees.filter((e) => e.active).length === 0 ? (
                    <option value="">No active employees</option>
                  ) : (
                    employees
                      .filter((e) => e.active)
                      .map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.fullName} ({emp.specialty} · {emp.availability})
                        </option>
                      ))
                  )}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#222222] mb-1">
                Administrative Remarks
              </label>
              <textarea
                rows={3}
                maxLength={1000}
                value={adminRemarks}
                onChange={(e) => setAdminRemarks(e.target.value)}
                placeholder="Add instructions or verification comments..."
                className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-2 border-t border-[#E5E5E5]">
              {manageComplaint.status === 'Submitted' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleAdminLifecycleAction('Acknowledged', false)}
                  className="px-3.5 py-2 text-xs font-semibold text-black bg-white border border-black rounded-md hover:bg-[#F5F5F5]"
                >
                  Acknowledge
                </button>
              )}

              {manageComplaint.status !== 'Closed' &&
                manageComplaint.status !== 'Resolved' && (
                  <>
                    <button
                      type="button"
                      disabled={actionBusy || !assignEmpId}
                      onClick={() => handleAdminLifecycleAction('Assigned', true)}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-50"
                    >
                      Assign Employee
                    </button>
                    {manageComplaint.status !== 'In Progress' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleAdminLifecycleAction('In Progress', false)}
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-[#222222] rounded-md hover:bg-black"
                      >
                        Mark In Progress
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleAdminLifecycleAction('Resolved', false)}
                      className="px-3.5 py-2 text-xs font-semibold text-black bg-[#F5F5F5] border border-black rounded-md hover:bg-[#E5E5E5]"
                    >
                      Mark Resolved
                    </button>
                  </>
                )}

              {manageComplaint.status !== 'Closed' &&
                manageComplaint.status !== 'Reopened' && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleAdminLifecycleAction('Closed', false)}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222]"
                  >
                    {manageComplaint.status === 'Resolved' ? 'Verify & Close' : 'Close Complaint'}
                  </button>
                )}

              {(manageComplaint.status === 'Resolved' ||
                manageComplaint.status === 'Closed') && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleAdminLifecycleAction('Reopened', false)}
                  className="px-3.5 py-2 text-xs font-semibold text-black bg-white border border-black rounded-md hover:bg-[#F5F5F5]"
                >
                  Reopen Complaint
                </button>
              )}

              {manageComplaint.status !== 'Closed' &&
                manageComplaint.status !== 'Resolved' &&
                manageComplaint.escalationLevel < 3 && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleManualEscalate(manageComplaint)}
                    className="px-3.5 py-2 text-xs font-semibold text-black bg-[#F5F5F5] border border-[#CCCCCC] rounded-md hover:border-black"
                  >
                    Manual Escalate (L{manageComplaint.escalationLevel + 1})
                  </button>
                )}
            </div>
          </div>
        </div>
      )}

      <ComplaintTimelineModal
        complaint={timelineComplaint}
        onClose={() => setTimelineComplaint(null)}
      />
    </div>
  );
}
