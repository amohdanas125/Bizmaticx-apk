import type { AuthContext } from '@/modules/identity-access/types';
import type { ClientSummary, ContractWithDeliverables } from './types';

export type {
  ClientStatus,
  ClientSummary,
  ContractApprovalStatus,
  ContractDisplayStatus,
  ContractLifecycleStatus,
  ContractRequestStatus,
  ContractRequestType,
  ContractWithDeliverables,
  DeliverablePeriod,
  DeliverableRecord,
  PackageDeliverableTemplate,
} from './types';

/** Public contract exposed by Module 2 (`clients-packages`) to downstream modules. */
export interface ClientsPackagesBoundary {
  listAssignedClientIds(userId: string): Promise<string[]>;
  getClientById(ctx: AuthContext, clientId: string): Promise<ClientSummary>;
  getContractById(ctx: AuthContext, contractId: string): Promise<ContractWithDeliverables>;
  getActiveContractForClient(
    ctx: AuthContext,
    clientId: string,
  ): Promise<ContractWithDeliverables | null>;
}
