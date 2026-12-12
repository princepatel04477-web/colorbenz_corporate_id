import type { SupabaseClient } from "@supabase/supabase-js";
import { RetryableProviderError } from "../review/ai-photo";

const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Rejects path segments that could leave the folder they appear to be in. */
export function isPlainPathSegment(segment: string): boolean {
  return FILE_NAME.test(segment);
}

/**
 * True only for `<organization>/<employee>/<file name>`. A prefix check alone
 * is not enough: the storage URL resolves "../", so a path that starts in one
 * company's folder could end in another's.
 */
export function isEmployeeFilePath(
  path: unknown,
  organizationId: string,
  employeeId: string
): path is string {
  if (typeof path !== "string") return false;
  const prefix = `${organizationId}/${employeeId}/`;
  return path.startsWith(prefix) && isPlainPathSegment(path.slice(prefix.length));
}

export interface StoredFile {
  bytes: Uint8Array;
  type: string;
}

function statusOf(error: unknown): number | undefined {
  const e = error as {
    status?: number;
    originalError?: { status?: number };
  } | null;
  return e?.status ?? e?.originalError?.status;
}

/**
 * Downloads a file. Returns null only when it does not exist. A dropped
 * connection or a server error throws, so the job is retried instead of
 * treating the file as missing.
 */
export async function downloadFile(
  client: SupabaseClient,
  bucket: string,
  path: string
): Promise<StoredFile | null> {
  const { data, error } = await client.storage.from(bucket).download(path);
  if (data && !error) {
    return {
      bytes: new Uint8Array(await data.arrayBuffer()),
      type: data.type || "image/png",
    };
  }
  // Self-hosted storage answers 400 for a file that does not exist.
  const status = statusOf(error);
  if (status === 400 || status === 404) return null;
  throw new RetryableProviderError(
    `Could not read a file from storage: ${error?.message || "no response"}`
  );
}

/** Uploads a file, or throws so the job is retried. */
export async function uploadFile(
  client: SupabaseClient,
  bucket: string,
  path: string,
  bytes: Uint8Array,
  contentType: string
) {
  const { error } = await client.storage
    .from(bucket)
    .upload(path, bytes, { contentType, upsert: true });
  if (error) {
    throw new RetryableProviderError(
      `Could not save a file to storage: ${error.message || "no response"}`
    );
  }
}
