import fs from 'fs';
import path from 'path';
import { env } from '../config/env';

export function isSupabaseStorageEnabled(): boolean {
  return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
}

function normalizeLocalPath(key: string): string {
  const safeName = path.basename(key);
  const fullPath = path.resolve(env.uploadDir, safeName);
  if (!fullPath.startsWith(env.uploadDir)) {
    throw new Error('Nieprawidłowa ścieżka pliku.');
  }
  return fullPath;
}

function normalizeRemoteKey(key: string): string {
  const parts = key.split('/').filter(Boolean);
  if (parts.length === 0) {
    throw new Error('Pusty klucz pliku.');
  }
  if (parts.length === 1) {
    return path.basename(parts[0]);
  }
  const folder = parts[0] === 'logos' || parts[0] === 'attachments' ? parts[0] : 'files';
  return `${folder}/${path.basename(parts[parts.length - 1])}`;
}

export async function saveStoredFile(
  key: string,
  buffer: Buffer,
  contentType: string,
): Promise<void> {
  if (isSupabaseStorageEnabled()) {
    const remoteKey = normalizeRemoteKey(key);
    const url = `${env.supabaseUrl}/storage/v1/object/${encodeURIComponent(env.supabaseBucket)}/${remoteKey}`;
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${env.supabaseServiceRoleKey}`,
        apikey: env.supabaseServiceRoleKey,
        'Content-Type': contentType,
        'x-upsert': 'true',
      },
      body: new Uint8Array(buffer),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Supabase Storage upload failed (${res.status}): ${text}`);
    }
    return;
  }

  if (!fs.existsSync(env.uploadDir)) {
    fs.mkdirSync(env.uploadDir, { recursive: true });
  }
  const localPath = normalizeLocalPath(key);
  fs.writeFileSync(localPath, buffer);
}

export async function readStoredFile(key: string): Promise<Buffer | null> {
  if (isSupabaseStorageEnabled()) {
    const remoteKey = normalizeRemoteKey(key);
    const url = `${env.supabaseUrl}/storage/v1/object/${encodeURIComponent(env.supabaseBucket)}/${remoteKey}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${env.supabaseServiceRoleKey}`,
        apikey: env.supabaseServiceRoleKey,
      },
    });

    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Supabase Storage download failed (${res.status})`);
    }
    return Buffer.from(await res.arrayBuffer());
  }

  const localPath = normalizeLocalPath(key);
  if (!fs.existsSync(localPath)) return null;
  return fs.readFileSync(localPath);
}

export async function deleteStoredFile(key: string): Promise<void> {
  if (isSupabaseStorageEnabled()) {
    const remoteKey = normalizeRemoteKey(key);
    const url = `${env.supabaseUrl}/storage/v1/object/${encodeURIComponent(env.supabaseBucket)}/${remoteKey}`;
    await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${env.supabaseServiceRoleKey}`,
        apikey: env.supabaseServiceRoleKey,
      },
    }).catch(() => {});
    return;
  }

  const localPath = normalizeLocalPath(key);
  if (fs.existsSync(localPath)) {
    fs.unlinkSync(localPath);
  }
}
