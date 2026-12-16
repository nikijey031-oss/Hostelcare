import React, { useMemo, useState } from 'react';
import { AlertTriangle, LogOut, Search, UserPlus } from 'lucide-react';
import { ExternalStaffRecord, ExternalStaffVisit } from '../domain/types';
import {
  recordExternalStaffExit,
  registerExternalStaffEntry,
} from '../lib/hostelService';
import { EmptyState, formatDateTime, formatDurationHours } from './StatusUi';

export function AdminExternalStaff({
  adminUid,
  externalStaff,
  visits,
  onMessage,
}: {
  adminUid: string;
  externalStaff: ExternalStaffRecord[];
  visits: ExternalStaffVisit[];
  onMessage: (msg: { type: 'success' | 'error'; text: string }) => void;
}) {
  const [fullName, setFullName] = useState('');
  const [organization, setOrganization] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [purpose, setPurpose] = useState('');
  const [hostelArea, setHostelArea] = useState('');
  const [authorizedByStaff, setAuthorizedByStaff] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Active' | 'Completed'>('ALL');
  const [dateFilter, setDateFilter] = useState('');

  const activeInside = useMemo(
    () => visits.filter((v) => v.status === 'Active'),
    [visits]
  );

  const incompleteExitCount = useMemo(() => {
    const now = Date.now();
    const todayStr = new Date().toISOString().slice(0, 10);
    return activeInside.filter(
      (v) => v.entryDate < todayStr || now - v.entryTimeMs > 12 * 60 * 60 * 1000
    ).length;
  }, [activeInside]);

  const filteredVisits = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return visits.filter((v) => {
      if (statusFilter !== 'ALL' && v.status !== statusFilter) return false;
      if (dateFilter && v.entryDate !== dateFilter) return false;
      if (
        q &&
        !v.staffName.toLowerCase().includes(q) &&
        !v.organization.toLowerCase().includes(q) &&
        !v.hostelArea.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [visits, statusFilter, dateFilter, searchTerm]);

  async function handleRegisterEntry(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await registerExternalStaffEntry({
        existingStaff: externalStaff,
        existingVisits: visits,
        fullName: fullName.trim(),
        organization: organization.trim(),
        contactNumber: contactNumber.trim(),
        purpose: purpose.trim(),
        hostelArea: hostelArea.trim(),
        authorizedByStaff: authorizedByStaff.trim() || undefined,
        adminUid,
      });
      setFullName('');
      setOrganization('');
      setContactNumber('');
      setPurpose('');
      setHostelArea('');
      setAuthorizedByStaff('');
      onMessage({
        type: 'success',
        text: 'External staff entry registered and timestamped.',
      });
    } catch (err) {
      onMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to register external staff entry.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordExit(visit: ExternalStaffVisit) {
    try {
      await recordExternalStaffExit(visit.id, adminUid);
      onMessage({
        type: 'success',
        text: `Exit recorded for ${visit.staffName} (${visit.organization}).`,
      });
    } catch (err) {
      onMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to record exit.',
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-black">External Staff Management</h2>
          <p className="text-sm text-[#666666] mt-0.5">
            Digital entry and exit register for visiting contractors, vendors, and external technicians.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="bg-white border border-[#E5E5E5] rounded-md px-4 py-2 text-sm">
            <span className="text-[#666666]">Currently Inside: </span>
            <span className="font-bold text-black tabular-nums">{activeInside.length}</span>
          </div>
          {incompleteExitCount > 0 && (
            <div className="bg-black text-white rounded-md px-4 py-2 text-sm flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span className="tabular-nums font-semibold">
                {incompleteExitCount} Overdue / Incomplete Exit
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-[#E5E5E5] rounded-lg p-6 space-y-4">
          <h3 className="text-base font-semibold text-black flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-black" />
            Register External Staff Entry
          </h3>
          <form onSubmit={handleRegisterEntry} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-[#222222] mb-1">
                External Staff Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                placeholder="Visitor full name"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Organization / Company
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder="e.g. City Telecom"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Contact Number
                </label>
                <input
                  type="tel"
                  required
                  minLength={5}
                  maxLength={32}
                  value={contactNumber}
                  onChange={(e) => setContactNumber(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                  placeholder="+1 555 0199"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#222222] mb-1">
                Hostel Name / Declared Area
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={hostelArea}
                onChange={(e) => setHostelArea(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                placeholder="e.g. Boys Hostel Server Room"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#222222] mb-1">
                Purpose of Visit
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={300}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                placeholder="e.g. Fiber uplink switch inspection"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#222222] mb-1">
                Authorized Staff Member (Optional)
              </label>
              <input
                type="text"
                maxLength={120}
                value={authorizedByStaff}
                onChange={(e) => setAuthorizedByStaff(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
                placeholder="Warden / Supervisor name"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-black rounded-md hover:bg-[#222222] disabled:opacity-60 transition-colors"
            >
              {submitting ? 'Registering Entry...' : 'Log Entry'}
            </button>
          </form>
        </div>

        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 space-y-3">
            <h3 className="text-base font-semibold text-black">
              Currently Inside Hostel (Exit Pending)
            </h3>
            {activeInside.length === 0 ? (
              <p className="text-sm text-[#666666]">
                No external staff members are currently marked inside the hostel.
              </p>
            ) : (
              <div className="divide-y divide-[#E5E5E5]">
                {activeInside.map((v) => {
                  const isOverdueExit =
                    v.entryDate < new Date().toISOString().slice(0, 10) ||
                    Date.now() - v.entryTimeMs > 12 * 60 * 60 * 1000;
                  return (
                    <div
                      key={v.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-sm font-semibold text-black flex items-center gap-2">
                          <span>
                            {v.staffName} · <span className="text-[#666666]">{v.organization}</span>
                          </span>
                          {isOverdueExit && (
                            <span className="px-1.5 py-0.5 text-[11px] font-semibold bg-black text-white rounded">
                              Incomplete Exit
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#666666] mt-0.5">
                          {v.hostelArea} · {v.purpose} · {v.contactNumber}
                        </div>
                        <div className="text-xs text-[#666666] mt-0.5 tabular-nums">
                          Entered {formatDateTime(v.entryTimeMs)} · Elapsed{' '}
                          {formatDurationHours(v.entryTimeMs)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRecordExit(v)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-black rounded-md hover:bg-[#222222] whitespace-nowrap"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Record Exit
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Historical Visit Register */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-black">External Visit History</h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-[#666666] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search name, org, hostel..."
                className="pl-9 pr-3 py-1.5 text-sm bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
              />
            </div>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="px-3 py-1.5 text-sm bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
            />
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'ALL' | 'Active' | 'Completed')
              }
              className="px-3 py-1.5 text-sm bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-black"
            >
              <option value="ALL">All Visits</option>
              <option value="Active">Inside (Active)</option>
              <option value="Completed">Completed</option>
            </select>
          </div>
        </div>

        {filteredVisits.length === 0 ? (
          <EmptyState
            title="No external visit records"
            description="Registered external vendor entries and completed exits will be logged here."
          />
        ) : (
          <div className="bg-white border border-[#E5E5E5] rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E5E5] bg-[#F5F5F5] text-xs font-semibold text-[#666666]">
                  <th className="py-3 px-4">Visitor &amp; Organization</th>
                  <th className="py-3 px-4">Hostel / Declared Area &amp; Purpose</th>
                  <th className="py-3 px-4">Entry</th>
                  <th className="py-3 px-4">Exit</th>
                  <th className="py-3 px-4">Duration</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E5E5] text-sm">
                {filteredVisits.map((v) => (
                  <tr key={v.id}>
                    <td className="py-3 px-4">
                      <div className="font-medium text-black">{v.staffName}</div>
                      <div className="text-xs text-[#666666]">
                        {v.organization} · {v.contactNumber}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-[#222222]">{v.hostelArea}</div>
                      <div className="text-xs text-[#666666]">{v.purpose}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#666666] tabular-nums whitespace-nowrap">
                      {formatDateTime(v.entryTimeMs)}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#666666] tabular-nums whitespace-nowrap">
                      {v.exitTimeMs ? formatDateTime(v.exitTimeMs) : 'Not recorded'}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-[#222222] tabular-nums whitespace-nowrap">
                      {formatDurationHours(v.entryTimeMs, v.exitTimeMs)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {v.status === 'Active' ? (
                        <button
                          type="button"
                          onClick={() => handleRecordExit(v)}
                          className="px-2.5 py-1 text-xs font-semibold text-white bg-black rounded hover:bg-[#222222]"
                        >
                          Active · Mark Exit
                        </button>
                      ) : (
                        <span className="inline-flex px-2 py-0.5 text-xs font-medium rounded border border-[#E5E5E5] bg-[#F5F5F5] text-[#222222]">
                          Completed
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
