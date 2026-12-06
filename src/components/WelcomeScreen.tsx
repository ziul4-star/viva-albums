import { useEffect, useId, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Clock,
  FolderOpen,
  FolderSearch,
  Heart,
  ImagePlus,
  Layers,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AlbumPresetId, AlbumSpec, AutoBuildRule, Project, RecentProjectEntry } from '@/lib/album/types';
import { ALBUM_PRESETS, buildCustomSpec, getPresetById } from '@/lib/album/labs';
import { px } from '@/lib/album/geometry';
import {
  addImages,
  BORDER_PRESETS,
  createProject,
  DEFAULT_SETTINGS,
  updateSettings,
  type BorderPreset,
} from '@/lib/album/ops';
import { runAutoBuildAsync } from '@/lib/album/workerClient';
import { getDesktop } from '@/lib/electronApi';
import { usePrefs } from '@/lib/prefsStore';

interface WelcomeScreenProps {
  onOpenProject: (project: Project) => void;
  onRequestNewAlbum: (presetId: AlbumPresetId) => void;
}

const fmtCm = (v: number) => `${String(Math.round(v * 100) / 100).replace('.', ',')} cm`;
const fmtMm = (v: number) => `${Number.isInteger(v) ? v : String(v).replace('.', ',')} mm`;

function getEffectiveRule(spec: AlbumSpec): AutoBuildRule {
  return spec.autoBuildRule ?? (spec.id === 'preset_30x30' ? 'alternating_1_2' : 'two_per_spread');
}

function formatRecentDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfTarget) / 86_400_000);
  const timeStr = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  if (dayDiff === 0) return `Hoje, ${timeStr}`;
  if (dayDiff === 1) return `Ontem, ${timeStr}`;
  return `${date.toLocaleDateString('pt-BR')} · ${timeStr}`;
}

const FRAME_BORDER_SWATCHES = [
  { label: 'Branco', color: '#ffffff' },
  { label: 'Preto', color: '#141414' },
  { label: 'Marfim', color: '#f4efe6' },
] as const;

const PAPER_BG_SWATCHES = [
  { label: 'Branco', color: '#ffffff' },
  { label: 'Off-White', color: '#f6f2ea' },
  { label: 'Cinza', color: '#e5e7eb' },
  { label: 'Preto', color: '#141414' },
] as const;

interface BorderStyleValues {
  outerMargin: number;
  photoSpacing: number;
  symmetricPageMargin: boolean;
  panoramicFullBleed: boolean;
  frameBorderMM: number;
}

function findMatchingBorderPreset(style: BorderStyleValues): BorderPreset | null {
  return (
    BORDER_PRESETS.find(
      (p) =>
        Math.abs(p.outerMargin - style.outerMargin) < 0.01 &&
        Math.abs(p.photoSpacing - style.photoSpacing) < 0.01 &&
        p.symmetricPageMargin === style.symmetricPageMargin &&
        p.panoramicFullBleed === style.panoramicFullBleed &&
        Math.abs(p.frameBorderMM - style.frameBorderMM) < 0.01,
    ) ?? null
  );
}

function extractFolderNameFromFiles(filePaths: string[]): string | null {
  if (filePaths.length === 0) return null;
  const dirSegments = filePaths.map((p) => {
    const parts = p.split(/[/\\]+/).filter(Boolean);
    return parts.slice(0, -1);
  });
  let common = dirSegments[0] ?? [];
  for (let i = 1; i < dirSegments.length; i++) {
    const current = dirSegments[i];
    let matchLen = 0;
    while (matchLen < common.length && matchLen < current.length && common[matchLen] === current[matchLen]) {
      matchLen++;
    }
    common = common.slice(0, matchLen);
  }
  const folder = common[common.length - 1]?.trim();
  if (!folder || /^[A-Za-z]:$/.test(folder)) return null;
  return folder;
}

function suggestFolderNameFromDrop(rawPaths: string[], imagePaths: string[]): string | null {
  if (rawPaths.length === 1) {
    const dropped = rawPaths[0].replace(/[/\\]+$/, '');
    const isFolderForAll =
      imagePaths.length > 0 &&
      imagePaths.every((img) => img.startsWith(`${dropped}\\`) || img.startsWith(`${dropped}/`));
    if (isFolderForAll) {
      const base = dropped.split(/[/\\]+/).filter(Boolean).pop()?.trim();
      if (base && !/^[A-Za-z]:$/.test(base)) return base;
    }
  }
  return extractFolderNameFromFiles(imagePaths);
}

function hasDraggedFiles(dt: DataTransfer | null): boolean {
  if (!dt) return false;
  if (dt.files && dt.files.length > 0) return true;
  return Array.from(dt.types ?? []).includes('Files');
}

function inferSpecFromPresetName(presetName: string): AlbumSpec {
  const normalized = presetName.trim().toLowerCase();
  const matched = ALBUM_PRESETS.find((p) => p.name.toLowerCase() === normalized);
  if (matched) return matched;
  const dimMatch = normalized.match(/(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)/);
  if (dimMatch) {
    const w = Number(dimMatch[1].replace(',', '.'));
    const h = Number(dimMatch[2].replace(',', '.'));
    if (Number.isFinite(w) && Number.isFinite(h) && w >= 10 && h >= 10) {
      const spreadW = w <= 35 && Math.abs(w - h) < 8 ? Math.min(120, w * 2) : Math.min(120, w);
      const spreadH = Math.min(60, h);
      return buildCustomSpec({
        name: presetName,
        spreadWidthCM: spreadW,
        spreadHeightCM: spreadH,
      });
    }
  }
  return buildCustomSpec({
    name: presetName || 'Personalizado',
    spreadWidthCM: 50,
    spreadHeightCM: 25,
  });
}

interface PendingWizardDrop {
  paths: string[];
  suggestedName: string | null;
}

let pendingWizardDrop: PendingWizardDrop | null = null;

function buildFallbackAlbumName(specName: string, date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `Álbum ${specName} · ${dd}-${mm} ${hh}h${min}`;
}

/**
 * Miniatura proporcional da lâmina aberta com linha de dobra central e zonas de foto
 */
function SpreadMiniature({
  spec,
  active = false,
  compact = false,
  heightPx,
}: {
  spec: AlbumSpec;
  active?: boolean;
  compact?: boolean;
  heightPx?: number;
}) {
  const aspect = Math.max(1.2, Math.min(4.5, spec.spreadWidthCM / Math.max(1, spec.spreadHeightCM)));
  const maxH = heightPx ?? (compact ? 30 : 40);
  const width = Math.round(maxH * aspect);
  const rule = getEffectiveRule(spec);

  return (
    <div
      className={`relative overflow-hidden rounded-[4px] border transition-all duration-200 ${
        active
          ? 'border-amber-400/75 bg-[#f6f4ef] shadow-[0_4px_14px_rgba(0,0,0,0.45)]'
          : 'border-white/20 bg-[#eceae4] shadow-[0_3px_10px_rgba(0,0,0,0.4)] group-hover:border-amber-400/50'
      }`}
      style={{
        width: `${width}px`,
        height: `${maxH}px`,
        maxWidth: '100%',
      }}
      aria-hidden="true"
    >
      <div className="absolute inset-[3px] flex gap-[3px]">
        {rule === 'one_per_spread' ? (
          <div className="h-full w-full rounded-[1px] bg-gradient-to-br from-amber-900/75 via-stone-600 to-slate-700 opacity-85" />
        ) : (
          <>
            <div className="h-full flex-1 rounded-[1px] bg-gradient-to-br from-slate-700 via-slate-600 to-stone-700 opacity-85" />
            {rule === 'alternating_1_2' ? (
              <div className="flex h-full flex-1 flex-col gap-[2px]">
                <div className="flex-1 rounded-[1px] bg-gradient-to-br from-amber-900/70 via-stone-600 to-slate-700 opacity-85" />
                <div className="flex-1 rounded-[1px] bg-gradient-to-br from-stone-700 via-slate-600 to-zinc-700 opacity-85" />
              </div>
            ) : (
              <div className="h-full flex-1 rounded-[1px] bg-gradient-to-br from-stone-700 via-slate-600 to-amber-950/80 opacity-85" />
            )}
          </>
        )}
      </div>

      {/* Vinco central da encadernação lay-flat */}
      <div
        className="pointer-events-none absolute inset-y-0 left-1/2 w-[5px] -translate-x-1/2"
        style={{
          background:
            'linear-gradient(to right, rgba(0,0,0,0) 0%, rgba(0,0,0,0.22) 48%, rgba(0,0,0,0.42) 50%, rgba(0,0,0,0.22) 52%, rgba(0,0,0,0) 100%)',
        }}
      />
      <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 border-l border-dashed border-white/40" />
    </div>
  );
}

export function WelcomeScreen({ onOpenProject, onRequestNewAlbum }: WelcomeScreenProps) {
  const [recents, setRecents] = useState<RecentProjectEntry[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<string>('all');
  const prefs = usePrefs((s) => s.prefs);
  const settingsTab = usePrefs((s) => s.settingsTab);
  const [psDetected, setPsDetected] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [openingPath, setOpeningPath] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragCounterRef = useRef(0);
  const searchInputId = useId();

  useEffect(() => {
    return () => {
      pendingWizardDrop = null;
    };
  }, []);

  useEffect(() => {
    void getDesktop().listRecentProjects().then(setRecents);
  }, []);

  useEffect(() => {
    if (settingsTab !== null) return;
    const desktop = getDesktop();
    void usePrefs.getState().loadPrefs();
    void desktop.detectPhotoshop().then((res) => setPsDetected(res.path));
  }, [settingsTab]);

  const distinctFormats = useMemo(() => {
    const seen = new Set<string>();
    for (const item of recents) {
      if (item.presetName) seen.add(item.presetName);
    }
    return Array.from(seen);
  }, [recents]);

  useEffect(() => {
    if (formatFilter !== 'all' && !distinctFormats.includes(formatFilter)) {
      setFormatFilter('all');
    }
  }, [distinctFormats, formatFilter]);

  const filteredRecents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recents.filter((item) => {
      if (formatFilter !== 'all' && item.presetName !== formatFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.presetName.toLowerCase().includes(q) ||
        item.filePath.toLowerCase().includes(q)
      );
    });
  }, [recents, searchQuery, formatFilter]);

  const handleOpenDialog = async () => {
    if (openingPath !== null) return;
    setOpenError(null);
    setOpeningPath('__dialog__');
    try {
      const res = await getDesktop().openProjectFileDialog();
      if (res.ok && res.project) {
        onOpenProject(res.project);
      } else if (!res.canceled) {
        setOpenError(
          `Não foi possível abrir o projeto (${res.error ?? 'arquivo inválido ou inacessível'}).`,
        );
      }
    } catch (e) {
      setOpenError(e instanceof Error ? e.message : 'Não foi possível abrir o projeto.');
    } finally {
      setOpeningPath(null);
    }
  };

  const handleOpenRecent = async (entry: RecentProjectEntry) => {
    if (openingPath !== null) return;
    setOpenError(null);
    setOpeningPath(entry.filePath);
    try {
      const res = await getDesktop().openProjectByPath(entry.filePath);
      if (res.ok && res.project) {
        onOpenProject(res.project);
      } else {
        const next = await getDesktop().removeRecentProject(entry.filePath);
        setRecents(next);
        setOpenError(
          `O projeto '${entry.name}' não pôde ser aberto (${res.error ?? 'arquivo não encontrado'}) e foi removido dos recentes.`,
        );
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'arquivo não encontrado';
      const next = await getDesktop().removeRecentProject(entry.filePath).catch(() => null);
      if (next) setRecents(next);
      setOpenError(`O projeto '${entry.name}' não pôde ser aberto (${msg}) e foi removido dos recentes.`);
    } finally {
      setOpeningPath(null);
    }
  };

  const handleRemoveRecent = async (entry: RecentProjectEntry) => {
    try {
      const next = await getDesktop().removeRecentProject(entry.filePath);
      setRecents(next);
    } catch (e) {
      setOpenError(
        e instanceof Error ? e.message : `Não foi possível remover '${entry.name}' dos recentes.`,
      );
    }
  };

  const handleRevealRecent = async (entry: RecentProjectEntry) => {
    try {
      await getDesktop().openFolderInExplorer(entry.filePath, true);
    } catch (e) {
      setOpenError(
        e instanceof Error ? e.message : `Não foi possível localizar '${entry.filePath}' no Explorer.`,
      );
    }
  };

  const handleWelcomeDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    setIsDragOver(true);
  };

  const handleWelcomeDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDragOver) setIsDragOver(true);
  };

  const handleWelcomeDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleWelcomeDrop = async (e: DragEvent<HTMLDivElement>) => {
    dragCounterRef.current = 0;
    setIsDragOver(false);
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();

    const desktop = getDesktop();
    const rawPaths = Array.from(e.dataTransfer.files)
      .map((f) => desktop.getPathForFile(f))
      .filter(Boolean);
    if (rawPaths.length === 0) return;

    const vivaPath = rawPaths.find((p) => /\.viva$/i.test(p));
    if (vivaPath) {
      if (openingPath !== null) return;
      setOpenError(null);
      setOpeningPath(vivaPath);
      try {
        const res = await desktop.openProjectByPath(vivaPath);
        if (res.ok && res.project) {
          onOpenProject(res.project);
        } else {
          const fileName = vivaPath.split(/[/\\]/).pop() ?? vivaPath;
          setOpenError(
            `Não foi possível abrir o projeto '${fileName}' (${res.error ?? 'arquivo inválido ou inacessível'}).`,
          );
        }
      } catch (err) {
        setOpenError(err instanceof Error ? err.message : 'Não foi possível abrir o arquivo .viva.');
      } finally {
        setOpeningPath(null);
      }
      return;
    }

    try {
      const imagePaths = await desktop.scanPathsForImages(rawPaths);
      if (imagePaths.length === 0) {
        setOpenError(
          'Nenhuma fotografia compatível ou arquivo .viva encontrado nos itens soltos.',
        );
        return;
      }
      setOpenError(null);
      pendingWizardDrop = {
        paths: imagePaths,
        suggestedName: suggestFolderNameFromDrop(rawPaths, imagePaths),
      };
      onRequestNewAlbum('preset_30x30');
    } catch (err) {
      setOpenError(err instanceof Error ? err.message : 'Não foi possível ler os arquivos soltos.');
    }
  };

  const activePsPath = prefs?.photoshopPath ?? psDetected;
  const lastCustom = prefs?.lastCustomSpec;
  const customSubtitle = lastCustom
    ? `${fmtCm(lastCustom.spreadWidthCM)} × ${fmtCm(lastCustom.spreadHeightCM)} · ${lastCustom.name}`
    : '10–120 × 10–60 cm';

  return (
    <div
      className="relative flex h-full flex-col bg-[#111215] text-neutral-100"
      onDragEnter={handleWelcomeDragEnter}
      onDragOver={handleWelcomeDragOver}
      onDragLeave={handleWelcomeDragLeave}
      onDrop={(e) => void handleWelcomeDrop(e)}
    >
      {isDragOver ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-3 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-amber-400/70 bg-[#111215]/85 backdrop-blur-[2px]"
        >
          <div className="flex flex-col items-center gap-2 rounded-xl border border-amber-400/30 bg-[#17191f]/95 px-6 py-4 text-center shadow-2xl">
            <ImagePlus className="h-6 w-6 text-amber-400" />
            <p className="text-sm font-semibold text-white">
              Solte aqui para abrir ou iniciar um álbum
            </p>
            <p className="text-xs text-neutral-300">
              Arquivos .viva abrem direto; pastas ou fotos iniciam um novo álbum
            </p>
          </div>
        </div>
      ) : null}
      {/* Header Dark Studio */}
      <header className="border-b border-white/[0.08] bg-[#17191f] px-8 py-3.5">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-amber-600 text-sm font-bold text-neutral-950">
              V
            </div>
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-base font-semibold tracking-tight text-white">Viva Albums</h1>
              <span className="shrink-0 rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-neutral-400">
                Studio Desktop
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => usePrefs.getState().openSettings('settings')}
              className="flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/[0.08] bg-[#1b1e25] px-2.5 py-1.5 text-xs font-medium text-neutral-300 transition hover:border-white/15 hover:bg-[#222630] hover:text-white"
              title={
                activePsPath
                  ? `Photoshop: ${activePsPath} — Clique para abrir Configurações`
                  : 'Photoshop não configurado — Clique para abrir Configurações'
              }
              aria-label={
                activePsPath
                  ? 'Photoshop conectado. Abrir configurações do Photoshop'
                  : 'Photoshop não configurado. Abrir configurações'
              }
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  activePsPath ? 'bg-emerald-400' : 'bg-neutral-400'
                }`}
                aria-hidden="true"
              />
              <span>{activePsPath ? 'Photoshop conectado' : 'Configurar Photoshop'}</span>
            </button>

            <button
              type="button"
              onClick={() => usePrefs.getState().openSettings('settings')}
              className="rounded-lg border border-white/[0.08] bg-[#1e2129] p-2 text-neutral-300 transition hover:border-white/20 hover:bg-[#242832] hover:text-white"
              title="Configurações (Ctrl+,)"
              aria-label="Configurações"
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => usePrefs.getState().openSettings('about')}
              className="rounded-lg border border-white/[0.08] bg-[#1e2129] p-2 text-neutral-300 transition hover:border-white/20 hover:bg-[#242832] hover:text-rose-300"
              title="Sobre o App & Apoiar"
              aria-label="Sobre o App e Apoiar"
            >
              <Heart className="h-4 w-4 text-rose-400/80" />
            </button>

            <button
              type="button"
              disabled={openingPath !== null}
              onClick={() => void handleOpenDialog()}
              title="Abrir Projeto (.viva) (Ctrl+O)"
              className="flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#1e2129] px-3.5 py-2 text-xs font-medium text-neutral-200 transition hover:border-white/20 hover:bg-[#242832] hover:text-white disabled:opacity-60"
            >
              <FolderOpen className="h-4 w-4 text-neutral-400" aria-hidden="true" />
              <span>Abrir Projeto (.viva)</span>
              <kbd
                aria-hidden="true"
                className="rounded border border-white/10 bg-white/[0.05] px-1.5 py-0.5 font-sans text-[11px] leading-none font-medium text-neutral-400"
              >
                Ctrl+O
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => onRequestNewAlbum('preset_30x30')}
              title="Novo Álbum (Ctrl+N)"
              className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-neutral-950 transition hover:bg-amber-400"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Novo Álbum</span>
              <kbd
                aria-hidden="true"
                className="ml-0.5 rounded border border-neutral-950/20 bg-neutral-950/10 px-1.5 py-0.5 font-sans text-[11px] leading-none font-semibold text-neutral-950"
              >
                Ctrl+N
              </kbd>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content — Recentes-first */}
      <main className="min-h-0 flex-1 overflow-auto px-8 py-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-7">
          {openError ? (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-100"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                <p className="select-text break-words leading-relaxed">{openError}</p>
              </div>
              <button
                type="button"
                onClick={() => setOpenError(null)}
                aria-label="Dispensar aviso"
                title="Dispensar aviso"
                className="shrink-0 rounded-md p-1 text-amber-200/80 transition hover:bg-amber-500/20 hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}
          {/* Faixa compacta de início rápido */}
          <section aria-labelledby="quick-start-heading">
            <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="quick-start-heading" className="text-sm font-semibold text-neutral-200">
                Iniciar Novo Álbum
              </h2>
              <span className="text-xs text-neutral-400">Lâmina aberta · 300 DPI · sRGB · Lay-Flat</span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {ALBUM_PRESETS.map((preset) => {
                const wPx = px(2 * preset.page.widthMM, preset.dpi);
                const hPx = px(preset.page.heightMM, preset.dpi);
                const isDefault = preset.id === 'preset_30x30';
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onRequestNewAlbum(preset.id)}
                    className="group flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#181a21] px-3.5 py-2.5 text-left transition duration-150 hover:border-amber-500/45 hover:bg-[#1f232c]"
                  >
                    <div className="shrink-0">
                      <SpreadMiniature spec={preset} compact />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="text-sm font-semibold text-white transition group-hover:text-amber-300">
                            {preset.name}
                          </span>
                          {isDefault ? (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] leading-none font-medium text-amber-300">
                              Padrão
                            </span>
                          ) : null}
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-neutral-400 transition group-hover:translate-x-0.5 group-hover:text-amber-300" />
                      </div>
                      <div className="mt-0.5 truncate text-[11px] font-medium tabular-nums text-neutral-300">
                        {fmtCm(preset.spreadWidthCM)} × {fmtCm(preset.spreadHeightCM)}
                      </div>
                      <div className="truncate font-mono text-[11px] tabular-nums text-neutral-400">
                        {wPx} × {hPx} px
                      </div>
                    </div>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => onRequestNewAlbum('preset_custom')}
                className="group flex items-center gap-3 rounded-xl border border-dashed border-white/[0.16] bg-[#16181f] px-3.5 py-2.5 text-left transition duration-150 hover:border-amber-500/50 hover:bg-[#1d212a]"
              >
                <div className="flex h-9 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400 transition group-hover:bg-amber-500/20">
                  <SlidersHorizontal className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white transition group-hover:text-amber-300">
                      Personalizado
                    </span>
                    <Plus className="h-3.5 w-3.5 shrink-0 text-neutral-400 transition group-hover:text-amber-300" />
                  </div>
                  <div className="mt-0.5 truncate text-[11px] font-medium tabular-nums text-neutral-300">
                    {customSubtitle}
                  </div>
                  <div className="truncate text-[11px] text-neutral-400">Dimensões livres em cm</div>
                </div>
              </button>
            </div>
          </section>

          {/* Área principal: Projetos Recentes */}
          <section aria-labelledby="recents-heading" className="border-t border-white/[0.07] pt-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <h2 id="recents-heading" className="text-base font-semibold tracking-tight text-white">
                  Projetos Recentes
                </h2>
                {recents.length > 0 ? (
                  <span className="text-xs font-medium tabular-nums text-neutral-400">
                    {filteredRecents.length === recents.length
                      ? `${recents.length} projeto(s)`
                      : `${filteredRecents.length} de ${recents.length}`}
                  </span>
                ) : null}
              </div>

              {recents.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  {distinctFormats.length >= 2 ? (
                    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filtrar por formato">
                      <button
                        type="button"
                        aria-pressed={formatFilter === 'all'}
                        aria-label="Filtrar por todos os formatos"
                        onClick={() => setFormatFilter('all')}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                          formatFilter === 'all'
                            ? 'bg-amber-500 text-neutral-950 font-semibold'
                            : 'border border-white/[0.08] bg-[#181b22] text-neutral-300 hover:border-white/20 hover:text-white'
                        }`}
                      >
                        Todos
                      </button>
                      {distinctFormats.map((fmt) => {
                        const active = formatFilter === fmt;
                        return (
                          <button
                            key={fmt}
                            type="button"
                            aria-pressed={active}
                            aria-label={`Filtrar por formato ${fmt}`}
                            onClick={() => setFormatFilter(active ? 'all' : fmt)}
                            className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                              active
                                ? 'bg-amber-500 text-neutral-950 font-semibold'
                                : 'border border-white/[0.08] bg-[#181b22] text-neutral-300 hover:border-white/20 hover:text-white'
                            }`}
                          >
                            {fmt}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}

                  <div className="relative w-64 sm:w-72">
                    <label htmlFor={searchInputId} className="sr-only">
                      Buscar projetos recentes
                    </label>
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400"
                      aria-hidden="true"
                    />
                    <input
                      id={searchInputId}
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar por nome, formato ou pasta…"
                      aria-label="Buscar projetos recentes"
                      className="w-full rounded-lg border border-white/[0.09] bg-[#181b22] py-1.5 pl-8 pr-8 text-xs text-white placeholder-neutral-400 transition focus:border-amber-500/70 focus:bg-[#1c2029]"
                    />
                    {searchQuery ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        title="Limpar busca"
                        aria-label="Limpar busca"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-neutral-400 transition hover:bg-white/10 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            {recents.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] bg-[#16181f] py-16 text-center">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-[#1e2129] text-neutral-400">
                  <Layers className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium text-neutral-200">Nenhum projeto salvo recentemente</p>
                <p className="mt-1 max-w-md text-xs text-neutral-400">
                  Escolha um dos formatos na faixa superior para iniciar seu álbum ou abra um arquivo .viva existente.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onRequestNewAlbum('preset_30x30')}
                    className="flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-neutral-950 transition hover:bg-amber-400"
                  >
                    <Plus className="h-4 w-4" />
                    Criar primeiro álbum
                  </button>
                  <button
                    type="button"
                    disabled={openingPath !== null}
                    onClick={() => void handleOpenDialog()}
                    className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#1e2129] px-4 py-2 text-xs font-medium text-neutral-200 transition hover:border-white/20 hover:text-white disabled:opacity-60"
                  >
                    <FolderOpen className="h-4 w-4 text-neutral-400" />
                    Abrir .viva
                  </button>
                </div>
              </div>
            ) : filteredRecents.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] bg-[#16181f] py-12 text-center">
                <Search className="mb-2.5 h-5 w-5 text-neutral-400" />
                <p className="text-sm font-medium text-neutral-200">Nenhum projeto encontrado</p>
                <p className="mt-1 text-xs text-neutral-400">
                  Não há álbuns correspondentes aos filtros aplicados.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFormatFilter('all');
                  }}
                  className="mt-4 rounded-lg border border-white/10 bg-[#1e2129] px-3.5 py-1.5 text-xs font-semibold text-neutral-200 transition hover:border-white/20 hover:text-white"
                >
                  Limpar filtros
                </button>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredRecents.map((item) => {
                  const dateLabel = formatRecentDateTime(item.updatedAt);
                  const inferredSpec = inferSpecFromPresetName(item.presetName);
                  return (
                    <div
                      key={item.filePath}
                      className="group relative rounded-xl border border-white/[0.08] bg-[#191c23] transition duration-150 hover:border-amber-500/50 hover:bg-[#20242e]"
                    >
                      <button
                        type="button"
                        disabled={openingPath !== null}
                        onClick={() => void handleOpenRecent(item)}
                        className="block w-full rounded-xl p-4 pr-[4.5rem] text-left disabled:opacity-60"
                      >
                        <div className="flex items-center gap-3">
                          <div className="shrink-0">
                            <SpreadMiniature spec={inferredSpec} heightPx={28} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-white transition group-hover:text-amber-300">
                              {item.name}
                            </div>
                            <div className="mt-1 inline-flex max-w-full items-center truncate rounded-md bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                              {item.presetName}
                            </div>
                          </div>
                        </div>

                        <div className="mt-3.5 flex items-center gap-2 text-xs tabular-nums text-neutral-300">
                          <span>{item.spreadCount} lâminas</span>
                          <span className="text-neutral-500" aria-hidden="true">·</span>
                          <span>{item.imageCount} fotos</span>
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[11px] text-neutral-400">
                          <span className="flex shrink-0 items-center gap-1 tabular-nums text-neutral-300">
                            <Clock className="h-3 w-3 text-neutral-400" aria-hidden="true" />
                            {dateLabel}
                          </span>
                          <span
                            className="min-w-0 select-text truncate font-mono text-[11px] text-neutral-400"
                            title={item.filePath}
                          >
                            {item.filePath}
                          </span>
                        </div>
                      </button>

                      <div className="absolute right-2.5 top-2.5 flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={openingPath !== null}
                          onClick={() => void handleRevealRecent(item)}
                          title="Mostrar no Explorer"
                          aria-label={`Mostrar ${item.name} no Explorer`}
                          className="rounded-md p-1.5 text-neutral-400 opacity-0 transition hover:bg-white/10 hover:text-amber-300 focus:opacity-100 focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 disabled:pointer-events-none disabled:opacity-40"
                        >
                          <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={openingPath !== null}
                          onClick={() => void handleRemoveRecent(item)}
                          title="Remover da lista de recentes"
                          aria-label={`Remover ${item.name} dos recentes`}
                          className="rounded-md p-1.5 text-neutral-400 opacity-0 transition hover:bg-red-500/15 hover:text-red-400 focus:opacity-100 focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 disabled:pointer-events-none disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

/**
 * Prévia visual ao vivo em escala proporcional da lâmina aberta com bordas, margens,
 * espaçamento, filete colorido, cor do papel e vinco central.
 */
function LiveSpreadPreview({
  spec,
  outerMargin,
  photoSpacing,
  symmetricPageMargin,
  panoramicFullBleed,
  frameBorderMM,
  frameBorderColor,
  bgColor,
}: {
  spec: AlbumSpec;
  outerMargin: number;
  photoSpacing: number;
  symmetricPageMargin: boolean;
  panoramicFullBleed: boolean;
  frameBorderMM: number;
  frameBorderColor: string;
  bgColor: string;
}) {
  const [previewMode, setPreviewMode] = useState<'pages' | 'panoramic'>('pages');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [widthPx, setWidthPx] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? el.clientWidth;
      if (w > 0) setWidthPx(w);
    });
    ro.observe(el);
    setWidthPx(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const trimW = 2 * spec.page.widthMM;
  const trimH = spec.page.heightMM;
  const pageW = spec.page.widthMM;
  const rule = getEffectiveRule(spec);

  const frames = useMemo(() => {
    if (previewMode === 'panoramic' || rule === 'one_per_spread') {
      const m = panoramicFullBleed ? 0 : outerMargin;
      return [
        {
          id: 'pano',
          x: m / trimW,
          y: m / trimH,
          w: Math.max(10, trimW - 2 * m) / trimW,
          h: Math.max(10, trimH - 2 * m) / trimH,
          fullBleed: panoramicFullBleed,
          gradient: 'from-amber-900/75 via-stone-700 to-slate-800',
        },
      ];
    }

    const m = outerMargin;
    const s = photoSpacing;
    const areaX = m;
    const areaY = m;
    const areaW = Math.max(10, trimW - 2 * m);
    const areaH = Math.max(10, trimH - 2 * m);
    const innerGapHalf = symmetricPageMargin && m > 0 ? Math.max(s / 2, m) : s / 2;

    const leftBox = {
      x: areaX,
      y: areaY,
      w: Math.max(10, pageW - innerGapHalf - areaX),
      h: areaH,
    };
    const rightX = pageW + innerGapHalf;
    const rightBox = {
      x: rightX,
      y: areaY,
      w: Math.max(10, areaX + areaW - rightX),
      h: areaH,
    };

    const toNorm = (box: { x: number; y: number; w: number; h: number }) => ({
      x: box.x / trimW,
      y: box.y / trimH,
      w: box.w / trimW,
      h: box.h / trimH,
    });

    if (rule === 'alternating_1_2') {
      const topH = Math.max(6, (rightBox.h - s) / 2);
      const botH = Math.max(6, rightBox.h - s - topH);
      return [
        {
          id: 'left',
          ...toNorm(leftBox),
          fullBleed: false,
          gradient: 'from-slate-700 via-slate-600 to-stone-700',
        },
        {
          id: 'right-top',
          ...toNorm({ x: rightBox.x, y: rightBox.y, w: rightBox.w, h: topH }),
          fullBleed: false,
          gradient: 'from-amber-900/70 via-stone-600 to-slate-700',
        },
        {
          id: 'right-bot',
          ...toNorm({ x: rightBox.x, y: rightBox.y + topH + s, w: rightBox.w, h: botH }),
          fullBleed: false,
          gradient: 'from-stone-700 via-zinc-600 to-slate-700',
        },
      ];
    }

    return [
      {
        id: 'left',
        ...toNorm(leftBox),
        fullBleed: false,
        gradient: 'from-slate-700 via-slate-600 to-stone-700',
      },
      {
        id: 'right',
        ...toNorm(rightBox),
        fullBleed: false,
        gradient: 'from-amber-950/75 via-stone-600 to-slate-700',
      },
    ];
  }, [previewMode, rule, panoramicFullBleed, outerMargin, photoSpacing, symmetricPageMargin, trimW, trimH, pageW]);

  const borderPx = frameBorderMM > 0 && widthPx > 0 ? Math.max(1, (frameBorderMM / trimW) * widthPx) : 0;

  return (
    <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#13151a] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-neutral-200">Prévia ao Vivo da Lâmina</div>
          <div className="text-[11px] tabular-nums text-neutral-400">
            Proporção real {spec.name} ({fmtCm(spec.spreadWidthCM)} × {fmtCm(spec.spreadHeightCM)})
          </div>
        </div>

        <div
          className="inline-flex rounded-lg border border-white/10 bg-[#1a1d24] p-0.5 text-[11px]"
          role="group"
          aria-label="Modo de visualização da prévia"
        >
          <button
            type="button"
            aria-pressed={previewMode === 'pages'}
            aria-label="Visualizar prévia em modo páginas"
            onClick={() => setPreviewMode('pages')}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              previewMode === 'pages' ? 'bg-amber-500 text-neutral-950' : 'text-neutral-400 hover:text-white'
            }`}
          >
            {rule === 'alternating_1_2'
              ? 'Páginas (1+2)'
              : rule === 'one_per_spread'
                ? '1 por lâmina'
                : 'Páginas (1+1)'}
          </button>
          <button
            type="button"
            aria-pressed={previewMode === 'panoramic'}
            aria-label="Visualizar prévia em modo panorâmica"
            onClick={() => setPreviewMode('panoramic')}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              previewMode === 'panoramic' ? 'bg-amber-500 text-neutral-950' : 'text-neutral-400 hover:text-white'
            }`}
          >
            Panorâmica
          </button>
        </div>
      </div>

      {/* Palco escuro centralizado */}
      <div className="flex flex-1 items-center justify-center rounded-lg bg-[radial-gradient(circle_at_center,#1d2028_0%,#101217_100%)] p-5">
        <div
          ref={containerRef}
          className="relative w-full max-w-[460px] overflow-hidden shadow-[0_18px_42px_rgba(0,0,0,0.75)] ring-1 ring-black/40 transition-all duration-200"
          style={{
            aspectRatio: `${trimW} / ${trimH}`,
            maxHeight: '220px',
            backgroundColor: bgColor,
          }}
        >
          {frames.map((f) => {
            const showFrameBorder = borderPx > 0 && !f.fullBleed;
            return (
              <div
                key={f.id}
                className={`absolute overflow-hidden bg-gradient-to-br ${f.gradient} transition-all duration-150`}
                style={{
                  left: `${(f.x * 100).toFixed(4)}%`,
                  top: `${(f.y * 100).toFixed(4)}%`,
                  width: `${(f.w * 100).toFixed(4)}%`,
                  height: `${(f.h * 100).toFixed(4)}%`,
                }}
              >
                <svg
                  viewBox="0 0 120 80"
                  preserveAspectRatio="xMidYMid slice"
                  className="h-full w-full opacity-30"
                  aria-hidden="true"
                >
                  <circle cx="88" cy="24" r="10" fill="rgba(255,255,255,0.45)" />
                  <path d="M0 80 L38 42 L68 66 L90 46 L120 80 Z" fill="rgba(0,0,0,0.38)" />
                </svg>
                {showFrameBorder ? (
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      boxShadow: `inset 0 0 0 ${borderPx}px ${frameBorderColor || '#ffffff'}`,
                    }}
                  />
                ) : null}
              </div>
            );
          })}

          {/* Vinco central lay-flat */}
          <div
            className="pointer-events-none absolute inset-y-0 left-1/2 w-[10px] -translate-x-1/2"
            style={{
              background:
                'linear-gradient(to right, rgba(0,0,0,0) 0%, rgba(0,0,0,0.14) 45%, rgba(0,0,0,0.32) 50%, rgba(0,0,0,0.14) 55%, rgba(0,0,0,0) 100%)',
            }}
          />
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 border-l border-dashed border-black/20" />
        </div>
      </div>

      {/* Legenda de parâmetros ativos */}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-neutral-400">
        <span>
          Margem: <strong className="text-neutral-200">{fmtMm(outerMargin)}</strong>
        </span>
        <span className="text-neutral-500" aria-hidden="true">·</span>
        <span>
          Espaço: <strong className="text-neutral-200">{fmtMm(photoSpacing)}</strong>
        </span>
        <span className="text-neutral-500" aria-hidden="true">·</span>
        <span>
          Filete: <strong className="text-neutral-200">{frameBorderMM > 0 ? fmtMm(frameBorderMM) : 'Desativado'}</strong>
        </span>
        <span className="text-neutral-500" aria-hidden="true">·</span>
        <span>
          Dobra: <strong className="text-neutral-200">{symmetricPageMargin ? 'Simétrica' : 'Contínua'}</strong>
        </span>
      </div>
    </div>
  );
}

/**
 * Assistente de criação de novo álbum — Dark Studio 100% PT-BR
 */
export function NewAlbumWizard({
  initialPresetId = 'preset_30x30',
  onClose,
  onCreated,
}: {
  initialPresetId?: AlbumPresetId;
  onClose: () => void;
  onCreated: (project: Project) => void;
}) {
  const [initialDrop] = useState<PendingWizardDrop | null>(() => pendingWizardDrop);
  const initialPrefs = useRef(usePrefs.getState().prefs).current;
  const savedBorder = initialPrefs?.lastBorderStyle;
  const savedCustom = initialPrefs?.lastCustomSpec;

  const baseId = useId();
  const customNameId = `${baseId}-custom-name`;
  const customWidthId = `${baseId}-custom-width`;
  const customHeightId = `${baseId}-custom-height`;
  const customRuleId = `${baseId}-custom-rule`;
  const outerMarginId = `${baseId}-outer-margin`;
  const photoSpacingId = `${baseId}-photo-spacing`;
  const frameBorderId = `${baseId}-frame-border`;
  const frameColorId = `${baseId}-frame-color`;
  const symmetricMarginId = `${baseId}-symmetric-margin`;
  const panoramicBleedId = `${baseId}-panoramic-bleed`;
  const bgColorId = `${baseId}-bg-color`;
  const albumNameId = `${baseId}-album-name`;
  const autoLayoutId = `${baseId}-auto-layout`;

  const [presetId, setPresetId] = useState<AlbumPresetId>(initialPresetId);
  const [albumName, setAlbumName] = useState(initialDrop?.suggestedName ?? '');
  const albumNameRef = useRef(albumName);
  albumNameRef.current = albumName;
  const autoSuggestedNameRef = useRef<string | null>(initialDrop?.suggestedName ?? null);
  const [selectedPaths, setSelectedPaths] = useState<string[]>(initialDrop?.paths ?? []);
  const [autoLayout, setAutoLayout] = useState(true);

  // Formato Personalizado
  const [customName, setCustomName] = useState<string>(savedCustom?.name ?? '25x25');
  const [customWidthInput, setCustomWidthInput] = useState<string>(String(savedCustom?.spreadWidthCM ?? 50));
  const [customHeightInput, setCustomHeightInput] = useState<string>(String(savedCustom?.spreadHeightCM ?? 25));
  const [customRule, setCustomRule] = useState<AutoBuildRule>(savedCustom?.autoBuildRule ?? 'two_per_spread');

  // Bordas & Estilo do Álbum (inicializa com último estilo do estúdio ou padrões do app)
  const [outerMargin, setOuterMargin] = useState<number>(savedBorder?.outerMargin ?? DEFAULT_SETTINGS.outerMargin);
  const [photoSpacing, setPhotoSpacing] = useState<number>(savedBorder?.photoSpacing ?? DEFAULT_SETTINGS.photoSpacing);
  const [symmetricPageMargin, setSymmetricPageMargin] = useState<boolean>(
    savedBorder?.symmetricPageMargin ?? DEFAULT_SETTINGS.symmetricPageMargin ?? false,
  );
  const [panoramicFullBleed, setPanoramicFullBleed] = useState<boolean>(
    savedBorder?.panoramicFullBleed ?? DEFAULT_SETTINGS.panoramicFullBleed ?? true,
  );
  const [frameBorderMM, setFrameBorderMM] = useState<number>(
    savedBorder?.frameBorderMM ?? DEFAULT_SETTINGS.frameBorderMM,
  );
  const [frameBorderColor, setFrameBorderColor] = useState<string>(
    savedBorder?.frameBorderColor ?? DEFAULT_SETTINGS.frameBorderColor,
  );
  const [bgColor, setBgColor] = useState<string>(savedBorder?.backgroundColor ?? DEFAULT_SETTINGS.background.color);
  const [customBordersOpen, setCustomBordersOpen] = useState<boolean>(() =>
    savedBorder ? findMatchingBorderPreset(savedBorder) === null : false,
  );

  const [busy, setBusy] = useState(false);
  const [creationStage, setCreationStage] = useState<'idle' | 'importing' | 'building'>('idle');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [isWizardDragOver, setIsWizardDragOver] = useState(false);
  const wizardDragCounterRef = useRef(0);
  const cancelledRef = useRef(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const continueEditingBtnRef = useRef<HTMLButtonElement | null>(null);

  const hasUnsavedWork = selectedPaths.length > 0 || albumName.trim().length > 0;

  useEffect(() => {
    pendingWizardDrop = null;
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus({ preventScroll: true });
    return () => {
      cancelledRef.current = true;
      if (prevFocused?.isConnected) {
        prevFocused.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    if (!hasUnsavedWork && confirmDiscard) {
      setConfirmDiscard(false);
    }
  }, [hasUnsavedWork, confirmDiscard]);

  useEffect(() => {
    if (confirmDiscard) {
      continueEditingBtnRef.current?.focus();
    }
  }, [confirmDiscard]);

  const cancelCreationRef = useRef<() => void>(() => {});
  cancelCreationRef.current = () => {
    cancelledRef.current = true;
    setBusy(false);
    setCreationStage('idle');
    setProgress(null);
    setError(null);
    onClose();
  };

  const requestClose = () => {
    if (busy) {
      cancelCreationRef.current();
      return;
    }
    if (!hasUnsavedWork) {
      onClose();
      return;
    }
    setConfirmDiscard(true);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (usePrefs.getState().settingsTab !== null) return;
      e.preventDefault();
      e.stopPropagation();
      if (busy) {
        cancelCreationRef.current();
        return;
      }
      if (confirmDiscard) {
        setConfirmDiscard(false);
        return;
      }
      if (selectedPaths.length === 0 && !albumName.trim()) {
        onClose();
      } else {
        setConfirmDiscard(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, confirmDiscard, selectedPaths.length, albumName, onClose]);

  const parsedCustomWidth = Number(customWidthInput.replace(',', '.'));
  const parsedCustomHeight = Number(customHeightInput.replace(',', '.'));

  const customSpec = useMemo(
    () =>
      buildCustomSpec({
        name: customName,
        spreadWidthCM: Number.isFinite(parsedCustomWidth) ? parsedCustomWidth : 50,
        spreadHeightCM: Number.isFinite(parsedCustomHeight) ? parsedCustomHeight : 25,
        autoBuildRule: customRule,
      }),
    [customName, parsedCustomWidth, parsedCustomHeight, customRule],
  );

  const spec = presetId === 'preset_custom' ? customSpec : getPresetById(presetId);
  const activeRule = getEffectiveRule(spec);
  const customWidthPx = px(2 * customSpec.page.widthMM, customSpec.dpi);
  const customHeightPx = px(customSpec.page.heightMM, customSpec.dpi);

  const activeBorderPresetId = useMemo(
    () =>
      findMatchingBorderPreset({
        outerMargin,
        photoSpacing,
        symmetricPageMargin,
        panoramicFullBleed,
        frameBorderMM,
      })?.id ?? null,
    [outerMargin, photoSpacing, symmetricPageMargin, panoramicFullBleed, frameBorderMM],
  );

  const applyBorderPreset = (preset: BorderPreset) => {
    setOuterMargin(preset.outerMargin);
    setPhotoSpacing(preset.photoSpacing);
    setSymmetricPageMargin(preset.symmetricPageMargin);
    setPanoramicFullBleed(preset.panoramicFullBleed);
    setFrameBorderMM(preset.frameBorderMM);
  };

  const appendSelectedPaths = (incoming: string[]) => {
    if (incoming.length === 0) return;
    setConfirmDiscard(false);
    setSelectedPaths((prev) => {
      const seen = new Set(prev);
      const merged = [...prev];
      for (const filePath of incoming) {
        if (!seen.has(filePath)) {
          seen.add(filePath);
          merged.push(filePath);
        }
      }
      return merged;
    });
  };

  const maybeSuggestAlbumName = (folderName: string | null) => {
    const trimmed = albumNameRef.current.trim();
    if (
      folderName &&
      (trimmed === '' || (autoSuggestedNameRef.current !== null && trimmed === autoSuggestedNameRef.current))
    ) {
      setAlbumName(folderName);
      autoSuggestedNameRef.current = folderName;
    }
  };

  const pickFolder = async () => {
    const files = await getDesktop().pickImageFolder();
    if (!files.length) return;
    setError(null);
    appendSelectedPaths(files);
    maybeSuggestAlbumName(extractFolderNameFromFiles(files));
  };

  const pickFiles = async () => {
    const files = await getDesktop().pickImageFiles();
    if (!files.length) return;
    setError(null);
    appendSelectedPaths(files);
  };

  const handleWizardDragEnter = (e: DragEvent<HTMLElement>) => {
    if (busy || !hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    wizardDragCounterRef.current += 1;
    setIsWizardDragOver(true);
  };

  const handleWizardDragOver = (e: DragEvent<HTMLElement>) => {
    if (busy || !hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (!isWizardDragOver) setIsWizardDragOver(true);
  };

  const handleWizardDragLeave = (e: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.stopPropagation();
    wizardDragCounterRef.current = Math.max(0, wizardDragCounterRef.current - 1);
    if (wizardDragCounterRef.current === 0) {
      setIsWizardDragOver(false);
    }
  };

  const handleWizardDrop = async (e: DragEvent<HTMLElement>) => {
    wizardDragCounterRef.current = 0;
    setIsWizardDragOver(false);
    if (busy || !hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();

    const desktop = getDesktop();
    const rawPaths = Array.from(e.dataTransfer.files)
      .map((f) => desktop.getPathForFile(f))
      .filter(Boolean);
    if (rawPaths.length === 0) return;

    try {
      const imagePaths = await desktop.scanPathsForImages(rawPaths);
      if (imagePaths.length === 0) {
        setError('Nenhuma fotografia compatível encontrada nos itens soltos.');
        return;
      }
      setError(null);
      appendSelectedPaths(imagePaths);
      maybeSuggestAlbumName(suggestFolderNameFromDrop(rawPaths, imagePaths));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao ler as fotografias soltas.');
    }
  };

  const handleCreate = async () => {
    cancelledRef.current = false;
    setConfirmDiscard(false);
    setBusy(true);
    setError(null);
    setCreationStage(selectedPaths.length > 0 ? 'importing' : 'idle');
    setProgress(selectedPaths.length > 0 ? { done: 0, total: selectedPaths.length } : null);
    try {
      const name = albumName.trim() || buildFallbackAlbumName(spec.name);
      const project = createProject(name, spec);
      updateSettings(project, {
        outerMargin,
        photoSpacing,
        symmetricPageMargin,
        panoramicFullBleed,
        frameBorderMM,
        frameBorderColor,
        background: { color: bgColor },
      });

      void usePrefs
        .getState()
        .updatePrefs({
          lastBorderStyle: {
            outerMargin,
            photoSpacing,
            symmetricPageMargin,
            panoramicFullBleed,
            frameBorderMM,
            frameBorderColor,
            backgroundColor: bgColor,
          },
          ...(presetId === 'preset_custom'
            ? {
                lastCustomSpec: {
                  name: spec.name,
                  spreadWidthCM: spec.spreadWidthCM,
                  spreadHeightCM: spec.spreadHeightCM,
                  autoBuildRule: customRule,
                },
              }
            : {}),
        })
        .catch(() => {});

      if (selectedPaths.length > 0) {
        const unsub = getDesktop().onImportProgress((p) => {
          if (!cancelledRef.current) {
            setProgress({ done: p.done, total: p.total });
          }
        });
        let imported: Awaited<ReturnType<ReturnType<typeof getDesktop>['importImages']>>;
        try {
          imported = await getDesktop().importImages(selectedPaths);
        } finally {
          unsub();
        }
        if (cancelledRef.current) return;

        const assets = imported.map((r) => r.asset).filter((a): a is NonNullable<typeof a> => !!a);
        addImages(project, assets);
        if (autoLayout && assets.length > 0) {
          setCreationStage('building');
          setProgress(null);
          const built = await runAutoBuildAsync(project, { mode: 'preset_default' });
          if (cancelledRef.current) return;
          project.spreads = built.spreads;
        }
      }

      if (cancelledRef.current) return;
      onCreated(project);
    } catch (e) {
      if (cancelledRef.current) return;
      setError(e instanceof Error ? e.message : 'Falha ao criar o álbum.');
      setBusy(false);
      setCreationStage('idle');
      setProgress(null);
    }
  };

  const paperLabel =
    PAPER_BG_SWATCHES.find((sw) => sw.color.toLowerCase() === bgColor.toLowerCase())?.label ?? bgColor.toUpperCase();

  const autoLayoutDesc =
    activeRule === 'alternating_1_2'
      ? '1+1 → 2+1 (sobra panorâmica)'
      : activeRule === 'one_per_spread'
        ? '1 panorâmica por lâmina'
        : '1 por página + sobra panorâmica';

  return (
    <div
      className="animate-studio-fade fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={requestClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-album-dialog-title"
        tabIndex={-1}
        className="animate-studio-modal flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#17191f] text-neutral-100 shadow-[0_24px_80px_rgba(0,0,0,0.85)] outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#1a1d24] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 id="new-album-dialog-title" className="text-sm font-semibold text-white">
                Novo Álbum Fotográfico
              </h2>
              <p className="text-[11px] text-neutral-400">
                Escolha o formato da lâmina, ajuste bordas e importe suas fotografias
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="rounded-lg p-1.5 text-neutral-400 transition hover:bg-white/[0.08] hover:text-white"
            title={busy ? 'Cancelar criação' : 'Fechar'}
            aria-label={busy ? 'Cancelar criação do álbum' : 'Fechar assistente'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Formato do Álbum */}
          <section aria-labelledby="wizard-step-format">
            <div className="mb-2.5 flex items-baseline justify-between gap-2">
              <h3 id="wizard-step-format" className="text-xs font-semibold text-neutral-200">
                Formato do Álbum
              </h3>
              <span className="text-[11px] text-neutral-400">Encadernação Lay-Flat · Lâmina Inteira</span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4" role="group" aria-label="Formato do álbum">
              {ALBUM_PRESETS.map((p) => {
                const selected = p.id === presetId;
                const pwPx = px(2 * p.page.widthMM, p.dpi);
                const phPx = px(p.page.heightMM, p.dpi);
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={busy}
                    aria-pressed={selected}
                    aria-label={`Selecionar formato ${p.name}, ${fmtCm(p.spreadWidthCM)} por ${fmtCm(p.spreadHeightCM)}`}
                    onClick={() => setPresetId(p.id)}
                    className={`group flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                      selected
                        ? 'border-amber-500 bg-amber-500/10'
                        : 'border-white/[0.08] bg-[#1c1f27] hover:border-white/20 hover:bg-[#232732]'
                    }`}
                  >
                    <div className="shrink-0">
                      <SpreadMiniature spec={p} active={selected} compact />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className={`text-sm font-semibold whitespace-nowrap ${selected ? 'text-amber-300' : 'text-white'}`}>
                          {p.name}
                        </span>
                        {selected ? (
                          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-500 text-neutral-950">
                            <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 text-[11px] font-medium tabular-nums text-neutral-200 whitespace-nowrap">
                        {fmtCm(p.spreadWidthCM)} × {fmtCm(p.spreadHeightCM)}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] tabular-nums text-neutral-400 whitespace-nowrap">
                        {pwPx} × {phPx} px
                      </div>
                    </div>
                  </button>
                );
              })}

              <button
                type="button"
                disabled={busy}
                aria-pressed={presetId === 'preset_custom'}
                aria-label={`Selecionar formato Personalizado, ${fmtCm(customSpec.spreadWidthCM)} por ${fmtCm(customSpec.spreadHeightCM)}`}
                onClick={() => setPresetId('preset_custom')}
                className={`group flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                  presetId === 'preset_custom'
                    ? 'border-amber-500 bg-amber-500/10'
                    : 'border-dashed border-white/[0.16] bg-[#1a1d24] hover:border-white/25 hover:bg-[#222630]'
                }`}
              >
                <div
                  className={`flex h-8 w-10 shrink-0 items-center justify-center rounded-lg ${
                    presetId === 'preset_custom' ? 'bg-amber-500/20 text-amber-300' : 'bg-white/[0.06] text-neutral-300'
                  }`}
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`text-sm font-semibold whitespace-nowrap ${
                        presetId === 'preset_custom' ? 'text-amber-300' : 'text-white'
                      }`}
                    >
                      Personalizado
                    </span>
                    {presetId === 'preset_custom' ? (
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-500 text-neutral-950">
                        <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] font-medium tabular-nums text-neutral-200">
                    {fmtCm(customSpec.spreadWidthCM)} × {fmtCm(customSpec.spreadHeightCM)}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-neutral-400">
                    {customWidthPx} × {customHeightPx} px
                  </div>
                </div>
              </button>
            </div>

            {presetId === 'preset_custom' ? (
              <div className="mt-3.5 rounded-xl border border-amber-500/25 bg-[#13151a] p-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label htmlFor={customNameId} className="block text-xs">
                    <span className="font-medium text-neutral-300">Nome do formato</span>
                    <input
                      id={customNameId}
                      type="text"
                      value={customName}
                      disabled={busy}
                      maxLength={32}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder="Ex.: 25x25"
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#1a1d24] px-3 py-1.5 text-xs text-white placeholder-neutral-400 transition focus:border-amber-500"
                    />
                  </label>

                  <label htmlFor={customWidthId} className="block text-xs">
                    <span className="font-medium text-neutral-300">Largura aberta (10–120 cm)</span>
                    <input
                      id={customWidthId}
                      type="number"
                      min={10}
                      max={120}
                      step={0.5}
                      value={customWidthInput}
                      disabled={busy}
                      onChange={(e) => setCustomWidthInput(e.target.value)}
                      onBlur={() => setCustomWidthInput(String(customSpec.spreadWidthCM))}
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#1a1d24] px-3 py-1.5 text-xs tabular-nums text-white transition focus:border-amber-500"
                    />
                  </label>

                  <label htmlFor={customHeightId} className="block text-xs">
                    <span className="font-medium text-neutral-300">Altura (10–60 cm)</span>
                    <input
                      id={customHeightId}
                      type="number"
                      min={10}
                      max={60}
                      step={0.5}
                      value={customHeightInput}
                      disabled={busy}
                      onChange={(e) => setCustomHeightInput(e.target.value)}
                      onBlur={() => setCustomHeightInput(String(customSpec.spreadHeightCM))}
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#1a1d24] px-3 py-1.5 text-xs tabular-nums text-white transition focus:border-amber-500"
                    />
                  </label>

                  <label htmlFor={customRuleId} className="block text-xs">
                    <span className="font-medium text-neutral-300">Regra de distribuição</span>
                    <select
                      id={customRuleId}
                      value={customRule}
                      disabled={busy}
                      onChange={(e) => setCustomRule(e.target.value as AutoBuildRule)}
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#1a1d24] px-2.5 py-1.5 text-xs text-white transition focus:border-amber-500"
                    >
                      <option value="two_per_spread">1 por página (2 por lâmina)</option>
                      <option value="alternating_1_2">Alternada (1+1 · 2+1)</option>
                      <option value="one_per_spread">1 panorâmica por lâmina</option>
                    </select>
                  </label>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[11px] tabular-nums text-neutral-400">
                  <span>
                    Resolução calculada a 300 DPI:{' '}
                    <strong className="font-mono text-amber-300">
                      {customWidthPx} × {customHeightPx} px
                    </strong>
                  </span>
                  <span>
                    Página fechada:{' '}
                    <strong className="text-neutral-200">
                      {fmtCm(customSpec.spreadWidthCM / 2)} × {fmtCm(customSpec.spreadHeightCM)}
                    </strong>
                    {' · '}Zona de dobra: <strong className="text-neutral-200">{customSpec.foldBandMM} mm</strong>
                  </span>
                </div>
              </div>
            ) : null}

            {/* Resumo técnico compacto em linha única */}
            <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg bg-[#13151a] px-3.5 py-2 text-[11px] tabular-nums text-neutral-300">
              <span>
                Formato: <strong className="font-semibold text-white">{spec.name}</strong>
              </span>
              <span className="text-neutral-500" aria-hidden="true">·</span>
              <span>
                Dimensões:{' '}
                <strong className="font-semibold text-white">
                  {fmtCm(spec.spreadWidthCM)} × {fmtCm(spec.spreadHeightCM)}
                </strong>{' '}
                <span className="font-mono text-neutral-400">
                  ({px(2 * spec.page.widthMM, spec.dpi)} × {px(spec.page.heightMM, spec.dpi)} px)
                </span>
              </span>
              <span className="text-neutral-500" aria-hidden="true">·</span>
              <span>
                Vinco: <strong className="font-semibold text-white">{fmtMm(spec.foldBandMM)}</strong>
              </span>
              <span className="text-neutral-500" aria-hidden="true">·</span>
              <span className="text-neutral-400">300 DPI · sRGB</span>
            </div>
          </section>

          {/* Bordas & Estilo do Álbum com Prévia Visual ao Vivo */}
          <section aria-labelledby="wizard-step-borders" className="border-t border-white/[0.08] pt-5">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h3 id="wizard-step-borders" className="text-xs font-semibold text-neutral-200">
                Bordas &amp; Estilo do Álbum
              </h3>
              <span className="text-[11px] text-neutral-400">
                Aplicado a todas as lâminas (ajustável depois no editor)
              </span>
            </div>

            <div className="grid items-start gap-5 lg:grid-cols-[1.05fr_1.15fr]">
              {/* Coluna esquerda: 4 presets rápidos + seção expansível de ajuste fino */}
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Presets de borda">
                  {BORDER_PRESETS.map((bp) => {
                    const isActive = activeBorderPresetId === bp.id;
                    return (
                      <button
                        key={bp.id}
                        type="button"
                        disabled={busy}
                        aria-pressed={isActive}
                        aria-label={`Preset de borda ${bp.label}, margem ${bp.outerMargin} mm, ${bp.desc}`}
                        onClick={() => applyBorderPreset(bp)}
                        className={`rounded-lg border px-3 py-2 text-left transition ${
                          isActive
                            ? 'border-amber-500 bg-amber-500/15 text-white'
                            : 'border-white/[0.08] bg-[#1a1d24] text-neutral-300 hover:border-white/20 hover:bg-[#21252e]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold whitespace-nowrap">{bp.label}</span>
                          <span className="text-[11px] font-semibold tabular-nums text-amber-300/90 whitespace-nowrap">
                            {bp.outerMargin} mm
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-neutral-400">{bp.desc}</div>
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#13151a]">
                  <button
                    type="button"
                    disabled={busy}
                    aria-expanded={customBordersOpen}
                    onClick={() => setCustomBordersOpen((v) => !v)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left transition hover:bg-white/[0.03] disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-neutral-200">
                        Personalizar medidas, filete e papel
                      </div>
                      {!customBordersOpen ? (
                        <div className="mt-0.5 truncate text-[11px] tabular-nums text-neutral-400">
                          Margem {fmtMm(outerMargin)} · Espaço {fmtMm(photoSpacing)} ·{' '}
                          {frameBorderMM > 0 ? `Filete ${fmtMm(frameBorderMM)}` : 'Sem filete'} · Papel {paperLabel}
                        </div>
                      ) : null}
                    </div>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-neutral-400 transition-transform duration-150 ${
                        customBordersOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {customBordersOpen ? (
                    <div className="space-y-3.5 border-t border-white/[0.07] p-4 text-xs">
                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label htmlFor={outerMarginId} className="font-medium text-neutral-200">
                            Margem da Lâmina
                          </label>
                          <span className="font-mono text-[11px] font-semibold tabular-nums text-amber-300">
                            {fmtMm(outerMargin)}
                          </span>
                        </div>
                        <input
                          id={outerMarginId}
                          type="range"
                          min={0}
                          max={25}
                          step={0.5}
                          disabled={busy}
                          value={outerMargin}
                          aria-valuetext={fmtMm(outerMargin)}
                          onChange={(e) => setOuterMargin(Number(e.target.value))}
                          className="w-full"
                        />
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label htmlFor={photoSpacingId} className="font-medium text-neutral-200">
                            Espaço entre Fotos
                          </label>
                          <span className="font-mono text-[11px] font-semibold tabular-nums text-amber-300">
                            {fmtMm(photoSpacing)}
                          </span>
                        </div>
                        <input
                          id={photoSpacingId}
                          type="range"
                          min={0}
                          max={15}
                          step={0.5}
                          disabled={busy}
                          value={photoSpacing}
                          aria-valuetext={fmtMm(photoSpacing)}
                          onChange={(e) => setPhotoSpacing(Number(e.target.value))}
                          className="w-full"
                        />
                      </div>

                      {/* Filete na Foto */}
                      <div className="border-t border-white/[0.07] pt-3">
                        <div className="mb-1 flex items-center justify-between">
                          <label htmlFor={frameBorderId} className="font-medium text-neutral-200">
                            Filete na Foto
                          </label>
                          <span className="font-mono text-[11px] font-semibold tabular-nums text-amber-300">
                            {frameBorderMM > 0 ? fmtMm(frameBorderMM) : '0 mm (sem filete)'}
                          </span>
                        </div>
                        <input
                          id={frameBorderId}
                          type="range"
                          min={0}
                          max={4}
                          step={0.2}
                          disabled={busy}
                          value={frameBorderMM}
                          aria-valuetext={frameBorderMM > 0 ? fmtMm(frameBorderMM) : '0 mm (sem filete)'}
                          onChange={(e) => setFrameBorderMM(Number(e.target.value))}
                          className="w-full"
                        />
                        <div
                          className={`mt-2 flex items-center justify-between gap-2 transition-opacity ${
                            frameBorderMM === 0 ? 'pointer-events-none opacity-40' : ''
                          }`}
                          aria-disabled={frameBorderMM === 0}
                        >
                          <span className="text-[11px] text-neutral-400">Cor do filete:</span>
                          <div className="flex items-center gap-1.5" role="group" aria-label="Amostras de cor do filete">
                            {FRAME_BORDER_SWATCHES.map((sw) => {
                              const active = frameBorderColor.toLowerCase() === sw.color.toLowerCase();
                              return (
                                <button
                                  key={sw.color}
                                  type="button"
                                  disabled={busy || frameBorderMM === 0}
                                  aria-pressed={active}
                                  onClick={() => setFrameBorderColor(sw.color)}
                                  title={sw.label}
                                  aria-label={`Cor do filete ${sw.label}`}
                                  className={`h-5 w-5 rounded border transition ${
                                    active ? 'scale-105 border-amber-400' : 'border-white/25 hover:border-white/50'
                                  }`}
                                  style={{ backgroundColor: sw.color }}
                                />
                              );
                            })}
                            <label htmlFor={frameColorId} className="sr-only">
                              Escolher cor personalizada para o filete
                            </label>
                            <input
                              id={frameColorId}
                              type="color"
                              disabled={busy || frameBorderMM === 0}
                              value={frameBorderColor}
                              onChange={(e) => setFrameBorderColor(e.target.value)}
                              title="Escolher cor personalizada para o filete"
                              aria-label="Escolher cor personalizada para o filete"
                              className="h-5 w-6"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Checkboxes */}
                      <div className="space-y-2 border-t border-white/[0.07] pt-3">
                        <label htmlFor={symmetricMarginId} className="flex cursor-pointer items-center gap-2 text-xs text-neutral-200">
                          <input
                            id={symmetricMarginId}
                            type="checkbox"
                            disabled={busy}
                            checked={symmetricPageMargin}
                            onChange={(e) => setSymmetricPageMargin(e.target.checked)}
                            className="h-3.5 w-3.5 rounded accent-amber-500"
                          />
                          <span>Margem simétrica na dobra</span>
                        </label>
                        <label htmlFor={panoramicBleedId} className="flex cursor-pointer items-center gap-2 text-xs text-neutral-200">
                          <input
                            id={panoramicBleedId}
                            type="checkbox"
                            disabled={busy}
                            checked={panoramicFullBleed}
                            onChange={(e) => setPanoramicFullBleed(e.target.checked)}
                            className="h-3.5 w-3.5 rounded accent-amber-500"
                          />
                          <span>Panorâmicas sangradas (sem borda)</span>
                        </label>
                      </div>

                      {/* Cor do Papel / Fundo */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3">
                        <span className="font-medium text-neutral-200">Cor do Papel / Fundo</span>
                        <div className="flex items-center gap-1.5" role="group" aria-label="Amostras de cor do papel">
                          {PAPER_BG_SWATCHES.map((sw) => {
                            const active = bgColor.toLowerCase() === sw.color.toLowerCase();
                            return (
                              <button
                                key={sw.color}
                                type="button"
                                disabled={busy}
                                aria-pressed={active}
                                aria-label={`Cor do papel ${sw.label}`}
                                onClick={() => setBgColor(sw.color)}
                                title={sw.label}
                                className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                                  active
                                    ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                                    : 'border-white/10 bg-[#1e2129] text-neutral-300 hover:border-white/25'
                                }`}
                              >
                                <span
                                  className="inline-block h-3 w-3 rounded-xs border border-white/25"
                                  style={{ backgroundColor: sw.color }}
                                  aria-hidden="true"
                                />
                                <span>{sw.label}</span>
                              </button>
                            );
                          })}
                          <label htmlFor={bgColorId} className="sr-only">
                            Escolher cor personalizada para o papel
                          </label>
                          <input
                            id={bgColorId}
                            type="color"
                            disabled={busy}
                            value={bgColor}
                            onChange={(e) => setBgColor(e.target.value)}
                            title="Escolher cor personalizada para o papel"
                            aria-label="Escolher cor personalizada para o papel"
                            className="h-6 w-6"
                          />
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Prévia Visual ao Vivo */}
              <LiveSpreadPreview
                spec={spec}
                outerMargin={outerMargin}
                photoSpacing={photoSpacing}
                symmetricPageMargin={symmetricPageMargin}
                panoramicFullBleed={panoramicFullBleed}
                frameBorderMM={frameBorderMM}
                frameBorderColor={frameBorderColor}
                bgColor={bgColor}
              />
            </div>
          </section>

          {/* Identificação & Fotografias */}
          <section
            aria-labelledby="wizard-step-photos"
            onDragEnter={handleWizardDragEnter}
            onDragOver={handleWizardDragOver}
            onDragLeave={handleWizardDragLeave}
            onDrop={(e) => void handleWizardDrop(e)}
            className={`border-t border-white/[0.08] pt-5 transition-colors ${
              isWizardDragOver
                ? 'rounded-xl bg-amber-500/[0.06] ring-1 ring-amber-400/60 ring-offset-8 ring-offset-[#17191f]'
                : ''
            }`}
          >
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h3 id="wizard-step-photos" className="text-xs font-semibold text-neutral-200">
                Identificação &amp; Fotografias
              </h3>
              <span className="text-[11px] text-neutral-400">
                {isWizardDragOver
                  ? 'Solte as fotos ou pastas para adicionar à fila'
                  : 'Você também pode arrastar pastas ou fotos para cá'}
              </span>
            </div>

            <div className="grid gap-4 md:grid-cols-[1fr_auto]">
              <label htmlFor={albumNameId} className="block text-xs">
                <span className="font-medium text-neutral-300">Nome do Álbum</span>
                <input
                  id={albumNameId}
                  type="text"
                  value={albumName}
                  disabled={busy}
                  onChange={(e) => {
                    const next = e.target.value;
                    setAlbumName(next);
                    setConfirmDiscard(false);
                    if (autoSuggestedNameRef.current !== null && next.trim() !== autoSuggestedNameRef.current) {
                      autoSuggestedNameRef.current = null;
                    }
                  }}
                  className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#13151a] px-3 py-2 text-sm text-white placeholder-neutral-400 transition focus:border-amber-500"
                  placeholder="Ex.: Casamento Ana & Pedro"
                />
              </label>

              <div className="flex items-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void pickFolder()}
                  title="Selecionar pasta e adicionar suas fotos à fila"
                  className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#1e2129] px-3.5 py-2 text-xs font-semibold text-neutral-200 transition hover:border-white/20 hover:bg-[#242832] disabled:opacity-50"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  Pasta de Fotos…
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void pickFiles()}
                  title="Selecionar arquivos e adicionar à fila"
                  className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#1e2129] px-3.5 py-2 text-xs font-semibold text-neutral-200 transition hover:border-white/20 hover:bg-[#242832] disabled:opacity-50"
                >
                  <ImagePlus className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                  Selecionar Fotos…
                </button>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-400">
              <div className="flex flex-wrap items-center gap-2.5">
                {selectedPaths.length > 0 ? (
                  <>
                    <span className="font-medium tabular-nums text-emerald-300">
                      {selectedPaths.length} foto(s) selecionada(s) para importar.
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setSelectedPaths([])}
                      className="rounded px-1.5 py-0.5 text-[11px] font-medium text-neutral-400 transition hover:bg-white/[0.06] hover:text-neutral-200 disabled:opacity-50"
                    >
                      Limpar seleção
                    </button>
                  </>
                ) : (
                  <span>Você pode importar as fotos agora ou adicioná-las depois no editor.</span>
                )}
              </div>
              <label htmlFor={autoLayoutId} className="flex cursor-pointer items-center gap-2 font-medium text-neutral-200">
                <input
                  id={autoLayoutId}
                  type="checkbox"
                  checked={autoLayout}
                  disabled={busy}
                  onChange={(e) => setAutoLayout(e.target.checked)}
                  className="h-3.5 w-3.5 accent-amber-500"
                />
                <span>Distribuir automaticamente ({autoLayoutDesc})</span>
              </label>
            </div>

            {creationStage !== 'idle' ? (
              <div className="mt-3" role="status" aria-live="polite">
                <div className="mb-1 flex justify-between text-[11px] font-medium text-neutral-300">
                  <span>
                    {creationStage === 'building'
                      ? 'Distribuindo lâminas automaticamente…'
                      : 'Importando fotografias em segundo plano…'}
                  </span>
                  <span className="tabular-nums">
                    {creationStage === 'building'
                      ? `${selectedPaths.length} fotos`
                      : `${progress?.done ?? 0}/${progress?.total ?? selectedPaths.length}`}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  {creationStage === 'building' ? (
                    <div className="h-full w-full animate-pulse bg-amber-500" />
                  ) : (
                    <div
                      className="h-full bg-amber-500 transition-all duration-150"
                      style={{
                        width: `${
                          progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 0
                        }%`,
                      }}
                    />
                  )}
                </div>
              </div>
            ) : null}

            {error ? (
              <div
                role="alert"
                className="mt-3 select-text rounded-lg border border-red-500/30 bg-red-950/50 px-3 py-2 text-xs text-red-200"
              >
                {error}
              </div>
            ) : null}
          </section>
        </div>

        {/* Inline discard confirmation */}
        {confirmDiscard ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-500/30 bg-amber-500/10 px-6 py-3"
          >
            <p className="text-xs font-medium text-amber-100">
              Descartar seleção e configurações deste novo álbum?
            </p>
            <div className="flex items-center gap-2">
              <button
                ref={continueEditingBtnRef}
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="rounded-lg border border-white/15 bg-[#1e2129] px-3.5 py-1.5 text-xs font-semibold text-neutral-100 transition hover:bg-[#262a34]"
              >
                Continuar editando
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700"
              >
                Descartar
              </button>
            </div>
          </div>
        ) : null}

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/[0.08] bg-[#14161b] px-6 py-3.5">
          <span className="text-[11px] tabular-nums text-neutral-400">
            Formato {spec.name} · {fmtCm(spec.spreadWidthCM)} × {fmtCm(spec.spreadHeightCM)} · 300 DPI
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={requestClose}
              className="rounded-lg border border-white/10 bg-[#1e2129] px-4 py-2 text-xs font-semibold text-neutral-300 transition hover:bg-[#262a34] hover:text-white"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreate()}
              className="rounded-lg bg-amber-500 px-6 py-2 text-xs font-semibold text-neutral-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              {creationStage === 'building'
                ? 'Distribuindo lâminas…'
                : busy
                  ? 'Criando Álbum…'
                  : 'Criar Álbum'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
