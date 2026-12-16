import React, { useMemo } from 'react';
import { Download } from 'lucide-react';
import {
  ComplaintRecord,
  EmergencyReport,
  EmployeeProfile,
  ExternalStaffVisit,
} from '../domain/types';
import { calculateAnalytics } from '../domain/workflow';
import { EmptyState } from './StatusUi';

export function AdminAnalytics({
  complaints,
  emergencies,
  employees,
  visits,
}: {
  complaints: ComplaintRecord[];
  emergencies: EmergencyReport[];
  employees: EmployeeProfile[];
  visits: ExternalStaffVisit[];
}) {
  const analytics = useMemo(
    () => calculateAnalytics(complaints, emergencies, employees, visits),
    [complaints, emergencies, employees, visits]
  );

  const maxCategoryCount = Math.max(1, ...analytics.byCategory.map((c) => c.count));
  const maxMonthCount = Math.max(
    1,
    ...analytics.monthlyTrends.map((m) => Math.max(m.submitted, m.resolved, m.overdue))
  );

  function handleExportCsv() {
    const headers = [
      'ComplaintCode',
      'Title',
      'Category',
      'Priority',
      'Status',
      'HostelName',
      'Floor',
      'RoomOrArea',
      'StudentName',
      'AssignedEmployee',
      'EscalationLevel',
      'CreatedAt',
      'ExpectedResolutionAt',
      'ResolvedAt',
    ];
    const rows = complaints.map((c) => [
      c.complaintCode,
      `"${c.title.replace(/"/g, '""')}"`,
      `"${c.categoryName.replace(/"/g, '""')}"`,
      c.priority,
      c.status,
      `"${(c.hostelName || c.hostelBlock || '').replace(/"/g, '""')}"`,
      `"${c.floor.replace(/"/g, '""')}"`,
      `"${c.roomOrArea.replace(/"/g, '""')}"`,
      `"${c.studentName.replace(/"/g, '""')}"`,
      `"${(c.assignedEmployeeName || '').replace(/"/g, '""')}"`,
      c.escalationLevel,
      new Date(c.createdAtMs).toISOString(),
      new Date(c.expectedResolutionAtMs).toISOString(),
      c.resolvedAtMs ? new Date(c.resolvedAtMs).toISOString() : '',
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hostelcare_report_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-black">Analytics &amp; Reports</h2>
          <p className="text-sm text-[#666666] mt-0.5">
            Live operational metrics calculated directly from verified database records.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={complaints.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Export CSV Report
        </button>
      </div>

      {/* Top Performance Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
          <div className="text-xs text-[#666666]">Total Recorded Complaints</div>
          <div className="text-2xl font-bold text-black mt-1 tabular-nums">
            {analytics.totalComplaints}
          </div>
        </div>
        <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
          <div className="text-xs text-[#666666]">Average Resolution Time</div>
          <div className="text-2xl font-bold text-black mt-1 tabular-nums">
            {analytics.averageResolutionHours !== null
              ? `${analytics.averageResolutionHours}h`
              : '—'}
          </div>
        </div>
        <div className="bg-white border border-black rounded-lg p-4">
          <div className="text-xs font-medium text-black">Currently Overdue</div>
          <div className="text-2xl font-bold text-black mt-1 tabular-nums">
            {analytics.overdueCount}
          </div>
        </div>
        <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
          <div className="text-xs text-[#666666]">Avg Emergency Ack Time</div>
          <div className="text-2xl font-bold text-black mt-1 tabular-nums">
            {analytics.emergencyMetrics.avgResponseMinutes !== null
              ? `${analytics.emergencyMetrics.avgResponseMinutes}m`
              : '—'}
          </div>
        </div>
      </div>

      {complaints.length === 0 && emergencies.length === 0 ? (
        <EmptyState
          title="No analytical records yet"
          description="Charts and performance reports populate automatically as students submit complaints and staff resolve tasks."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Complaints by Category */}
          <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-black">Complaints by Category</h3>
            {analytics.byCategory.length === 0 ? (
              <p className="text-sm text-[#666666]">No complaints recorded yet.</p>
            ) : (
              <div className="space-y-3">
                {analytics.byCategory.map((item) => {
                  const pct = Math.round((item.count / maxCategoryCount) * 100);
                  return (
                    <div key={item.category} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-black">{item.category}</span>
                        <span className="font-mono text-[#666666] tabular-nums">{item.count}</span>
                      </div>
                      <div className="h-2 bg-[#F5F5F5] border border-[#E5E5E5] rounded overflow-hidden">
                        <div
                          className="h-full bg-black transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Complaints by Status */}
          <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-black">Complaints by Status</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {analytics.byStatus.map((item) => (
                <div
                  key={item.status}
                  className="bg-[#F5F5F5] border border-[#E5E5E5] rounded-md p-3"
                >
                  <div className="text-xs text-[#666666]">{item.status}</div>
                  <div className="text-xl font-bold text-black mt-1 tabular-nums">
                    {item.count}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Monthly Complaint & Overdue Trends */}
          <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-black">
                Monthly Complaint &amp; Overdue Trends
              </h3>
              <div className="flex items-center gap-3 text-[11px] text-[#666666]">
                <span className="text-black font-medium">Submitted</span>
                <span>Resolved</span>
                <span className="underline">Overdue</span>
              </div>
            </div>
            {analytics.monthlyTrends.length === 0 ? (
              <p className="text-sm text-[#666666]">No monthly trend data yet.</p>
            ) : (
              <div className="space-y-3">
                {analytics.monthlyTrends.map((m) => (
                  <div key={m.month} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-black tabular-nums">{m.month}</span>
                      <span className="font-mono text-[#666666] tabular-nums">
                        {m.submitted} sub · {m.resolved} res · {m.overdue} overdue
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 h-2">
                      <div className="bg-[#F5F5F5] border border-[#E5E5E5] rounded overflow-hidden">
                        <div
                          className="h-full bg-black"
                          style={{ width: `${(m.submitted / maxMonthCount) * 100}%` }}
                        />
                      </div>
                      <div className="bg-[#F5F5F5] border border-[#E5E5E5] rounded overflow-hidden">
                        <div
                          className="h-full bg-[#555555]"
                          style={{ width: `${(m.resolved / maxMonthCount) * 100}%` }}
                        />
                      </div>
                      <div className="bg-[#F5F5F5] border border-[#E5E5E5] rounded overflow-hidden">
                        <div
                          className="h-full bg-[#999999]"
                          style={{ width: `${(m.overdue / maxMonthCount) * 100}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Emergency Response Performance */}
          <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-black">
              Emergency Response Performance
            </h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="bg-[#F5F5F5] border border-[#E5E5E5] rounded-md p-3">
                <div className="text-xs text-[#666666]">Total Reports</div>
                <div className="text-lg font-bold text-black tabular-nums mt-0.5">
                  {analytics.emergencyMetrics.total}
                </div>
              </div>
              <div className="bg-black text-white rounded-md p-3">
                <div className="text-xs text-[#D4D4D4]">Active Critical</div>
                <div className="text-lg font-bold text-white tabular-nums mt-0.5">
                  {analytics.emergencyMetrics.activeCritical}
                </div>
              </div>
              <div className="bg-white border border-black rounded-md p-3">
                <div className="text-xs text-black">Active High Priority</div>
                <div className="text-lg font-bold text-black tabular-nums mt-0.5">
                  {analytics.emergencyMetrics.activeHigh}
                </div>
              </div>
              <div className="bg-[#F5F5F5] border border-[#E5E5E5] rounded-md p-3">
                <div className="text-xs text-[#666666]">Unacknowledged</div>
                <div className="text-lg font-bold text-black tabular-nums mt-0.5">
                  {analytics.emergencyMetrics.unacknowledged}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Employee Workload & Resolution Performance */}
      <div className="bg-white border border-[#E5E5E5] rounded-lg overflow-x-auto">
        <div className="px-5 py-4 border-b border-[#E5E5E5]">
          <h3 className="text-sm font-semibold text-black">
            Employee Workload &amp; Resolution Performance
          </h3>
        </div>
        {analytics.employeePerformance.length === 0 ? (
          <div className="p-6 text-sm text-[#666666]">
            No maintenance employees added yet.
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E5E5] bg-[#F5F5F5] text-xs font-semibold text-[#666666]">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4 text-right">Active Assigned</th>
                <th className="py-3 px-4 text-right">Completed Tasks</th>
                <th className="py-3 px-4 text-right">Avg Resolution Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5E5] text-sm">
              {analytics.employeePerformance.map((emp) => (
                <tr key={emp.employeeId}>
                  <td className="py-3 px-4 font-medium text-black">{emp.employeeName}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#222222]">
                    {emp.assignedActive}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-black font-semibold">
                    {emp.completedTotal}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#222222]">
                    {emp.avgResolutionHours !== null ? `${emp.avgResolutionHours}h` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
