import { Chip } from '../ui';
import type { StudyToolStatus } from '../../lib/tools-types';

export function ToolStatusChip({ status }: { status: StudyToolStatus }) {
  const tone =
    status === 'ready'
      ? 'success'
      : status === 'failed'
        ? 'danger'
        : status === 'stale'
          ? 'warning'
          : status === 'queued'
            ? 'muted'
            : 'warning';
  const label = status === 'stale' ? 'Notes changed' : status.charAt(0).toUpperCase() + status.slice(1);
  return <Chip label={label} tone={tone} />;
}
