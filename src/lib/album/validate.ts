// Validation (§5.2, Fluxo D) and export manifest (§12).
import type { Project, Severity, ValidationIssue } from './types';
import {
  cropWindow,
  effectiveDPI,
  exportSizes,
  formatFileName,
  frameAspect,
  geometryFor,
  projectFace,
  px,
  slugAlbum,
  spineMM,
  totalPages,
} from './geometry';
import { canvasLabel, computeUsage } from './ops';

const ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

export function validateProject(p: Project): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const spec = p.albumSpec;
  const pages = totalPages(p);
  const add = (
    code: string,
    severity: Severity,
    message: string,
    extra: Partial<Pick<ValidationIssue, 'spreadId' | 'frameId' | 'imageId' | 'suggestedFix'>> = {},
    overridable = false,
  ) =>
    issues.push({
      id: `${code}:${extra.spreadId ?? ''}:${extra.frameId ?? ''}:${extra.imageId ?? ''}`,
      code,
      severity,
      message,
      overridable,
      ...extra,
    });

  if (pages < spec.pages.min || pages > spec.pages.max) {
    const fix =
      pages < spec.pages.min
        ? `Adicionar ${Math.ceil((spec.pages.min - pages) / 2)} spread(s).`
        : `Remover ${Math.ceil((pages - spec.pages.max) / 2)} spread(s).`;
    add('PAGE_COUNT_RANGE', 'error', `${pages} páginas; o produto aceita de ${spec.pages.min} a ${spec.pages.max}.`, { suggestedFix: fix });
  }
  if (spec.pages.step > 0 && pages % spec.pages.step !== 0) {
    add('PAGE_COUNT_STEP', 'error', `${pages} páginas não é múltiplo de ${spec.pages.step}.`);
  }
  if (spec.cover.type === 'photo_wrap' && spineMM(spec, pages).outOfTable) {
    add('SPINE_OUT_OF_TABLE', 'error', `Lombada para ${pages} páginas está fora da tabela do perfil (extrapolar é proibido).`);
  }

  const usage = computeUsage(p);
  for (const [imageId, where] of usage) {
    if (where.length > 1) {
      const img = p.images[imageId];
      add('DUPLICATE_IMAGE', 'info', `${img?.path ?? imageId} aparece em: ${where.map(canvasLabel).join(', ')}.`, { imageId });
    }
  }

  const canvases = [
    { s: p.cover, label: 'Capa' },
    ...p.spreads.map((s, i) => ({ s, label: `Spread ${i + 1}` })),
  ];
  for (const { s, label } of canvases) {
    if (s.kind === 'spread' && s.frames.length === 0) add('EMPTY_SPREAD', 'warning', `${label} está vazio.`, { spreadId: s.id });
    const g = geometryFor(p, s);
    const band = g.foldBandMM / g.trimW;
    const f0 = g.foldX - band / 2;
    const f1 = g.foldX + band / 2;
    const sx = g.safeZoneMM / g.trimW;
    const sy = g.safeZoneMM / g.trimH;
    for (const f of s.frames) {
      const ids = { spreadId: s.id, frameId: f.id, imageId: f.imageId };
      if (!f.imageId) {
        add('EMPTY_FRAME', 'warning', `${label}: frame vazio.`, ids);
        continue;
      }
      const img = p.images[f.imageId];
      if (!img || img.status === 'missing') {
        add('MISSING_FILE', 'error', `${label}: arquivo ausente (${img?.path ?? f.imageId}).`, { ...ids, suggestedFix: 'Reconectar (relink) o arquivo.' });
        continue;
      }
      const dpi = effectiveDPI(img, f.rect, f.crop, g);
      if (dpi < 150) {
        add(
          'DPI_CRITICAL',
          'error',
          `${label}: ${img.path} com ${Math.round(dpi)} DPI efetivos (mínimo 150).`,
          { ...ids, suggestedFix: 'Reduzir o frame (ciclar layout), trocar a foto ou usar um arquivo maior.' },
          true,
        );
      } else if (dpi < 240) {
        add('DPI_LOW', 'warning', `${label}: ${img.path} com ${Math.round(dpi)} DPI efetivos (recomendado ≥ 240).`, ids);
      }
      if (img.faces?.length) {
        const win = cropWindow(f.crop, img.aspect, frameAspect(f.rect, g));
        let onFold = false;
        let outside = false;
        for (const face of img.faces) {
          if (face.confidence < 0.5) continue;
          const r = projectFace(face, f.rect, win);
          if (!r) continue;
          if (r.x < f1 && r.x + r.w > f0) onFold = true;
          if (r.x < sx || r.y < sy || r.x + r.w > 1 - sx || r.y + r.h > 1 - sy) outside = true;
        }
        if (onFold) {
          add('FACE_ON_FOLD', 'warning', `${label}: rosto na faixa da ${s.kind === 'cover' ? 'lombada' : 'dobra'}.`, {
            ...ids,
            suggestedFix: 'Ciclar o layout (←/→) ou reenquadrar com a ferramenta Pan.',
          });
        }
        if (outside) add('OUTSIDE_SAFE_ZONE', 'warning', `${label}: rosto fora da safe zone (${g.safeZoneMM} mm do corte).`, ids);
      }
    }
  }
  return issues.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}

/** Errors block the export unless overridable AND acknowledged (Fluxo D, v2). */
export function blockingIssues(issues: ValidationIssue[], overrides: string[] = []): ValidationIssue[] {
  return issues.filter((i) => i.severity === 'error' && !(i.overridable && overrides.includes(i.id)));
}

export interface ManifestFile {
  name: string;
  kind: 'cover' | 'spread' | 'page';
  index?: number;
  px: [number, number];
  spineMM?: number;
  sha256?: string;
}

export interface Manifest {
  album: string;
  albumSpecId: string;
  labApproved: boolean;
  generatedAt: string;
  softwareVersion: string;
  pageCount: number;
  spreadCount: number;
  dpi: number;
  bleedMM: number;
  iccProfile: string;
  files: ManifestFile[];
  validation: { errors: number; warnings: number };
  overrides: string[];
}

export function buildManifest(p: Project, issues: ValidationIssue[], generatedAt = new Date().toISOString()): Manifest {
  const spec = p.albumSpec;
  const sizes = exportSizes(p);
  const album = slugAlbum(p.name);
  const ext = spec.export.format === 'tiff' ? 'tif' : 'jpg';
  const tpl = spec.export.fileNameTemplate;
  const files: ManifestFile[] = [];
  if (sizes.cover) {
    files.push({ name: formatFileName(tpl, { album, index: 0, kind: 'cover', ext }), kind: 'cover', px: sizes.cover.px, spineMM: sizes.cover.spineMM });
  }
  if (spec.export.layout === 'single_pages') {
    const pagePx: [number, number] = [px(spec.page.widthMM + 2 * spec.bleedMM, spec.dpi), px(spec.page.heightMM + 2 * spec.bleedMM, spec.dpi)];
    for (let i = 1; i <= totalPages(p); i++) files.push({ name: formatFileName(tpl, { album, index: i, kind: 'page', ext }), kind: 'page', index: i, px: pagePx });
  } else {
    p.spreads.forEach((_s, i) =>
      files.push({ name: formatFileName(tpl, { album, index: i + 1, kind: 'spread', ext }), kind: 'spread', index: i + 1, px: sizes.spread.px }),
    );
  }
  return {
    album,
    albumSpecId: spec.id,
    labApproved: spec.labApproved,
    generatedAt,
    softwareVersion: '0.1.0-spike',
    pageCount: totalPages(p),
    spreadCount: p.spreads.length,
    dpi: spec.dpi,
    bleedMM: spec.bleedMM,
    iccProfile: spec.export.iccProfile,
    files,
    validation: {
      errors: issues.filter((i) => i.severity === 'error').length,
      warnings: issues.filter((i) => i.severity === 'warning').length,
    },
    overrides: (p.exportOverrides ?? []).filter((id) => issues.some((i) => i.id === id)),
  };
}
