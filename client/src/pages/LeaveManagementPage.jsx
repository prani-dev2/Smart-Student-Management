import { useCallback, useMemo, useState } from 'react';
import PageHeader from '../components/PageHeader';
import StatCard from '../components/ui/StatCard';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import Field from '../components/ui/Field';
import Modal from '../components/ui/Modal';
import { controlClasses } from '../components/ui/controlClasses';
import { Card, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Table, TBody, Td, Th, THead, Tr, TableEmpty } from '../components/ui/Table';
import EmptyState from '../components/ui/EmptyState';
import LoadingState from '../components/feedback/LoadingState';
import ErrorState from '../components/feedback/ErrorState';
import useApi from '../hooks/useApi';
import { useToast } from '../context/toastStore';
import { fetchAllLeaveApplications, reviewLeaveApplication } from '../api/features.api';
import { formatDate, formatShortDate } from '../lib/format';
import { cn } from '../lib/cn';
import {
  CheckIcon,
  ClockIcon,
  FileTextIcon,
  RefreshIcon,
  WarningIcon,
} from '../components/icons';

const LEAVE_TYPES = {
  medical: 'Medical',
  personal: 'Personal',
  emergency: 'Emergency',
  other: 'Other',
};

const STATUS = {
  pending: { label: 'Pending', variant: 'warning' },
  approved: { label: 'Approved', variant: 'success' },
  rejected: { label: 'Rejected', variant: 'danger' },
  cancelled: { label: 'Cancelled', variant: 'neutral' },
};

function StatusBadge({ status }) {
  const entry = STATUS[status] || STATUS.pending;
  return (
    <Badge variant={entry.variant} size="sm" dot>
      {entry.label}
    </Badge>
  );
}

/** Leave applications across the department, reviewed by the admin office. */
export default function LeaveManagementPage() {
  const load = useCallback(() => fetchAllLeaveApplications(), []);
  const { data, loading, error, reload } = useApi(load);
  const { success, error: toastError } = useToast();

  const [filters, setFilters] = useState({ status: '', q: '' });
  const [selected, setSelected] = useState(null);
  const [remarks, setRemarks] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [busy, setBusy] = useState(false);

  const applications = data?.data?.applications || [];
  const summary = data?.data?.summary || {
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    cancelled: 0,
  };

  const visible = useMemo(() => {
    const term = filters.q.trim().toLowerCase();
    return applications.filter((row) => {
      if (filters.status && row.status !== filters.status) return false;
      if (!term) return true;
      return (
        row.applicationId.toLowerCase().includes(term) ||
        (row.student?.name || '').toLowerCase().includes(term) ||
        (row.student?.rollNumber || '').toLowerCase().includes(term) ||
        row.reason.toLowerCase().includes(term) ||
        (LEAVE_TYPES[row.leaveType] || '').toLowerCase().includes(term)
      );
    });
  }, [applications, filters]);

  const filtersActive = Object.values(filters).some(Boolean);

  const openApplication = (row) => {
    setSelected(row);
    setRemarks('');
    setReviewError('');
  };

  const closeApplication = () => {
    if (busy) return;
    setSelected(null);
    setRemarks('');
    setReviewError('');
  };

  const review = async (status) => {
    if (!selected) return;

    if (status === 'rejected' && remarks.trim().length < 5) {
      setReviewError('Give a remark when you reject an application');
      return;
    }

    setBusy(true);
    setReviewError('');

    try {
      const response = await reviewLeaveApplication(selected.id, {
        status,
        remarks: remarks.trim(),
      });
      success(response.message || `Application ${status}.`);
      setSelected(null);
      setRemarks('');
      reload();
    } catch (reviewFailure) {
      toastError(reviewFailure.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Administration · Leave"
        title="Leave management"
        description="Review leave applications from students and keep the record complete."
        actions={
          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshIcon size={15} />}
            onClick={reload}
          >
            Refresh
          </Button>
        }
      />

      {loading && (
        <Card>
          <LoadingState rows={6} />
        </Card>
      )}

      {error && (
        <Card>
          <ErrorState message={error} onRetry={reload} />
        </Card>
      )}

      {!loading && !error && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total applications"
              value={summary.total}
              hint={`${summary.cancelled} cancelled`}
              icon={<FileTextIcon size={16} />}
              tone="navy"
            />
            <StatCard
              label="Pending review"
              value={summary.pending}
              hint="waiting for your action"
              icon={<ClockIcon size={16} />}
              tone={summary.pending > 0 ? 'warning' : 'success'}
            />
            <StatCard
              label="Approved"
              value={summary.approved}
              hint="accepted by the office"
              icon={<CheckIcon size={16} />}
              tone="success"
            />
            <StatCard
              label="Rejected"
              value={summary.rejected}
              hint="with remarks"
              icon={<WarningIcon size={16} />}
              tone={summary.rejected > 0 ? 'danger' : 'brand'}
            />
          </div>

          <Card>
            <CardHeader
              action={
                <Badge variant="neutral" size="sm">
                  {visible.length} of {applications.length}
                </Badge>
              }
            >
              <CardTitle>Applications</CardTitle>
              <CardDescription>Newest request first</CardDescription>
            </CardHeader>

            <div className="grid gap-3 border-b border-line/80 px-5 py-4 sm:grid-cols-2 xl:grid-cols-4">
              <Input
                label="Search"
                placeholder="Application ID, student, roll number or reason"
                value={filters.q}
                onChange={(event) => setFilters({ ...filters, q: event.target.value })}
                wrapperClassName="sm:col-span-2"
              />
              <Select
                label="Status"
                placeholder="All statuses"
                options={Object.entries(STATUS).map(([value, entry]) => ({
                  value,
                  label: entry.label,
                }))}
                value={filters.status}
                onChange={(event) => setFilters({ ...filters, status: event.target.value })}
              />
              <div className="flex items-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setFilters({ status: '', q: '' })}
                  disabled={!filtersActive}
                >
                  Reset filters
                </Button>
              </div>
            </div>

            {applications.length === 0 ? (
              <EmptyState
                icon={<FileTextIcon />}
                title="No leave applications yet"
                description="Student requests appear here as soon as they are submitted."
              />
            ) : (
              <Table>
                <THead>
                  <Tr>
                    <Th>Application ID</Th>
                    <Th>Student</Th>
                    <Th>Leave dates</Th>
                    <Th align="center">Days</Th>
                    <Th>Type</Th>
                    <Th>Status</Th>
                    <Th>Remarks</Th>
                    <Th align="right">Actions</Th>
                  </Tr>
                </THead>
                <TBody>
                  {visible.length === 0 && (
                    <TableEmpty colSpan={8}>No application matches these filters.</TableEmpty>
                  )}
                  {visible.map((row) => (
                    <Tr key={row.id}>
                      <Td>
                        <span className="font-mono text-xs font-semibold text-navy-900">
                          {row.applicationId}
                        </span>
                      </Td>
                      <Td>
                        <p className="font-medium text-navy-900">
                          {row.student?.name || 'Unknown student'}
                        </p>
                        <p className="text-xs text-muted">
                          {row.student?.rollNumber || '—'}
                          {row.student?.section ? ` · Section ${row.student.section}` : ''}
                        </p>
                      </Td>
                      <Td className="tabular">
                        {formatShortDate(row.startDate)} – {formatShortDate(row.endDate)}
                      </Td>
                      <Td align="center" className="tabular">
                        {row.days}
                      </Td>
                      <Td>{LEAVE_TYPES[row.leaveType] || row.leaveType}</Td>
                      <Td>
                        <StatusBadge status={row.status} />
                      </Td>
                      <Td className="max-w-[220px] truncate text-xs text-muted">
                        {row.remarks || '—'}
                      </Td>
                      <Td align="right">
                        <Button variant="ghost" size="sm" onClick={() => openApplication(row)}>
                          {row.status === 'pending' ? 'Review' : 'View'}
                        </Button>
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            )}

            {summary.pending > 0 && (
              <p className="border-t border-line px-5 py-3 text-xs text-muted">
                Pending applications stay open until you approve or reject them.
              </p>
            )}
          </Card>
        </>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={closeApplication}
        title={selected ? `Application ${selected.applicationId}` : ''}
        description={
          selected
            ? `${selected.student?.name || 'Student'} · ${
                LEAVE_TYPES[selected.leaveType] || selected.leaveType
              } leave · ${selected.days} day${selected.days === 1 ? '' : 's'}`
            : ''
        }
        size="lg"
        footer={
          <>
            {selected?.status === 'pending' && (
              <>
                <Button
                  variant="danger"
                  onClick={() => review('rejected')}
                  disabled={busy}
                >
                  Reject application
                </Button>
                <Button onClick={() => review('approved')} loading={busy}>
                  Approve application
                </Button>
              </>
            )}
            <Button variant="ghost" onClick={closeApplication} disabled={busy}>
              Close
            </Button>
          </>
        }
      >
        {selected && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={selected.status} />
              <Badge variant="neutral" size="sm">
                Submitted {formatDate(selected.submittedAt)}
              </Badge>
              {selected.isSample && (
                <Badge variant="warning" size="sm">
                  Sample record
                </Badge>
              )}
            </div>

            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {[
                { label: 'Student', value: selected.student?.name || 'Unknown student' },
                {
                  label: 'Roll number',
                  value: selected.student
                    ? `${selected.student.rollNumber} · Section ${selected.student.section}`
                    : '—',
                },
                { label: 'Leave type', value: LEAVE_TYPES[selected.leaveType] || selected.leaveType },
                { label: 'Number of days', value: `${selected.days} day${selected.days === 1 ? '' : 's'}` },
                { label: 'From', value: formatDate(selected.startDate) },
                { label: 'To', value: formatDate(selected.endDate) },
                {
                  label: 'Supporting document',
                  value: selected.document
                    ? `${selected.document.name} (${selected.document.size} bytes)`
                    : 'Not attached',
                },
                {
                  label: 'Reviewed by',
                  value: selected.reviewedByName || 'Not reviewed yet',
                },
              ].map((row) => (
                <div key={row.label}>
                  <dt className="eyebrow">{row.label}</dt>
                  <dd className="mt-0.5 text-sm text-navy-900">{row.value}</dd>
                </div>
              ))}
            </dl>

            <div className="rounded-md border border-line bg-canvas/50 px-4 py-3">
              <p className="eyebrow">Reason</p>
              <p className="mt-1 whitespace-pre-line text-sm text-navy-900">{selected.reason}</p>
            </div>

            {selected.status === 'pending' ? (
              <Field
                label="Review remark"
                error={reviewError}
                hint="Required when you reject an application. Optional for approval."
              >
                <textarea
                  rows={3}
                  value={remarks}
                  maxLength={1000}
                  disabled={busy}
                  onChange={(event) => {
                    setRemarks(event.target.value);
                    setReviewError('');
                  }}
                  placeholder="Add a remark for the student."
                  className={cn(controlClasses(Boolean(reviewError)), 'resize-y')}
                />
              </Field>
            ) : (
              <div className="rounded-md border border-line px-4 py-3">
                <p className="eyebrow">Office remarks</p>
                <p className="mt-1 text-sm text-navy-900">
                  {selected.remarks || 'No remark has been added yet.'}
                </p>
              </div>
            )}

            {selected.timeline.length > 0 && (
              <div>
                <p className="eyebrow">History</p>
                <ol className="mt-2 space-y-3">
                  {selected.timeline.map((item, index) => (
                    <li key={`${item.action}-${index}`} className="flex gap-3">
                      <span className="relative mt-1 flex h-2.5 w-2.5 shrink-0 rounded-full bg-brand-500 ring-4 ring-brand-50" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium capitalize text-navy-900">
                          {item.action}
                          {item.byName ? ` · ${item.byName}` : ''}
                        </p>
                        <p className="text-xs text-muted">
                          {formatDate(item.at)}
                          {item.note ? ` · ${item.note}` : ''}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
