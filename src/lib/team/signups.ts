import type { User } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  AccountError,
  addOrganizationMember,
  assertPasswordStrength,
  findProfileByEmail,
  isPendingSignup,
  PENDING_SIGNUP,
} from "@/lib/team/accounts";

/**
 * Accounts people create themselves on the login page.
 *
 * A new one is marked as waiting in the auth user's app_metadata, which only
 * the service role can write. It cannot sign in until a Colorbenz admin
 * approves it into a company. Callers MUST authorize the admin actions first.
 */

export interface SignupRequest {
  id: string;
  email: string;
  fullName: string;
  companyName: string;
  createdAt: string;
}

const PAGE_SIZE = 1000;

export async function createSignup(params: {
  email: string;
  fullName: string;
  companyName: string;
  password: string;
}) {
  assertPasswordStrength(params.password);
  const taken = new AccountError(
    "An account already exists for this email. Sign in instead.",
    409
  );
  if (await findProfileByEmail(params.email)) throw taken;

  const { error } = await createSupabaseAdminClient().auth.admin.createUser({
    email: params.email,
    password: params.password,
    email_confirm: true,
    user_metadata: { full_name: params.fullName },
    app_metadata: {
      account_request: PENDING_SIGNUP,
      requested_company: params.companyName,
    },
  });
  if (error) {
    if (/already|registered|exists/i.test(error.message)) throw taken;
    throw new AccountError(error.message, 400);
  }
}

export async function listSignups(): Promise<SignupRequest[]> {
  const admin = createSupabaseAdminClient();
  const waiting: User[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    if (error) throw new AccountError(error.message, 503);
    waiting.push(...data.users.filter(isPendingSignup));
    if (data.users.length < PAGE_SIZE) break;
  }
  return waiting
    .map((user) => ({
      id: user.id,
      email: user.email ?? "",
      fullName: String(user.user_metadata?.full_name ?? ""),
      companyName: String(user.app_metadata?.requested_company ?? ""),
      createdAt: user.created_at,
    }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

async function loadPendingSignup(userId: string): Promise<User> {
  const { data, error } = await createSupabaseAdminClient().auth.admin.getUserById(userId);
  if (error || !data.user || !isPendingSignup(data.user)) {
    throw new AccountError("This request was already handled. Refresh the list.", 409);
  }
  return data.user;
}

async function createCompany(name: string): Promise<string> {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 50)
    .replace(/^-+|-+$/g, "");
  const suffix = () => crypto.randomUUID().slice(0, 6);
  const slugs = [
    ...(base.length >= 3 ? [base] : []),
    `${base || "company"}-${suffix()}`,
  ];
  for (const slug of slugs) {
    const { data, error } = await createSupabaseAdminClient()
      .from("organizations")
      .insert({ name, slug })
      .select("id")
      .single();
    if (data) return data.id;
    if (error?.code !== "23505") throw new AccountError(error?.message ?? "Failed.", 400);
  }
  throw new AccountError("Could not create this company. Try another name.", 409);
}

export async function approveSignup(params: {
  userId: string;
  approvedBy: string;
  organizationId?: string;
  newCompanyName?: string;
}): Promise<{ email: string; organizationId: string; companyName: string }> {
  const admin = createSupabaseAdminClient();
  const user = await loadPendingSignup(params.userId);
  const email = (user.email ?? "").toLowerCase();

  const organizationId =
    params.organizationId ?? (await createCompany(params.newCompanyName ?? ""));
  const { data: org } = await admin
    .from("organizations")
    .select("id, name")
    .eq("id", organizationId)
    .maybeSingle();
  if (!org) throw new AccountError("Company not found.", 404);

  // Access first, unlock last: if a step fails, the request stays in the list.
  await addOrganizationMember({
    organizationId,
    userId: user.id,
    invitedBy: params.approvedBy,
  });
  const { error } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: { account_request: "approved" },
  });
  if (error) throw new AccountError(error.message, 400);

  // Close any pending invitation to the same company.
  await admin
    .from("company_admin_invitations")
    .update({ status: "accepted", accepted_at: new Date().toISOString() })
    .eq("organization_id", organizationId)
    .eq("email", email)
    .eq("status", "pending");

  return { email, organizationId, companyName: org.name };
}

/** Deletes the waiting account, so the person can sign up again later. */
export async function declineSignup(userId: string) {
  const user = await loadPendingSignup(userId);
  const { error } = await createSupabaseAdminClient().auth.admin.deleteUser(user.id);
  if (error) throw new AccountError(error.message, 400);
}
