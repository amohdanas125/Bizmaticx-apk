export const TEAM_DEPARTMENTS = [
  'sales',
  'video_production',
  'design',
  'performance_ads',
  'accounts',
  'operations',
] as const;
export type TeamDepartment = (typeof TEAM_DEPARTMENTS)[number];

export interface BranchRecord {
  id: string;
  name: string;
  code: string;
  city: string;
  address: string | null;
  gstin: string | null;
  isHeadquarters: boolean;
  isActive: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface TeamRecord {
  id: string;
  branchId: string;
  branchName: string;
  name: string;
  department: TeamDepartment;
  leadUserId: string | null;
  leadUserName: string | null;
  isActive: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface BranchUserLinkView {
  id: string;
  branchId: string;
  branchName: string;
  teamId: string | null;
  teamName: string | null;
  userId: string;
  userName: string;
  userRole: string;
}

export interface BranchOverviewRow {
  branchId: string;
  name: string;
  code: string;
  city: string;
  isHeadquarters: boolean;
  isActive: boolean;
  staffCount: number;
  teamCount: number;
  clientsCount: number;
  leadsCount: number;
  billedPaise: number;
  collectedPaise: number;
}
