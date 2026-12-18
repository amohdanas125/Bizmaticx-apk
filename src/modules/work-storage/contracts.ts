import type { AuthContext } from '@/modules/identity-access/types';

export type {
  ClientFileRecord,
  ClientWorkPortalView,
  FileFolder,
  FileVisibility,
  ProjectRecord,
  ProjectStatus,
  WorkCommentRecord,
  WorkCommentType,
  WorkContentType,
  WorkItemRecord,
  WorkStage,
} from './types';

export interface WorkSummaryMetrics {
  activeProjectsCount: number;
  pendingClientReviewCount: number;
  inProgressWorkItemsCount: number;
  deliveredThisMonthCount: number;
}

/** Public contract exposed by Module 5 (`work-storage`) to downstream modules (Module 6). */
export interface WorkStorageBoundary {
  getWorkSummary(ctx: AuthContext): Promise<WorkSummaryMetrics>;
}
