import type { Project, Severity, ValidationIssue } from './types';
import {
  cropWindow,
  effectiveDPI,
  exportSizes,
  formatFileName,
  frameAspect,
  geometryFor,
  projectFace,
  slugAlbum,
  totalPages,
} from './geometry';
import { canvasLabel, computeUsage } from './ops';

const ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

export function validateProject(p: Project): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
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

  if (p.spreads.length === 0) {
    add('EMPTY_ALBUM', 'error', 'O álbum não possui nenhuma lâmina para exportar.', {
      suggestedFix: 'Arraste fotos ou use "Montar Álbum" para criar lâminas.',
    });
  }

  const usage = computeUsage(p);
  for (const [imageId, where] of usage) {
    if (where.length > 1) {
      const img = p.images[imageId];
      add('DUPLICATE_IMAGE', 'info', `${img?.fileName ?? imageId} aparece em: ${where.map(canvasLabel).join(', ')}.`, { imageId });
    }
  }

  const g = geometryFor(p);
  const band = g.foldBandMM / g.trimW;
  const f0 = g.foldX - band / 2;
  const f1 = g.foldX + band / 2;

  p.spreads.forEach((s, i) => {
    const label = `Lâmina ${i + 1}`;
    if (s.frames.length === 0) {
      add('EMPTY_SPREAD', 'warning', `${label} está vazia.`, { spreadId: s.id });
    }
    if (s.flagged) {
      add('FLAGGED_SPREAD', 'warning', `${label} marcada para revisão${s.notes ? `: "${s.notes}"` : '.'}`, { spreadId: s.id });
    }
    for (const f of s.frames) {
      const ids = { spreadId: s.id, frameId: f.id, imageId: f.imageId };
      if (!f.imageId) {
        add('EMPTY_FRAME', 'warning', `${label}: quadro vazio.`, ids);
        continue;
      }
      const img = p.images[f.imageId];
      if (!img || img.status === 'missing') {
        add('MISSING_FILE', 'error', `${label}: arquivo original ausente (${img?.fileName ?? f.imageId}).`, {
          ...ids,
          suggestedFix: 'Clique em "Religar Pasta de Fotos" para localizar o arquivo original.',
        });
        continue;
      }
      const dpi = effectiveDPI(img, f.rect, f.crop, g);
      if (dpi < 150) {
        add(
          'DPI_CRITICAL',
          'error',
          `${label}: ${img.fileName} com ${Math.round(dpi)} DPI efetivos (mínimo recomendado 150).`,
          { ...ids, suggestedFix: 'Reduza o zoom, escolha outro layout ou troque por uma foto de maior resolução.' },
          true,
        );
      } else if (dpi < 220) {
        add('DPI_LOW', 'warning', `${label}: ${img.fileName} com ${Math.round(dpi)} DPI efetivos (ideal ≥ 240).`, ids);
      }
      if (img.faces?.length) {
        const win = cropWindow(f.crop, img.aspect, frameAspect(f.rect, g));
        let onFold = false;
        for (const face of img.faces) {
          if (face.confidence < 0.5) continue;
          const r = projectFace(face, f.rect, win);
          if (r && r.x < f1 && r.x + r.w > f0) {
            onFold = true;
            break;
          }
        }
        if (onFold) {
          add('FACE_ON_FOLD', 'warning', `${label}: rosto sobre a dobra central.`, {
            ...ids,
            suggestedFix: 'Ciclar variações de layout (←/→) ou reenquadrar a foto.',
          });
        }
      }
    }
  });

  return issues.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}

export function blockingIssues(issues: ValidationIssue[], overrides: string[] = []): ValidationIssue[] {
  return issues.filter((i) => i.severity === 'error' && !(i.overridable && overrides.includes(i.id)));
}

export interface ManifestFile {
  name: string;
  spreadId: string;
  index: number;
  px: [number, number];
}

export interface Manifest {
  album: string;
  preset: string;
  generatedAt: string;
  pageCount: number;
  spreadCount: number;
  dpi: number;
  format: 'jpeg' | 'tiff';
  jpegQuality?: number;
  iccProfile: string;
  files: ManifestFile[];
  validation: { errors: number; warnings: number };
  overrides: string[];
}

export function buildManifest(
  p: Project,
  issues: ValidationIssue[],
  formatOverride?: 'jpeg' | 'tiff',
  jpegQualityOverride?: number,
  generatedAt = new Date().toISOString(),
): Manifest {
  const spec = p.albumSpec;
  const sizes = exportSizes(p);
  const album = slugAlbum(p.name);
  const format = formatOverride ?? spec.export.format;
  const ext = format === 'tiff' ? 'tif' : 'jpg';
  const tpl = spec.export.fileNameTemplate;
  const files: ManifestFile[] = p.spreads.map((s, i) => ({
    name: formatFileName(tpl, { album, index: i + 1, ext }),
    spreadId: s.id,
    index: i + 1,
    px: sizes.spread.px,
  }));
  return {
    album,
    preset: spec.name,
    generatedAt,
    pageCount: totalPages(p),
    spreadCount: p.spreads.length,
    dpi: spec.dpi,
    format,
    jpegQuality: format === 'jpeg' ? (jpegQualityOverride ?? spec.export.jpegQuality ?? 92) : undefined,
    iccProfile: spec.export.iccProfile,
    files,
    validation: {
      errors: issues.filter((i) => i.severity === 'error').length,
      warnings: issues.filter((i) => i.severity === 'warning').length,
    },
    overrides: (p.exportOverrides ?? []).filter((id) => issues.some((i) => i.id === id)),
  };
}
