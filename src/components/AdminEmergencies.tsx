import React, { useMemo, useState } from 'react';
import { Eye, ShieldAlert } from 'lucide-react';
import { EmergencyReport, EmergencyStatus } from '../domain/types';
import { calculateAnalytics } from '../domain/workflow';
import {
  adminUpdateEmergencyReport,
  logSensitiveRecordAccess,
} from '../lib/hostelService';
import { EmptyState, formatDateTime, PriorityLabel, StatusLabel } from './StatusUi';

export function AdminEmergencies({
  adminUid,
  adminName,
  emergencies,
  onMessage,
}: {
  adminUid: string;
  adminName: string;
  emergencies: EmergencyReport[];
  onMessage: (msg: { type: 'success' | 'error'; text: string }) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [personnel, setPersonnel] = useState('');
  const [notes, setNotes] = useState('');
  const [updating, setUpdating] = useState(false);

  const metrics = useMemo(
    () => calculateAnalytics([], emergencies, [], []).emergencyMetrics,
    [emergencies]
  );

  const investigatingCount = emergencies.filter(
    (e) => e.status === 'Acknowledged' || e.status === 'Investigating'
  ).length;
  const resolvedCount = emergencies.filter(
    (e) => e.status === 'Resolved' || e.status === 'Closed'
  ).length;

  const selected = emergencies.find((e) => e.id === selectedId) || null;

  async function handleInspect(report: EmergencyReport) {
    setSelectedId(report.id);
    setPersonnel(report.assignedPersonnelName || '');
    setNotes(report.resolutionNotes || '');
    try {
      await logSensitiveRecordAccess({
        actorUid: adminUid,
        actorName: adminName,
        actorRole: 'admin',
        targetCollection: 'emergencies',
        targetId: report.id,
        details: `Administrator opened emergency record ${report.emergencyCode} (confidential=${report.isConfidential})`,
      });
    } catch {
      // Non-blocking audit log
    }
  }

  async function handleStatusUpdate(nextStatus: EmergencyStatus) {
    if (!selected) return;
    setUpdating(true);
    try {
      await adminUpdateEmergencyReport({
        report: selected,
        status: nextStatus,
        assignedPersonnelName: personnel.trim() || undefined,
        resolutionNotes: notes.trim() || undefined,
        adminUid,
        adminName,
      });
      onMessage({
        type: 'success',
        text: `Emergency ${selected.emergencyCode} updated to ${nextStatus}.`,
      });
    } catch (err) {
      onMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update emergency report.',
      });
    } finally {
      setUpdating(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-black">Emergency Management</h2>
        <p className="text-sm text-[#666666] mt-0.5">
          Restricted administrative command desk for urgent hazards and confidential sensitive reports.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-black text-white rounded-lg p-4">
          <div className="text-xs font-medium text-[#D4D4D4]">Active Critical</div>
          <div className="text-2xl font-bold text-white mt-1 tabular-nums">
            {metrics.activeCritical}
          </div>
        </div>
        <div className="bg-white border border-black rounded-lg p-4">
          <div className="text-xs font-medium text-black">High Priority</div>
          <div className="text-2xl font-bold text-black mt-1 tabular-nums">
            {metrics.activeHigh}
          </div>
        </div>
        <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
          <div className="text-xs text-[#666666]">Unacknowledged</div>
          <div className="text-2xl font-bold text-black mt-1 tabular-nums">
            {metrics.unacknowledged}
          </div>
        </div>
        <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
          <div className="text-xs text-[#666666]">Investigating</div>
          <div className="text-2xl font-bold text-black mt-1 tabular-nums">
            {investigatingCount}
          </div>
        </div>
        <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
          <div className="text-xs text-[#666666]">Resolved</div>
          <div className="text-2xl font-bold text-black mt-1 tabular-nums">
            {resolvedCount}
          </div>
        </div>
        <div className="bg-white border border-[#E5E5E5] rounded-lg p-4">
          <div className="text-xs text-[#666666]">Avg Response</div>
          <div className="text-2xl font-bold text-black mt-1 tabular-nums">
            {metrics.avgResponseMinutes !== null ? `${metrics.avgResponseMinutes}m` : '—'}
          </div>
        </div>
      </div>

      {emergencies.length === 0 ? (
        <EmptyState
          title="No emergency alerts reported"
          description="Urgent safety, fire, electrical hazard, and confidential reports submitted by students will appear here immediately."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-[#E5E5E5] rounded-lg divide-y divide-[#E5E5E5]">
            {emergencies.map((emg) => {
              const isSelected = emg.id === selectedId;
              const isCritical =
                emg.priority === 'CRITICAL' &&
                emg.status !== 'Closed' &&
                emg.status !== 'Resolved';
              return (
                <div
                  key={emg.id}
                  className={`p-4 space-y-2 ${isSelected ? 'bg-[#F5F5F5]' : 'bg-white'}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-[#666666]">
                      <span className="font-mono tabular-nums">{emg.emergencyCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{emg.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{emg.reporterLabel}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <PriorityLabel priority={emg.priority} />
                      <StatusLabel status={emg.status} />
                    </div>
                  </div>

                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-black flex items-center gap-1.5">
                        {isCritical && <ShieldAlert className="w-4 h-4 text-black shrink-0" />}
                        <span>{emg.title}</span>
                      </div>
                      <div className="text-xs text-[#666666] mt-0.5 tabular-nums">
                        {emg.location} · Reported {formatDateTime(emg.createdAtMs)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleInspect(emg)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-black bg-white border border-[#E5E5E5] rounded-md hover:border-black shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Inspect
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-5 bg-white border border-[#E5E5E5] rounded-lg p-5">
            {!selected ? (
              <div className="text-sm text-[#666666] py-8 text-center">
                Select an emergency alert to view confidential details, assign response personnel, and update status. Accessing any record is logged in the audit trail.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-[#666666]">{selected.emergencyCode}</span>
                  <div className="flex items-center gap-2">
                    <PriorityLabel priority={selected.priority} />
                    <StatusLabel status={selected.status} />
                  </div>
                </div>
                <h3 className="text-base font-bold text-black">{selected.title}</h3>
                <div className="text-xs text-[#666666] space-y-1">
                  <div>Reporter: {selected.reporterLabel}</div>
                  <div>Location: {selected.location}</div>
                  <div>Category: {selected.category}</div>
                </div>
                <p className="text-sm text-[#222222] bg-[#F5F5F5] border border-[#E5E5E5] rounded-md p-3 whitespace-pre-wrap">
                  {selected.description}
                </p>

                {selected.imageUrl && (
                  <img
                    src={selected.imageUrl}
                    alt={`Emergency ${selected.emergencyCode}`}
                    referrerPolicy="no-referrer"
                    className="max-h-48 rounded-md border border-[#E5E5E5] object-contain"
                  />
                )}

                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Assigned Response Personnel
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={personnel}
                    onChange={(e) => setPersonnel(e.target.value)}
                    placeholder="e.g. Campus Security Lead / Chief Warden"
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Investigation / Resolution Notes
                  </label>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Record actions taken and resolution verification..."
                    className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  {selected.status === 'Reported' && (
                    <button
                      type="button"
                      disabled={updating}
                      onClick={() => handleStatusUpdate('Acknowledged')}
                      className="px-3 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222]"
                    >
                      Acknowledge
                    </button>
                  )}
                  {(selected.status === 'Reported' || selected.status === 'Acknowledged') && (
                    <button
                      type="button"
                      disabled={updating}
                      onClick={() => handleStatusUpdate('Investigating')}
                      className="px-3 py-2 text-xs font-semibold text-white bg-[#222222] rounded-md hover:bg-black"
                    >
                      Mark Investigating
                    </button>
                  )}
                  {selected.status !== 'Resolved' && selected.status !== 'Closed' && (
                    <button
                      type="button"
                      disabled={updating}
                      onClick={() => handleStatusUpdate('Resolved')}
                      className="px-3 py-2 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222]"
                    >
                      Mark Resolved
                    </button>
                  )}
                  {selected.status === 'Resolved' && (
                    <button
                      type="button"
                      disabled={updating}
                      onClick={() => handleStatusUpdate('Closed')}
                      className="px-3 py-2 text-xs font-semibold text-black bg-white border border-black rounded-md hover:bg-[#F5F5F5]"
                    >
                      Close Report
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
