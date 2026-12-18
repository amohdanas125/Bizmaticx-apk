export const ROLES = ['super_admin', 'admin_manager', 'employee', 'client'] as const;
export type Role = (typeof ROLES)[number];

export const USER_STATUSES = ['active', 'suspended'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface SafeUser {
  id: string;
  name: string;
  username: string;
  email: string | null;
  phone: string | null;
  role: Role;
  mustChangePassword: boolean;
  mfaEnabled: boolean;
  clientId: string | null;
  status: UserStatus;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export interface AuthContext {
  userId: string;
  username: string;
  name: string;
  role: Role;
  clientId: string | null;
  mustChangePassword: boolean;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  sessionId: string;
}

export interface AuditLogInput {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeJson?: unknown;
  afterJson?: unknown;
  metadataJson?: unknown;
}

export interface RequestMetadata {
  ipAddress?: string | null;
  userAgent?: string | null;
}
