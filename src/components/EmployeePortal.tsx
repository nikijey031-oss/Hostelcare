import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  User,
  Wrench,
  X,
} from 'lucide-react';
import {
  ComplaintRecord,
  EmployeeAvailability,
  EmployeeProfile,
  NotificationRecord,
  UserProfile,
} from '../domain/types';
import { isComplaintOverdue } from '../domain/workflow';
import {
  employeeUpdateComplaint,
  updateMyEmployeeAvailability,
} from '../lib/hostelService';
import {
  ComplaintTimelineModal,
  EmptyState,
  formatDateTime,
  PriorityLabel,
  StatusLabel,
} from './StatusUi';
import { NotificationsView } from './NotificationsView';

type EmployeeTab =
  | 'dashboard'
  | 'assigned'
  | 'in_progress'
  | 'completed'
  | 'notifications'
  | 'profile';

export function EmployeePortal({
  user,
  userEmail,
  myEmployeeProfile,
  complaints,
  notifications,
  onSignOut,
}: {
  user: UserProfile;
  userEmail: string;
  myEmployeeProfile: EmployeeProfile | null;
  complaints: ComplaintRecord[];
  notifications: NotificationRecord[];
  onSignOut: () => void;
}) {
  const [activeTab, setActiveTab] = useState<EmployeeTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedComplaint, setSelectedComplaint] = useState<ComplaintRecord | null>(null);
  const [remarksMap, setRemarksMap] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const stats = useMemo(() => {
    const total = complaints.length;
    const newAssignments = complaints.filter(
      (c) => c.status === 'Assigned' || c.status === 'Reopened'
    ).length;
    const inProgress = complaints.filter((c) => c.status === 'In Progress').length;
    const completed = complaints.filter(
      (c) => c.status === 'Resolved' || c.status === 'Closed'
    ).length;
    const overdue = complaints.filter((c) => isComplaintOverdue(c)).length;
    const pending = newAssignments;
    return { total, newAssignments, pending, inProgress, completed, overdue };
  }, [complaints]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const assignedList = useMemo(
    () => complaints.filter((c) => c.status === 'Assigned' || c.status === 'Reopened'),
    [complaints]
  );

  const inProgressList = useMemo(
    () => complaints.filter((c) => c.status === 'In Progress'),
    [complaints]
  );

  const completedList = useMemo(
    () => complaints.filter((c) => c.status === 'Resolved' || c.status === 'Closed'),
    [complaints]
  );

  async function handleStartWork(c: ComplaintRecord) {
    setUpdatingId(c.id);
    setBannerMsg(null);
    try {
      await employeeUpdateComplaint({
        complaint: c,
        nextStatus: 'In Progress',
        employeeUid: user.uid,
        employeeName: myEmployeeProfile?.fullName || user.displayName,
        remarks: remarksMap[c.id]?.trim() || 'Work acknowledged and started.',
      });
      setBannerMsg({
        type: 'success',
        text: `${c.complaintCode} marked In Progress.`,
      });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to start task.',
      });
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleSaveProgressNote(c: ComplaintRecord) {
    const note = remarksMap[c.id]?.trim();
    if (!note) return;
    setUpdatingId(c.id);
    setBannerMsg(null);
    try {
      await employeeUpdateComplaint({
        complaint: c,
        nextStatus: c.status,
        employeeUid: user.uid,
        employeeName: myEmployeeProfile?.fullName || user.displayName,
        remarks: note,
      });
      setBannerMsg({
        type: 'success',
        text: `Progress comment recorded for ${c.complaintCode}.`,
      });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save progress comment.',
      });
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleMarkResolved(c: ComplaintRecord) {
    setUpdatingId(c.id);
    setBannerMsg(null);
    try {
      await employeeUpdateComplaint({
        complaint: c,
        nextStatus: 'Resolved',
        employeeUid: user.uid,
        employeeName: myEmployeeProfile?.fullName || user.displayName,
        remarks: remarksMap[c.id]?.trim() || 'Maintenance work completed.',
      });
      setBannerMsg({
        type: 'success',
        text: `${c.complaintCode} marked as Resolved. Administration notified for verification.`,
      });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to mark resolved.',
      });
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleAvailabilityChange(availability: EmployeeAvailability) {
    if (!myEmployeeProfile) return;
    try {
      await updateMyEmployeeAvailability(myEmployeeProfile.id, availability);
      setBannerMsg({ type: 'success', text: `Availability updated to ${availability}.` });
    } catch (err) {
      setBannerMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update availability.',
      });
    }
  }

  const navItems: Array<{ id: EmployeeTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    {
      id: 'assigned',
      label: 'Assigned Tasks',
      icon: <ClipboardList className="w-4 h-4" />,
      badge: stats.newAssignments || undefined,
    },
    {
      id: 'in_progress',
      label: 'In Progress',
      icon: <Wrench className="w-4 h-4" />,
      badge: stats.inProgress || undefined,
    },
    { id: 'completed', label: 'Completed Tasks', icon: <CheckCircle2 className="w-4 h-4" /> },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: <Bell className="w-4 h-4" />,
      badge: unreadCount || undefined,
    },
    { id: 'profile', label: 'My Profile', icon: <User className="w-4 h-4" /> },
  ];

  function renderTaskList(items: ComplaintRecord[], emptyTitle: string, emptyDesc: string) {
    if (items.length === 0) {
      return <EmptyState title={emptyTitle} description={emptyDesc} />;
    }

    return (
      <div className="space-y-4">
        {items.map((c) => {
          const overdue = isComplaintOverdue(c);
          const busy = updatingId === c.id;
          return (
            <div
              key={c.id}
              className="bg-white border border-[#E5E5E5] rounded-lg p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs text-[#666666]">
                    <span className="font-mono tabular-nums">{c.complaintCode}</span>
                    <span aria-hidden="true">·</span>
                    <span>{c.categoryName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      Target: {formatDateTime(c.expectedResolutionAtMs)}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-black">{c.title}</h3>
                  <div className="text-xs text-[#666666]">
                    {c.hostelName || c.hostelBlock} · Floor {c.floor} · {c.roomOrArea}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {overdue && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded bg-black text-white">
                      <AlertTriangle className="w-3 h-3" />
                      Overdue
                    </span>
                  )}
                  <PriorityLabel priority={c.priority} />
                  <StatusLabel status={c.status} />
                </div>
              </div>

              <p className="text-sm text-[#222222]">{c.description}</p>

              {c.imageUrl && (
                <div>
                  <img
                    src={c.imageUrl}
                    alt={`Attachment for ${c.complaintCode}`}
                    referrerPolicy="no-referrer"
                    className="max-h-48 rounded-md border border-[#E5E5E5] object-contain bg-[#F5F5F5]"
                  />
                </div>
              )}

              {c.status !== 'Resolved' && c.status !== 'Closed' && (
                <div className="pt-3 border-t border-[#E5E5E5] flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                  <input
                    type="text"
                    maxLength={1000}
                    value={remarksMap[c.id] ?? c.employeeRemarks ?? ''}
                    onChange={(e) =>
                      setRemarksMap((prev) => ({ ...prev, [c.id]: e.target.value }))
                    }
                    placeholder="Add work progress comment or resolution note..."
                    className="flex-1 px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  />
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedComplaint(c)}
                      className="px-3 py-2 text-xs font-medium text-black bg-[#F5F5F5] border border-[#E5E5E5] rounded-md hover:border-black whitespace-nowrap"
                    >
                      View Details
                    </button>
                    {(c.status === 'Assigned' || c.status === 'Reopened') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStartWork(c)}
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60 whitespace-nowrap"
                      >
                        Acknowledge &amp; Start Work
                      </button>
                    )}
                    {c.status === 'In Progress' && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSaveProgressNote(c)}
                          className="px-3 py-2 text-xs font-medium text-black border border-[#E5E5E5] rounded-md hover:border-black disabled:opacity-60 whitespace-nowrap"
                        >
                          Update Note
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleMarkResolved(c)}
                          className="px-3.5 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60 whitespace-nowrap"
                        >
                          Mark Resolved
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {(c.status === 'Resolved' || c.status === 'Closed') && (
                <div className="pt-2 border-t border-[#E5E5E5] flex items-center justify-between text-xs text-[#666666]">
                  <span>
                    {c.employeeRemarks ? `Work Note: ${c.employeeRemarks}` : 'Completed'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedComplaint(c)}
                    className="font-semibold text-black hover:underline"
                  >
                    View Details
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F5F5] text-black flex">
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-black text-white flex flex-col transition-transform lg:translate-x-0 lg:static border-r border-[#222222] ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-4 border-b border-[#222222] flex items-center justify-between">
          <div>
            <div className="text-base font-bold tracking-tight text-white">HostelCare</div>
            <div className="text-xs text-[#A3A3A3]">Maintenance Staff Portal</div>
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
              {myEmployeeProfile?.fullName || user.displayName}
            </div>
            <div className="text-[#A3A3A3] truncate mt-0.5">
              {myEmployeeProfile?.specialty || 'Maintenance Employee'}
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
              Maintenance Staff Portal <span aria-hidden="true">/</span>{' '}
              <span className="font-semibold text-black">
                {navItems.find((n) => n.id === activeTab)?.label}
              </span>
            </div>
          </div>

          {myEmployeeProfile && (
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-[#666666] hidden sm:inline">Availability:</span>
              <select
                value={myEmployeeProfile.availability}
                onChange={(e) =>
                  handleAvailabilityChange(e.target.value as EmployeeAvailability)
                }
                className="px-2.5 py-1.5 text-xs font-medium bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
              >
                <option value="Available">Available</option>
                <option value="Busy">Busy</option>
                <option value="Off Duty">Off Duty</option>
              </select>
            </div>
          )}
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

          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              {/* Employee Summary Strip */}
              <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <div className="text-xs text-[#666666]">Employee Name</div>
                  <div className="text-sm font-semibold text-black mt-0.5">
                    {myEmployeeProfile?.fullName || user.displayName}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#666666]">Employee ID</div>
                  <div className="text-sm font-mono font-semibold text-black mt-0.5 tabular-nums">
                    {myEmployeeProfile?.id || user.uid}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#666666]">Trade / Specialty</div>
                  <div className="text-sm font-semibold text-black mt-0.5">
                    {myEmployeeProfile?.specialty || 'General Maintenance'}
                  </div>
                </div>
              </div>

              {/* 5 Task Stats */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                  <div className="text-xs text-[#666666]">Total Tasks</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.total}
                  </div>
                </div>
                <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                  <div className="text-xs text-[#666666]">Pending Tasks</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.pending}
                  </div>
                </div>
                <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                  <div className="text-xs text-[#666666]">In-Progress Tasks</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.inProgress}
                  </div>
                </div>
                <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
                  <div className="text-xs text-[#666666]">Completed Tasks</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.completed}
                  </div>
                </div>
                <div className="bg-white border border-black rounded-lg p-4">
                  <div className="text-xs font-medium text-black">Overdue Tasks</div>
                  <div className="text-2xl font-bold text-black mt-1 tabular-nums">
                    {stats.overdue}
                  </div>
                </div>
              </div>

              {/* Assigned-Task Table */}
              <div className="space-y-3">
                <h2 className="text-base font-semibold text-black">Assigned Tasks Overview</h2>
                {complaints.length === 0 ? (
                  <EmptyState
                    title="No tasks currently assigned"
                    description="Complaints assigned to your account by Hostel Administration will appear here."
                  />
                ) : (
                  <div className="bg-white border border-[#E5E5E5] rounded-lg overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E5E5E5] bg-[#F5F5F5] text-xs font-semibold text-[#666666]">
                          <th className="py-3 px-3">Complaint ID</th>
                          <th className="py-3 px-3">Complaint Title</th>
                          <th className="py-3 px-3">Category</th>
                          <th className="py-3 px-3">Hostel Name</th>
                          <th className="py-3 px-3">Floor</th>
                          <th className="py-3 px-3">Room / Location</th>
                          <th className="py-3 px-3">Priority</th>
                          <th className="py-3 px-3">Assigned Date</th>
                          <th className="py-3 px-3">Expected Resolution</th>
                          <th className="py-3 px-3">Status</th>
                          <th className="py-3 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E5E5] text-xs">
                        {complaints.map((c) => {
                          const busy = updatingId === c.id;
                          return (
                            <tr key={c.id} className="hover:bg-[#F5F5F5]">
                              <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap text-[#222222]">
                                {c.complaintCode}
                              </td>
                              <td className="py-3 px-3 font-medium text-black min-w-[160px]">
                                {c.title}
                              </td>
                              <td className="py-3 px-3 text-[#222222] whitespace-nowrap">
                                {c.categoryName}
                              </td>
                              <td className="py-3 px-3 text-[#222222] whitespace-nowrap">
                                {c.hostelName || c.hostelBlock || '—'}
                              </td>
                              <td className="py-3 px-3 text-[#222222] whitespace-nowrap">
                                {c.floor}
                              </td>
                              <td className="py-3 px-3 text-[#222222] whitespace-nowrap">
                                {c.roomOrArea}
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <PriorityLabel priority={c.priority} />
                              </td>
                              <td className="py-3 px-3 text-[#666666] tabular-nums whitespace-nowrap">
                                {formatDateTime(c.assignedAtMs || c.createdAtMs)}
                              </td>
                              <td className="py-3 px-3 text-[#666666] tabular-nums whitespace-nowrap">
                                {formatDateTime(c.expectedResolutionAtMs)}
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <StatusLabel status={c.status} />
                              </td>
                              <td className="py-3 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {(c.status === 'Assigned' || c.status === 'Reopened') && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => handleStartWork(c)}
                                      className="px-2.5 py-1 text-xs font-semibold text-white bg-black rounded hover:bg-[#222222] disabled:opacity-60"
                                    >
                                      Start
                                    </button>
                                  )}
                                  {c.status === 'In Progress' && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => handleMarkResolved(c)}
                                      className="px-2.5 py-1 text-xs font-semibold text-white bg-black rounded hover:bg-[#222222] disabled:opacity-60"
                                    >
                                      Resolve
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setSelectedComplaint(c)}
                                    className="px-2.5 py-1 text-xs font-medium text-black bg-white border border-[#E5E5E5] rounded hover:border-black"
                                  >
                                    Details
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
          )}

          {activeTab === 'assigned' && (
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-black">Assigned Tasks</h2>
              {renderTaskList(
                assignedList,
                'No newly assigned tasks',
                'You have acknowledged all assigned tasks or have none pending.'
              )}
            </div>
          )}

          {activeTab === 'in_progress' && (
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-black">In-Progress Tasks</h2>
              {renderTaskList(
                inProgressList,
                'No tasks in progress',
                'Start an assigned task to track repairs and record progress updates.'
              )}
            </div>
          )}

          {activeTab === 'completed' && (
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-black">Completed Tasks</h2>
              {renderTaskList(
                completedList,
                'No completed tasks yet',
                'Tasks you mark as resolved will appear in your work history.'
              )}
            </div>
          )}

          {activeTab === 'notifications' && <NotificationsView notifications={notifications} />}

          {activeTab === 'profile' && (
            <div className="max-w-lg bg-white border border-[#E5E5E5] rounded-lg p-6 space-y-4">
              <h2 className="text-xl font-bold text-black">My Profile</h2>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between py-2 border-b border-[#E5E5E5]">
                  <span className="text-[#666666]">Employee ID</span>
                  <span className="font-mono font-medium text-black">
                    {myEmployeeProfile?.id || user.uid}
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-[#E5E5E5]">
                  <span className="text-[#666666]">Full Name</span>
                  <span className="font-medium text-black">
                    {myEmployeeProfile?.fullName || user.displayName}
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-[#E5E5E5]">
                  <span className="text-[#666666]">Email</span>
                  <span className="font-medium text-black">{userEmail}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-[#E5E5E5]">
                  <span className="text-[#666666]">Trade / Specialty</span>
                  <span className="font-medium text-black">
                    {myEmployeeProfile?.specialty || 'General Maintenance'}
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-[#E5E5E5] gap-4">
                  <span className="text-[#666666] shrink-0">Assigned Categories</span>
                  <span className="font-medium text-black text-right">
                    {myEmployeeProfile?.assignedCategories &&
                    myEmployeeProfile.assignedCategories.length > 0
                      ? myEmployeeProfile.assignedCategories.join(', ')
                      : myEmployeeProfile?.specialty || 'All Assigned Tasks'}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-[#666666]">Completed Tasks Recorded</span>
                  <span className="font-medium text-black tabular-nums">{stats.completed}</span>
                </div>
              </div>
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
