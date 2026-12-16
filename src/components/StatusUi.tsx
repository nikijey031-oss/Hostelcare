import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Image as ImageIcon,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ComplaintRecord,
  ComplaintStatus,
  EmergencyStatus,
  PriorityLevel,
  StatusHistoryEntry,
} from '../domain/types';
import { isComplaintOverdue } from '../domain/workflow';
import { fetchComplaintStatusHistory } from '../lib/hostelService';

export function formatDateTime(ms?: number): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDurationHours(startMs: number, endMs?: number): string {
  const end = endMs ?? Date.now();
  const diffMin = Math.max(0, Math.round((end - startMs) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function StatusLabel({ status }: { status: ComplaintStatus | EmergencyStatus }) {
  const styles: Record<string, string> = {
    Submitted: 'bg-white text-[#222222] border-[#E5E5E5]',
    Reported: 'bg-black text-white border-black',
    Acknowledged: 'bg-[#F5F5F5] text-black border-[#CCCCCC]',
    Assigned: 'bg-[#F5F5F5] text-black border-[#999999]',
    'In Progress': 'bg-[#222222] text-white border-[#222222]',
    Investigating: 'bg-[#222222] text-white border-[#222222]',
    Resolved: 'bg-white text-black border-black font-semibold',
    Closed: 'bg-[#F5F5F5] text-[#555555] border-[#E5E5E5]',
    Reopened: 'bg-white text-black border-black border-dashed font-semibold',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border whitespace-nowrap ${
        styles[status] || 'bg-white text-[#222222] border-[#E5E5E5]'
      }`}
    >
      {status}
    </span>
  );
}

export function PriorityLabel({ priority }: { priority: PriorityLevel }) {
  const styles: Record<PriorityLevel, string> = {
    CRITICAL: 'bg-black text-white border-black',
    HIGH: 'bg-[#222222] text-white border-[#222222]',
    MEDIUM: 'bg-[#F5F5F5] text-black border-[#CCCCCC]',
    LOW: 'bg-white text-[#666666] border-[#E5E5E5]',
  };

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded border whitespace-nowrap tabular-nums ${styles[priority]}`}
    >
      {priority === 'CRITICAL' && <ShieldAlert className="w-3 h-3" />}
      {priority}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="bg-white border border-[#E5E5E5] rounded-lg p-10 text-center">
      <div className="mx-auto w-10 h-10 rounded-md bg-[#F5F5F5] border border-[#E5E5E5] text-[#222222] flex items-center justify-center mb-3">
        <FileText className="w-5 h-5" />
      </div>
      <h3 className="text-base font-semibold text-black">{title}</h3>
      <p className="text-sm text-[#666666] mt-1 max-w-md mx-auto">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex items-center px-4 py-2 text-sm font-medium text-white bg-black rounded-md hover:bg-[#222222] transition-colors whitespace-nowrap shrink-0"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ComplaintTimelineModal({
  complaint,
  onClose,
}: {
  complaint: ComplaintRecord | null;
  onClose: () => void;
}) {
  const [history, setHistory] = useState<StatusHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!complaint) return;
    let active = true;
    setLoading(true);
    fetchComplaintStatusHistory(complaint.id)
      .then((entries) => {
        if (active) setHistory(entries);
      })
      .catch(() => {
        if (active) setHistory([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [complaint]);

  if (!complaint) return null;

  const overdue = isComplaintOverdue(complaint);
  const hostelDisplay = complaint.hostelName || complaint.hostelBlock || '—';

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white border border-[#E5E5E5] rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-[#E5E5E5] px-6 py-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono text-[#666666] tabular-nums">
              <span>{complaint.complaintCode}</span>
              <span aria-hidden="true">·</span>
              <span>{complaint.categoryName}</span>
            </div>
            <h3 className="text-lg font-semibold text-black truncate mt-0.5">
              {complaint.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close complaint details"
            className="p-2 text-[#666666] hover:text-black rounded-md hover:bg-[#F5F5F5] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <div className="flex flex-wrap items-center gap-3">
            <StatusLabel status={complaint.status} />
            <PriorityLabel priority={complaint.priority} />
            {overdue && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded bg-black text-white">
                <AlertTriangle className="w-3 h-3" />
                Overdue
              </span>
            )}
            {complaint.escalationLevel > 0 && (
              <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded bg-[#F5F5F5] text-black border border-black tabular-nums">
                Escalation Level {complaint.escalationLevel}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm bg-[#F5F5F5] border border-[#E5E5E5] rounded-lg p-4">
            <div>
              <div className="text-xs text-[#666666]">Hostel &amp; Location</div>
              <div className="font-medium text-black mt-0.5">
                {hostelDisplay} · Floor {complaint.floor} · {complaint.roomOrArea}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#666666]">Submitted By</div>
              <div className="font-medium text-black mt-0.5">{complaint.studentName}</div>
            </div>
            <div>
              <div className="text-xs text-[#666666]">Submitted At</div>
              <div className="font-medium text-black mt-0.5 tabular-nums">
                {formatDateTime(complaint.createdAtMs)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#666666]">Expected Resolution</div>
              <div className="font-medium text-black mt-0.5 tabular-nums">
                {formatDateTime(complaint.expectedResolutionAtMs)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#666666]">Assigned Technician</div>
              <div className="font-medium text-black mt-0.5 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-black" />
                <span>{complaint.assignedEmployeeName || 'Not yet assigned'}</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-[#666666]">Last Updated</div>
              <div className="font-medium text-black mt-0.5 tabular-nums">
                {formatDateTime(complaint.updatedAtMs)}
              </div>
            </div>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-[#666666] uppercase tracking-wider mb-1.5">
              Description
            </h4>
            <p className="text-sm text-[#222222] whitespace-pre-wrap leading-relaxed">
              {complaint.description}
            </p>
          </div>

          {complaint.imageUrl && (
            <div>
              <h4 className="text-xs font-semibold text-[#666666] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5" />
                Attached Evidence
              </h4>
              <img
                src={complaint.imageUrl}
                alt={`Evidence for ${complaint.complaintCode}`}
                referrerPolicy="no-referrer"
                className="max-h-64 rounded-md border border-[#E5E5E5] object-contain bg-[#F5F5F5]"
              />
            </div>
          )}

          {(complaint.adminRemarks || complaint.employeeRemarks) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {complaint.adminRemarks && (
                <div className="bg-[#F5F5F5] border border-[#E5E5E5] rounded-md p-3">
                  <div className="text-xs font-semibold text-[#222222]">Administrator Remarks</div>
                  <p className="text-sm text-[#222222] mt-1">{complaint.adminRemarks}</p>
                </div>
              )}
              {complaint.employeeRemarks && (
                <div className="bg-white border border-black rounded-md p-3">
                  <div className="text-xs font-semibold text-black">Maintenance Remarks</div>
                  <p className="text-sm text-[#222222] mt-1">{complaint.employeeRemarks}</p>
                </div>
              )}
            </div>
          )}

          <div>
            <h4 className="text-xs font-semibold text-[#666666] uppercase tracking-wider mb-3">
              Complaint Audit Timeline
            </h4>
            {loading ? (
              <div className="text-sm text-[#666666] py-3">Loading status history...</div>
            ) : history.length === 0 ? (
              <div className="text-sm text-[#666666] py-3">No status history entries recorded yet.</div>
            ) : (
              <div className="space-y-3 border-t border-[#E5E5E5] pt-3">
                {history.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start justify-between gap-4 pb-3 border-b border-[#F5F5F5] last:border-b-0"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {entry.newStatus === 'Resolved' || entry.newStatus === 'Closed' ? (
                        <CheckCircle2 className="w-4 h-4 text-black mt-0.5 shrink-0" />
                      ) : (
                        <Clock className="w-4 h-4 text-[#666666] mt-0.5 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-black">
                          {entry.previousStatus} → {entry.newStatus}
                        </div>
                        <div className="text-xs text-[#666666] mt-0.5">
                          {entry.performedByName} · {entry.performedByRole}
                        </div>
                        {entry.remarks && (
                          <p className="text-xs text-[#222222] mt-1">{entry.remarks}</p>
                        )}
                      </div>
                    </div>
                    <span className="text-xs text-[#666666] tabular-nums shrink-0">
                      {formatDateTime(entry.createdAtMs)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
