export interface OrgMembership {
  organization_id: string;
  organization_name: string;
  organization_slug: string;
  role: "company_admin";
  status: "active" | "revoked";
}

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string;
  isPlatformAdmin: boolean;
  memberships: OrgMembership[];
}

export class AuthorizationError extends Error {
  status: number;
  constructor(message: string, status: 401 | 403) {
    super(message);
    this.status = status;
  }
}

export function canAccessOrganization(
  ctx: AuthContext,
  organizationId: string
): boolean {
  if (ctx.isPlatformAdmin) return true;
  return ctx.memberships.some(
    (m) => m.organization_id === organizationId && m.status === "active"
  );
}
