import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { db, hasDatabase, readFallbackStore, writeFallbackStore, type StoredSessionRow } from '@/db';
import { labProfiles, proofingComments, proofingSessions, projects } from '@/db/schema';
import type {
  AlbumSpec,
  ProofComment,
  ProofImage,
  ProofSessionView,
  ProofSnapshot,
  ProofStatus,
  Project,
  Spread,
  SpreadProof,
} from '@/lib/album/types';
import { DEFAULT_LAB_PROFILES, stableStringify } from '@/lib/album/labs';
import { geometryFor, geometrySnapshot } from '@/lib/album/geometry';
import { coverAcceptsPhotos, normalizeProject } from '@/lib/album/ops';

// ------------------------------------------------------------------ labs

export async function ensureLabs(): Promise<AlbumSpec[]> {
  if (!hasDatabase) {
    const store = readFallbackStore();
    let changed = false;
    for (const spec of DEFAULT_LAB_PROFILES) {
      if (!store.labs[spec.id]) {
        store.labs[spec.id] = spec;
        changed = true;
      }
    }
    if (changed) writeFallbackStore(store);
    return Object.values(store.labs).sort((a, b) => a.region.localeCompare(b.region) || a.productName.localeCompare(b.productName));
  }
  const rows = await db.select().from(labProfiles);
  const known = new Set(rows.map((r) => r.id));
  const missing = DEFAULT_LAB_PROFILES.filter((p) => !known.has(p.id));
  if (missing.length) {
    await db
      .insert(labProfiles)
      .values(missing.map((spec) => ({ id: spec.id, spec })))
      .onConflictDoNothing();
  }
  const all = missing.length ? await db.select().from(labProfiles) : rows;
  return all.map((r) => r.spec).sort((a, b) => a.region.localeCompare(b.region) || a.productName.localeCompare(b.productName));
}

export async function getLab(id: string): Promise<AlbumSpec | null> {
  const labs = await ensureLabs();
  return labs.find((l) => l.id === id) ?? null;
}

// ------------------------------------------------------------------ projects

export async function listProjects() {
  if (!hasDatabase) {
    const store = readFallbackStore();
    return Object.values(store.projects)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((r) => ({
        id: r.id,
        name: r.name,
        labSpecId: r.labSpecId,
        productName: r.doc.albumSpec?.productName ?? r.labSpecId,
        spreads: r.doc.spreads?.length ?? 0,
        images: Object.keys(r.doc.images ?? {}).length,
        updatedAt: r.updatedAt,
      }));
  }
  const rows = await db.select().from(projects).orderBy(desc(projects.updatedAt));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    labSpecId: r.labSpecId,
    productName: r.doc.albumSpec?.productName ?? r.labSpecId,
    spreads: r.doc.spreads?.length ?? 0,
    images: Object.keys(r.doc.images ?? {}).length,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function getProject(id: string): Promise<Project | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  if (!hasDatabase) {
    const store = readFallbackStore();
    const row = store.projects[id];
    return row ? normalizeProject(row.doc) : null;
  }
  const [row] = await db.select().from(projects).where(eq(projects.id, id));
  return row ? normalizeProject(row.doc) : null;
}

export async function insertProject(doc: Project): Promise<void> {
  if (!hasDatabase) {
    const store = readFallbackStore();
    const now = new Date().toISOString();
    store.projects[doc.id] = {
      id: doc.id,
      name: doc.name,
      labSpecId: doc.albumSpec.id,
      doc,
      createdAt: now,
      updatedAt: now,
    };
    writeFallbackStore(store);
    return;
  }
  await db.insert(projects).values({ id: doc.id, name: doc.name, labSpecId: doc.albumSpec.id, doc });
}

export async function saveProject(id: string, doc: Project): Promise<boolean> {
  const now = new Date();
  const next: Project = { ...doc, id, updatedAt: now.toISOString() };
  if (!hasDatabase) {
    const store = readFallbackStore();
    const existing = store.projects[id];
    if (!existing) return false;
    store.projects[id] = {
      ...existing,
      name: next.name.slice(0, 200),
      labSpecId: next.albumSpec.id,
      doc: next,
      updatedAt: now.toISOString(),
    };
    writeFallbackStore(store);
    return true;
  }
  const res = await db
    .update(projects)
    .set({ name: next.name.slice(0, 200), labSpecId: next.albumSpec.id, doc: next, updatedAt: now })
    .where(eq(projects.id, id))
    .returning({ id: projects.id });
  return res.length > 0;
}

export async function deleteProject(id: string): Promise<void> {
  if (!hasDatabase) {
    const store = readFallbackStore();
    delete store.projects[id];
    for (const [sid, s] of Object.entries(store.proofingSessions)) {
      if (s.projectId === id) {
        delete store.proofingSessions[sid];
        for (const [cid, c] of Object.entries(store.proofingComments)) {
          if (c.sessionId === sid) delete store.proofingComments[cid];
        }
      }
    }
    writeFallbackStore(store);
    return;
  }
  await db.delete(projects).where(eq(projects.id, id));
}

// ------------------------------------------------------------------ proofing

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const newToken = () => randomBytes(32).toString('base64url'); // 256 bits

export function contentHash(project: Project, s: Spread): string {
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  const payload = {
    f: s.frames.map((f) => ({
      r: [r(f.rect.x), r(f.rect.y), r(f.rect.w), r(f.rect.h)],
      i: f.imageId ?? null,
      c: [r(f.crop.cx), r(f.crop.cy), r(f.crop.zoom)],
    })),
    bg: s.background?.color ?? project.settings.background.color,
  };
  return createHash('sha256').update(stableStringify(payload)).digest('hex').slice(0, 32);
}

/** Snapshot for the client: no faces, no file names, no EXIF (§6.5). */
function stripSpread(s: Spread): Spread {
  return {
    id: s.id,
    kind: s.kind,
    frames: s.frames.map((f) => ({ id: f.id, rect: { ...f.rect }, imageId: f.imageId, crop: { ...f.crop }, cropMode: f.cropMode, locked: false })),
    layout: { candidateIndex: 0, locked: false },
    background: s.background ? { ...s.background } : undefined,
  };
}

export function buildSnapshot(project: Project, prev: ProofSnapshot | null): { snapshot: ProofSnapshot; changed: number; removed: number } {
  const canvases: { s: Spread; label: string }[] = [];
  if (coverAcceptsPhotos(project.albumSpec) && project.cover.frames.length) canvases.push({ s: project.cover, label: 'Capa' });
  project.spreads.forEach((s, i) => canvases.push({ s, label: `Spread ${i + 1}` }));
  let changed = 0;
  const spreads: SpreadProof[] = canvases.map(({ s, label }) => {
    const hash = contentHash(project, s);
    const old = prev?.spreads.find((x) => x.spreadId === s.id);
    const isChanged = !old || old.contentHash !== hash;
    if (isChanged) changed++;
    return {
      spreadId: s.id,
      label,
      version: old ? (isChanged ? old.version + 1 : old.version) : 1,
      contentHash: hash,
      status: isChanged ? 'pending' : (old?.status ?? 'pending'),
      spread: stripSpread(s),
      geometry: geometrySnapshot(geometryFor(project, s)),
    };
  });
  const removed = prev ? prev.spreads.filter((p) => !spreads.some((s) => s.spreadId === p.spreadId)).length : 0;
  const images: Record<string, ProofImage> = {};
  for (const sp of spreads)
    for (const f of sp.spread.frames) {
      const img = f.imageId ? project.images[f.imageId] : undefined;
      if (img) images[img.id] = { id: img.id, aspect: img.aspect, fingerprint: img.fingerprint, source: img.source };
    }
  return { snapshot: { spreads, images, background: project.settings.background.color }, changed, removed };
}

function deriveStatus(current: ProofStatus, snapshot: ProofSnapshot, anyChange: boolean): ProofStatus {
  if (snapshot.spreads.length > 0 && snapshot.spreads.every((s) => s.status === 'approved')) return 'approved';
  if (anyChange || current === 'draft' || current === 'changes_requested' || current === 'archived') return 'in_review';
  return current === 'approved' ? 'in_review' : current;
}

type SessionRow = typeof proofingSessions.$inferSelect;

function toSessionRow(s: StoredSessionRow): SessionRow {
  return {
    id: s.id,
    projectId: s.projectId,
    tokenHash: s.tokenHash,
    status: s.status,
    publishedVersion: s.publishedVersion,
    albumName: s.albumName,
    snapshot: s.snapshot,
    expiresAt: s.expiresAt ? new Date(s.expiresAt) : null,
    revokedAt: s.revokedAt ? new Date(s.revokedAt) : null,
    createdAt: new Date(s.createdAt),
    updatedAt: new Date(s.updatedAt),
  };
}

async function viewOf(session: SessionRow): Promise<ProofSessionView> {
  if (!hasDatabase) {
    const store = readFallbackStore();
    const rows = Object.values(store.proofingComments)
      .filter((c) => c.sessionId === session.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const versions = new Map(session.snapshot.spreads.map((s) => [s.spreadId, s.version]));
    const comments: ProofComment[] = rows.map((c) => ({
      id: c.id,
      spreadId: c.spreadId,
      spreadVersion: c.spreadVersion,
      frameId: c.frameId,
      anchor: { x: c.anchorX, y: c.anchorY },
      authorName: c.authorName,
      role: c.authorRole === 'photographer' ? 'photographer' : 'client',
      text: c.text,
      type: c.type === 'question' || c.type === 'approval' ? c.type : 'change_request',
      resolved: c.resolved,
      stale: c.spreadVersion < (versions.get(c.spreadId) ?? c.spreadVersion),
      createdAt: c.createdAt,
    }));
    return {
      id: session.id,
      albumName: session.albumName,
      status: session.status,
      publishedVersion: session.publishedVersion,
      snapshot: session.snapshot,
      comments,
      updatedAt: session.updatedAt.toISOString(),
    };
  }
  const rows = await db.select().from(proofingComments).where(eq(proofingComments.sessionId, session.id)).orderBy(proofingComments.createdAt);
  const versions = new Map(session.snapshot.spreads.map((s) => [s.spreadId, s.version]));
  const comments: ProofComment[] = rows.map((c) => ({
    id: c.id,
    spreadId: c.spreadId,
    spreadVersion: c.spreadVersion,
    frameId: c.frameId,
    anchor: { x: c.anchorX, y: c.anchorY },
    authorName: c.authorName,
    role: c.authorRole === 'photographer' ? 'photographer' : 'client',
    text: c.text,
    type: c.type === 'question' || c.type === 'approval' ? c.type : 'change_request',
    resolved: c.resolved,
    stale: c.spreadVersion < (versions.get(c.spreadId) ?? c.spreadVersion),
    createdAt: c.createdAt.toISOString(),
  }));
  return {
    id: session.id,
    albumName: session.albumName,
    status: session.status,
    publishedVersion: session.publishedVersion,
    snapshot: session.snapshot,
    comments,
    updatedAt: session.updatedAt.toISOString(),
  };
}

export async function sessionForProject(projectId: string): Promise<ProofSessionView | null> {
  if (!hasDatabase) {
    const store = readFallbackStore();
    const s = Object.values(store.proofingSessions)
      .filter((x) => x.projectId === projectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return s ? viewOf(toSessionRow(s)) : null;
  }
  const [s] = await db.select().from(proofingSessions).where(eq(proofingSessions.projectId, projectId)).orderBy(desc(proofingSessions.createdAt)).limit(1);
  return s ? viewOf(s) : null;
}

export async function publish(project: Project, rotate: boolean) {
  if (!hasDatabase) {
    const store = readFallbackStore();
    const existing = Object.values(store.proofingSessions).find((x) => x.projectId === project.id);
    const now = new Date().toISOString();
    if (!existing) {
      const token = newToken();
      const { snapshot, changed } = buildSnapshot(project, null);
      const id = randomUUID();
      const row: StoredSessionRow = {
        id,
        projectId: project.id,
        tokenHash: hashToken(token),
        status: 'in_review',
        publishedVersion: 1,
        albumName: project.name,
        snapshot,
        expiresAt: null,
        revokedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      store.proofingSessions[id] = row;
      writeFallbackStore(store);
      return { session: await viewOf(toSessionRow(row)), token, changed };
    }
    const { snapshot, changed, removed } = buildSnapshot(project, existing.snapshot);
    const anyChange = changed > 0 || removed > 0;
    const token = rotate ? newToken() : null;
    const updated: StoredSessionRow = {
      ...existing,
      snapshot,
      albumName: project.name,
      publishedVersion: anyChange ? existing.publishedVersion + 1 : existing.publishedVersion,
      status: deriveStatus(existing.status, snapshot, anyChange),
      ...(token ? { tokenHash: hashToken(token), revokedAt: null } : {}),
      updatedAt: now,
    };
    store.proofingSessions[existing.id] = updated;
    writeFallbackStore(store);
    return { session: await viewOf(toSessionRow(updated)), token, changed: changed + removed };
  }
  const [existing] = await db.select().from(proofingSessions).where(eq(proofingSessions.projectId, project.id)).limit(1);
  const now = new Date();
  if (!existing) {
    const token = newToken();
    const { snapshot, changed } = buildSnapshot(project, null);
    const [row] = await db
      .insert(proofingSessions)
      .values({ id: randomUUID(), projectId: project.id, tokenHash: hashToken(token), status: 'in_review', publishedVersion: 1, albumName: project.name, snapshot })
      .returning();
    return { session: await viewOf(row), token, changed };
  }
  const { snapshot, changed, removed } = buildSnapshot(project, existing.snapshot);
  const anyChange = changed > 0 || removed > 0;
  const token = rotate ? newToken() : null;
  const [row] = await db
    .update(proofingSessions)
    .set({
      snapshot,
      albumName: project.name,
      publishedVersion: anyChange ? existing.publishedVersion + 1 : existing.publishedVersion,
      status: deriveStatus(existing.status, snapshot, anyChange),
      ...(token ? { tokenHash: hashToken(token), revokedAt: null } : {}),
      updatedAt: now,
    })
    .where(eq(proofingSessions.id, existing.id))
    .returning();
  return { session: await viewOf(row), token, changed: changed + removed };
}

export async function setCommentResolved(projectId: string, commentId: string, resolved: boolean) {
  if (!hasDatabase) {
    const store = readFallbackStore();
    const s = Object.values(store.proofingSessions).find((x) => x.projectId === projectId);
    if (!s) return null;
    const comment = store.proofingComments[commentId];
    if (comment && comment.sessionId === s.id) {
      comment.resolved = resolved;
      writeFallbackStore(store);
    }
    return viewOf(toSessionRow(s));
  }
  const [s] = await db.select().from(proofingSessions).where(eq(proofingSessions.projectId, projectId)).limit(1);
  if (!s) return null;
  await db
    .update(proofingComments)
    .set({ resolved })
    .where(and(eq(proofingComments.id, commentId), eq(proofingComments.sessionId, s.id)));
  return viewOf(s);
}

async function sessionByToken(token: string): Promise<SessionRow | null> {
  if (!token || token.length > 200) return null;
  if (!hasDatabase) {
    const store = readFallbackStore();
    const targetHash = hashToken(token);
    const s = Object.values(store.proofingSessions).find((x) => x.tokenHash === targetHash && !x.revokedAt);
    if (!s) return null;
    if (s.expiresAt && new Date(s.expiresAt).getTime() < Date.now()) return null;
    return toSessionRow(s);
  }
  const [s] = await db
    .select()
    .from(proofingSessions)
    .where(and(eq(proofingSessions.tokenHash, hashToken(token)), isNull(proofingSessions.revokedAt)))
    .limit(1);
  if (!s) return null;
  if (s.expiresAt && s.expiresAt.getTime() < Date.now()) return null;
  return s;
}

export async function viewByToken(token: string): Promise<ProofSessionView | null> {
  const s = await sessionByToken(token);
  return s ? viewOf(s) : null;
}

export class ProofError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function addComment(
  token: string,
  input: { spreadId: string; frameId?: string | null; x: number; y: number; authorName: string; text: string; type: string },
) {
  const s = await sessionByToken(token);
  if (!s) throw new ProofError('Link inválido ou revogado.', 404);
  const sp = s.snapshot.spreads.find((x) => x.spreadId === input.spreadId);
  if (!sp) throw new ProofError('Spread não encontrado.', 400);
  const text = input.text.trim().slice(0, 2000);
  const authorName = input.authorName.trim().slice(0, 80) || 'Cliente';
  if (!text) throw new ProofError('Comentário vazio.', 400);

  if (!hasDatabase) {
    const store = readFallbackStore();
    const cutoff = Date.now() - 10 * 60 * 1000;
    const recentCount = Object.values(store.proofingComments).filter(
      (c) => c.sessionId === s.id && new Date(c.createdAt).getTime() > cutoff,
    ).length;
    if (recentCount >= 30) throw new ProofError('Muitos comentários em pouco tempo. Tente novamente em alguns minutos.', 429);
    const type = input.type === 'question' ? 'question' : 'change_request';
    const cid = randomUUID();
    store.proofingComments[cid] = {
      id: cid,
      sessionId: s.id,
      spreadId: sp.spreadId,
      spreadVersion: sp.version,
      frameId: input.frameId ?? null,
      anchorX: Math.min(1, Math.max(0, input.x)),
      anchorY: Math.min(1, Math.max(0, input.y)),
      authorName,
      authorRole: 'client',
      text,
      type,
      resolved: false,
      createdAt: new Date().toISOString(),
    };
    let status = s.status;
    let snapshot = s.snapshot;
    if (type === 'change_request') {
      snapshot = { ...s.snapshot, spreads: s.snapshot.spreads.map((x) => (x.spreadId === sp.spreadId ? { ...x, status: 'changes_requested' as const } : x)) };
      status = 'changes_requested';
    }
    const updatedSession: StoredSessionRow = {
      ...store.proofingSessions[s.id],
      snapshot,
      status,
      updatedAt: new Date().toISOString(),
    };
    store.proofingSessions[s.id] = updatedSession;
    writeFallbackStore(store);
    return viewOf(toSessionRow(updatedSession));
  }

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(proofingComments)
    .where(and(eq(proofingComments.sessionId, s.id), gt(proofingComments.createdAt, new Date(Date.now() - 10 * 60 * 1000))));
  if (count >= 30) throw new ProofError('Muitos comentários em pouco tempo. Tente novamente em alguns minutos.', 429);
  const type = input.type === 'question' ? 'question' : 'change_request';
  await db.insert(proofingComments).values({
    id: randomUUID(),
    sessionId: s.id,
    spreadId: sp.spreadId,
    spreadVersion: sp.version,
    frameId: input.frameId ?? null,
    anchorX: Math.min(1, Math.max(0, input.x)),
    anchorY: Math.min(1, Math.max(0, input.y)),
    authorName,
    authorRole: 'client',
    text,
    type,
  });
  let status = s.status;
  let snapshot = s.snapshot;
  if (type === 'change_request') {
    snapshot = { ...s.snapshot, spreads: s.snapshot.spreads.map((x) => (x.spreadId === sp.spreadId ? { ...x, status: 'changes_requested' as const } : x)) };
    status = 'changes_requested';
  }
  const [row] = await db.update(proofingSessions).set({ snapshot, status, updatedAt: new Date() }).where(eq(proofingSessions.id, s.id)).returning();
  return viewOf(row);
}

export async function approve(token: string, input: { spreadId?: string; all?: boolean }) {
  const s = await sessionByToken(token);
  if (!s) throw new ProofError('Link inválido ou revogado.', 404);
  const spreads = s.snapshot.spreads.map((x) => (input.all || x.spreadId === input.spreadId ? { ...x, status: 'approved' as const } : x));
  const snapshot = { ...s.snapshot, spreads };
  const allApproved = spreads.length > 0 && spreads.every((x) => x.status === 'approved');
  const status: ProofStatus = allApproved ? 'approved' : s.status === 'approved' ? 'in_review' : s.status;

  if (!hasDatabase) {
    const store = readFallbackStore();
    const updatedSession: StoredSessionRow = {
      ...store.proofingSessions[s.id],
      snapshot,
      status,
      updatedAt: new Date().toISOString(),
    };
    store.proofingSessions[s.id] = updatedSession;
    writeFallbackStore(store);
    return viewOf(toSessionRow(updatedSession));
  }

  const [row] = await db.update(proofingSessions).set({ snapshot, status, updatedAt: new Date() }).where(eq(proofingSessions.id, s.id)).returning();
  return viewOf(row);
}

