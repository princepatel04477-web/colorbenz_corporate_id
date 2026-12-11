import { z } from "zod";

export const createOrganizationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Organization name must be at least 2 characters.")
    .max(120, "Organization name is too long."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/,
      "Slug must be 3-64 lowercase letters, numbers, or hyphens."
    ),
});

export const inviteCompanyAdminSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email address required."),
  expiresInDays: z.number().int().min(1).max(30).optional().default(7),
});

export const createEmployeeSchema = z.object({
  staff_id: z
    .string()
    .trim()
    .min(1, "Staff ID is required.")
    .max(64, "Staff ID must be 64 characters or fewer."),
  full_name: z
    .string()
    .trim()
    .min(1, "Full name is required.")
    .max(160, "Full name is too long."),
  display_name: z.string().trim().max(160).optional().nullable(),
  department: z.string().trim().max(120).optional().default(""),
  job_title: z.string().trim().max(120).optional().default(""),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Invalid email format.")
    .optional()
    .or(z.literal(""))
    .nullable(),
});

export const acceptAdminInviteSchema = z.object({
  token: z.string().trim().min(16, "Invalid invitation token."),
});
