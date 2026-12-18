import type { AuthContext } from '@/modules/identity-access/types';
import type {
  AgencyFinancialReport,
  ClientMonthlyReport,
  ClientProfitabilityRow,
  DateRangeFilter,
} from './types';

export type {
  AgencyFinancialReport,
  CashFlowSummary,
  ClientMonthlyReport,
  ClientProfitabilityRow,
  DateRangeFilter,
  ReportExportDataset,
  ReportExportFormat,
} from './types';

export interface DashboardsReportsBoundary {
  getAgencyFinancialReport(
    ctx: AuthContext,
    range?: Partial<DateRangeFilter>,
  ): Promise<AgencyFinancialReport>;
  getClientProfitabilityReport(
    ctx: AuthContext,
    range?: Partial<DateRangeFilter>,
  ): Promise<ClientProfitabilityRow[]>;
  getClientMonthlyReport(ctx: AuthContext, monthIso?: string): Promise<ClientMonthlyReport>;
}
