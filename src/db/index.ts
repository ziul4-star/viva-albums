import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { AlbumSpec, Project, ProofSnapshot, ProofStatus } from "@/lib/album/types";

const databaseUrl = process.env.DATABASE_URL;
export const hasDatabase = Boolean(databaseUrl);

export interface StoredProjectRow {
  id: string;
  name: string;
  labSpecId: string;
  doc: Project;
  createdAt: string;
  updatedAt: string;
}

export interface StoredSessionRow {
  id: string;
  projectId: string;
  tokenHash: string;
  status: ProofStatus;
  publishedVersion: number;
  albumName: string;
  snapshot: ProofSnapshot;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredCommentRow {
  id: string;
  sessionId: string;
  spreadId: string;
  spreadVersion: number;
  frameId: string | null;
  anchorX: number;
  anchorY: number;
  authorName: string;
  authorRole: string;
  text: string;
  type: string;
  resolved: boolean;
  createdAt: string;
}

export interface FallbackStoreData {
  labs: Record<string, AlbumSpec>;
  projects: Record<string, StoredProjectRow>;
  proofingSessions: Record<string, StoredSessionRow>;
  proofingComments: Record<string, StoredCommentRow>;
}

export interface StoredPreviewRow {
  fingerprint: string;
  level: number;
  mime: string;
  bytes: Buffer;
  createdAt: Date;
}

const STORE_FILE = path.join(os.tmpdir(), "lamina-fallback-store.json");
const PREVIEW_DIR = path.join(os.tmpdir(), "lamina-previews");

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
  __laminaFallbackStore?: FallbackStoreData;
  __laminaFallbackPreviews?: Map<string, StoredPreviewRow>;
};

export function readFallbackStore(): FallbackStoreData {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, "utf8");
      const parsed = JSON.parse(raw) as Partial<FallbackStoreData>;
      const data: FallbackStoreData = {
        labs: parsed.labs ?? {},
        projects: parsed.projects ?? {},
        proofingSessions: parsed.proofingSessions ?? {},
        proofingComments: parsed.proofingComments ?? {},
      };
      globalForDb.__laminaFallbackStore = data;
      return data;
    }
  } catch {
    // Fall back to in-memory store if tmp file read fails
  }
  if (!globalForDb.__laminaFallbackStore) {
    globalForDb.__laminaFallbackStore = {
      labs: {},
      projects: {},
      proofingSessions: {},
      proofingComments: {},
    };
  }
  return globalForDb.__laminaFallbackStore;
}

export function writeFallbackStore(data: FallbackStoreData): void {
  globalForDb.__laminaFallbackStore = data;
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data), "utf8");
  } catch {
    // Ignore write errors in restricted environments
  }
}

export function getPreviewStore(): Map<string, StoredPreviewRow> {
  if (!globalForDb.__laminaFallbackPreviews) {
    globalForDb.__laminaFallbackPreviews = new Map<string, StoredPreviewRow>();
  }
  return globalForDb.__laminaFallbackPreviews;
}

function safePreviewKey(fingerprint: string, level: number): string {
  const cleanFp = fingerprint.replace(/[^A-Za-z0-9_-]/g, "_");
  return `${cleanFp}_${level}`;
}

export function saveFallbackPreview(row: StoredPreviewRow): void {
  const store = getPreviewStore();
  const key = `${row.fingerprint}:${row.level}`;
  const existingMem = store.get(key);
  if (existingMem && existingMem.bytes.length > row.bytes.length) {
    return;
  }
  store.set(key, row);
  try {
    fs.mkdirSync(PREVIEW_DIR, { recursive: true });
    const base = path.join(PREVIEW_DIR, safePreviewKey(row.fingerprint, row.level));
    if (fs.existsSync(`${base}.bin`)) {
      const stat = fs.statSync(`${base}.bin`);
      if (stat.size > row.bytes.length) return;
    }
    fs.writeFileSync(`${base}.bin`, row.bytes);
    fs.writeFileSync(`${base}.mime`, row.mime, "utf8");
  } catch {
    // Ignore disk write errors in restricted environments
  }
}

export function readFallbackPreview(fingerprint: string, requestedLevel: number): StoredPreviewRow | null {
  const store = getPreviewStore();
  const candidates = [
    requestedLevel,
    ...[2, 1, 0].filter((l) => l !== requestedLevel),
  ];
  for (const l of candidates) {
    const memKey = `${fingerprint}:${l}`;
    const inMem = store.get(memKey);
    if (inMem) return inMem;
    try {
      const base = path.join(PREVIEW_DIR, safePreviewKey(fingerprint, l));
      if (fs.existsSync(`${base}.bin`)) {
        const bytes = fs.readFileSync(`${base}.bin`);
        const mime = fs.existsSync(`${base}.mime`)
          ? fs.readFileSync(`${base}.mime`, "utf8").trim() || "image/jpeg"
          : "image/jpeg";
        const row: StoredPreviewRow = {
          fingerprint,
          level: l,
          mime,
          bytes,
          createdAt: new Date(),
        };
        store.set(memKey, row);
        return row;
      }
    } catch {
      // Ignore disk read errors
    }
  }
  return null;
}

export const pool: Pool | null = hasDatabase
  ? (globalForDb.__arenaNextJsPostgresqlPool ??
    new Pool({
      connectionString: databaseUrl,
    }))
  : null;

if (hasDatabase && pool && process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

function createMockDb(): NodePgDatabase {
  const noOp = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async (d: { data?: unknown }) => d?.data ?? {},
    update: async (d: { data?: unknown }) => d?.data ?? {},
    delete: async () => ({}),
  };
  return new Proxy({} as NodePgDatabase, {
    get: (_, prop) =>
      prop === "query"
        ? new Proxy({}, { get: () => noOp })
        : () => {
            const chain: Record<string, unknown> = {};
            const fn = () => chain;
            chain.from = fn;
            chain.where = fn;
            chain.orderBy = fn;
            chain.limit = fn;
            chain.values = fn;
            chain.set = fn;
            chain.onConflictDoNothing = fn;
            chain.returning = async () => [];
            chain.then = (resolve: (v: unknown[]) => unknown) => Promise.resolve([]).then(resolve);
            return chain;
          },
  });
}

export const db: NodePgDatabase = pool ? drizzle(pool) : createMockDb();

