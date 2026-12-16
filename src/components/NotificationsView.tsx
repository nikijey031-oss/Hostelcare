import React, { useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { NotificationRecord } from '../domain/types';
import { markAllNotificationsRead, markNotificationRead } from '../lib/hostelService';
import { EmptyState, formatDateTime } from './StatusUi';

export function NotificationsView({ notifications }: { notifications: NotificationRecord[] }) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [busy, setBusy] = useState(false);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const visible = filter === 'unread' ? notifications.filter((n) => !n.isRead) : notifications;

  async function handleMarkAll() {
    setBusy(true);
    try {
      await markAllNotificationsRead(notifications);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-black">Notifications</h2>
          <p className="text-sm text-[#666666] mt-0.5 tabular-nums">
            {unreadCount} unread · {notifications.length} total alerts
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#F5F5F5] border border-[#E5E5E5] rounded-md">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                filter === 'all' ? 'bg-black text-white' : 'text-[#666666] hover:text-black'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                filter === 'unread' ? 'bg-black text-white' : 'text-[#666666] hover:text-black'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAll}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-black bg-white border border-[#E5E5E5] rounded-md hover:bg-[#F5F5F5] transition-colors whitespace-nowrap shrink-0"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          title="No notifications"
          description={
            filter === 'unread'
              ? 'You have read all incoming workflow alerts.'
              : 'Status updates, assignments, and emergency notifications will appear here in real time.'
          }
        />
      ) : (
        <div className="bg-white border border-[#E5E5E5] rounded-lg divide-y divide-[#E5E5E5]">
          {visible.map((item) => (
            <div
              key={item.id}
              className={`p-4 flex items-start justify-between gap-4 transition-colors ${
                item.isRead ? 'bg-white' : 'bg-[#F5F5F5]'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 border ${
                    item.type === 'emergency'
                      ? 'bg-black text-white border-black'
                      : item.type === 'escalation'
                      ? 'bg-[#222222] text-white border-[#222222]'
                      : 'bg-white text-black border-[#E5E5E5]'
                  }`}
                >
                  <Bell className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-[#666666]">
                    <span className="capitalize">{item.type}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatDateTime(item.createdAtMs)}</span>
                    {!item.isRead && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-black">Unread</span>
                      </>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-black mt-0.5">{item.title}</div>
                  <p className="text-sm text-[#555555] mt-0.5">{item.message}</p>
                </div>
              </div>

              {!item.isRead && (
                <button
                  type="button"
                  onClick={() => markNotificationRead(item.id)}
                  className="px-3 py-1.5 text-xs font-medium text-black bg-white border border-[#E5E5E5] hover:bg-[#F5F5F5] rounded transition-colors whitespace-nowrap shrink-0"
                >
                  Mark read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
