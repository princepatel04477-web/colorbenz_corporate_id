import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Account helpers that use the service-role admin API.
 *
 * Public sign-up is disabled on the Colorbenz self-hosted Supabase, so every
 * account is created server-side, already email-confirmed: staff and company
 * admins here, people who sign up themselves in signups.ts. Callers MUST
 * authorize the actor first.
 */

export interface ProfileRow {
  id: string;
  email: string;
  full_name: string;
  is_platform_admin: boolean;
}

export class AccountError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const MIN_PASSWORD_LENGTH = 8;

/** app_metadata.account_request of a sign-up no admin has approved yet. */
export const PENDING_SIGNUP = "pending";

export function isPendingSignup(user: Pick<User, "app_metadata">): boolean {
  return user.app_metadata?.account_request === PENDING_SIGNUP;
}

export async function isPendingSignupId(userId: string): Promise<boolean> {
  const { data, error } = await createSupabaseAdminClient().auth.admin.getUserById(userId);
  if (error || !data.user) {
    throw new AccountError("Could not check this account. Try again.", 503);
  }
  return isPendingSignup(data.user);
}

export function assertPasswordStrength(password: string) {
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    throw new AccountError(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
    );
  }
}

export async function findProfileByEmail(
  email: string,
  admin: SupabaseClient = createSupabaseAdminClient()
): Promise<ProfileRow | null> {
  const { data } = await admin
    .from("profiles")
    .select("id, email, full_name, is_platform_admin")
    .eq("email", email.trim().toLowerCase())
    .maybeSingle();
  return (data as ProfileRow | null) ?? null;
}

/**
 * Returns the existing account for `email`, or creates a confirmed one.
 * A password is only required when a new account has to be created.
 *
 * An unapproved sign-up is replaced, never reused. Nobody checked who owns its
 * email, so keeping its password would hand this access to whoever signed up.
 */
export async function getOrCreateAccount(params: {
  email: string;
  fullName?: string;
  password?: string;
}): Promise<{ profile: ProfileRow; created: boolean }> {
  const admin = createSupabaseAdminClient();
  const email = params.email.trim().toLowerCase();
  const fullName = (params.fullName ?? "").trim();

  let existing = await findProfileByEmail(email, admin);
  if (existing && (await isPendingSignupId(existing.id))) {
    if (!params.password) {
      throw new AccountError(
        "This person signed up and is waiting for approval. Approve them on the Account Requests page, or set a password here to replace their request.",
        409
      );
    }
    assertPasswordStrength(params.password);
    const { error: removeError } = await admin.auth.admin.deleteUser(existing.id);
    if (removeError) throw new AccountError(removeError.message, 400);
    existing = null;
  }
  if (existing) {
    if (fullName && !existing.full_name) {
      await admin.from("profiles").update({ full_name: fullName }).eq("id", existing.id);
      existing.full_name = fullName;
    }
    return { profile: existing, created: false };
  }

  if (!params.password) {
    throw new AccountError(
      "No account exists for this email yet. Set a password to create it.",
      400
    );
  }
  assertPasswordStrength(params.password);

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: params.password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });

  if (error || !data.user) {
    // The auth user may exist without a profile row (e.g. created before the
    // profile trigger was installed). Surface a clear message.
    const msg = error?.message ?? "Could not create the account.";
    throw new AccountError(
      /already|registered|exists/i.test(msg)
        ? "An auth account already exists for this email but has no profile. Ask a platform admin to re-run the latest migrations."
        : msg,
      400
    );
  }

  // The on_auth_user_created trigger inserts the profile; upsert defensively.
  const profile: ProfileRow = {
    id: data.user.id,
    email,
    full_name: fullName,
    is_platform_admin: false,
  };
  await admin
    .from("profiles")
    .upsert({ id: profile.id, email, full_name: fullName }, { onConflict: "id" });

  return { profile, created: true };
}

export async function setAccountPassword(userId: string, password: string) {
  assertPasswordStrength(password);
  const admin = createSupabaseAdminClient();
  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  if (error) throw new AccountError(error.message, 400);
}

export async function addOrganizationMember(params: {
  organizationId: string;
  userId: string;
  invitedBy: string | null;
}) {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("organization_memberships")
    .upsert(
      {
        organization_id: params.organizationId,
        user_id: params.userId,
        role: "company_admin",
        status: "active",
        invited_by: params.invitedBy,
      },
      { onConflict: "organization_id,user_id" }
    )
    .select("id, organization_id, user_id, role, status, created_at")
    .single();
  if (error) throw new AccountError(error.message, 400);
  return data;
}
