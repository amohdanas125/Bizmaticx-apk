'use client';

import { useState } from 'react';

export interface AuditItem {
  id: string;
  actorUserId: string | null;
  actorName: string | null;
  actorUsername: string | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeJson: unknown;
  afterJson: unknown;
  createdAt: string;
}

export function AuditLogsViewer({
  initialItems,
  initialTotalPages,
}: {
  initialItems: AuditItem[];
  initialTotalPages: number;
}) {
  const [items, setItems] = useState<AuditItem[]>(initialItems);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [entityType, setEntityType] = useState('');
  const [loading, setLoading] = useState(false);

  async function loadPage(nextPage: number, nextEntity = entityType) {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(nextPage), pageSize: '25' });
      if (nextEntity.trim()) params.set('entityType', nextEntity.trim());
      const res = await fetch(`/api/admin/audit-logs?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setItems(json.data);
        setPage(json.pagination.page);
        setTotalPages(json.pagination.totalPages);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <label htmlFor="entity-filter" className="text-xs font-medium text-slate-600">
          Entity Filter:
        </label>
        <select
          id="entity-filter"
          value={entityType}
          onChange={(e) => {
            const val = e.target.value;
            setEntityType(val);
            void loadPage(1, val);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none"
        >
          <option value="">All Entities</option>
          <option value="user">user</option>
          <option value="session">session</option>
          <option value="client">client</option>
          <option value="package">package</option>
          <option value="client_contract">client_contract</option>
          <option value="deliverable">deliverable</option>
          <option value="contract_request">contract_request</option>
          <option value="invoice">invoice</option>
          <option value="payment">payment</option>
          <option value="credit_note">credit_note</option>
          <option value="expense">expense</option>
          <option value="project">project</option>
          <option value="work_item">work_item</option>
          <option value="file">file</option>
          <option value="report">report</option>
          <option value="lead">lead</option>
          <option value="task">task</option>
          <option value="task_template">task_template</option>
          <option value="shoot">shoot</option>
          <option value="support_ticket">support_ticket</option>
          <option value="gateway_order">gateway_order</option>
          <option value="message_template">message_template</option>
          <option value="reminder_dispatch">reminder_dispatch</option>
          <option value="ad_snapshot">ad_snapshot</option>
          <option value="accounting_export">accounting_export</option>
          <option value="branch">branch</option>
          <option value="team">team</option>
          <option value="onboarding_invite">onboarding_invite</option>
          <option value="automation_rule">automation_rule</option>
        </select>
        {loading && <span className="text-xs text-slate-500">Refreshing...</span>}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {items.map((item) => (
                <tr key={item.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                    {new Date(item.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-medium text-slate-800">
                      {item.actorUsername ?? 'System / Unauthenticated'}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                    {item.action}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-600">
                    {item.entityType}:{item.entityId.slice(0, 8)}
                  </td>
                  <td className="max-w-md px-4 py-3 font-mono text-[11px] text-slate-600">
                    {item.afterJson ? JSON.stringify(item.afterJson) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => loadPage(page - 1)}
              className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => loadPage(page + 1)}
              className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
