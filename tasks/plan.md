# Implementation Plan: Module 13 (`multi-branch-teams`)

1. Schema (`src/db/schema/multi-branch-teams.ts`) + Drizzle migration `0012_*.sql`: `branches`, `teams`, `branch_user_assignments`, `branch_client_links`, `branch_lead_links`.
2. Update `listAssignedClientIds` in `src/modules/clients-packages/service.ts` so `admin_manager` users assigned to a branch cleanly inherit `branch_client_links` for that branch (keeping `employee` strictly on `user_client_assignments` and preserving zero regression for non-branch Managers).
3. Update `crm-leads/service.ts` (`listLeads`, `assertLeadAccess`) so `admin_manager` users assigned to a branch ALSO see `branch_lead_links` for their branch!
4. Implement `src/modules/multi-branch-teams/` (`types.ts`, `validators.ts`, `service.ts`) + routes under `src/app/api/branches/*` & `src/app/api/teams/*` + `/admin/branches` UI.
5. Verify with real PGlite PostgreSQL tests (`tests/integration/multi-branch-teams/service.test.ts`).
