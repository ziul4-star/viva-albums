import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderOpen,
  Gauge,
  Heart,
  Info,
  Search,
  Settings,
  Star,
  X,
} from 'lucide-react';
import {
  APP_NAME,
  APP_VERSION,
  DONATION_PIX_KEY,
  DONATION_WALLETS,
  GITHUB_ISSUES_URL,
  GITHUB_RELEASES_URL,
  GITHUB_REPO,
  GITHUB_URL,
  LICENSE_NAME,
} from '@/lib/appMeta';
import { getDesktop } from '@/lib/electronApi';
import { usePrefs, type SettingsTab } from '@/lib/prefsStore';

const TABS: { id: SettingsTab; label: string; icon: typeof Settings }[] = [
  { id: 'settings', label: 'Configurações', icon: Settings },
  { id: 'about', label: 'Sobre o App', icon: Info },
  { id: 'donations', label: 'Apoiar / Doações', icon: Heart },
];

const JPEG_QUALITY_PRESETS = [
  { quality: 80, label: '80% Prova Leve' },
  { quality: 92, label: '92% Impressão Lab' },
  { quality: 100, label: '100% Máxima' },
] as const;

function clampQuality(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 92;
  return Math.min(100, Math.max(60, Math.round(value)));
}

export function AppSettingsModal() {
  const settingsTab = usePrefs((s) => s.settingsTab);
  const prefs = usePrefs((s) => s.prefs);
  const loadPrefs = usePrefs((s) => s.loadPrefs);
  const updatePrefs = usePrefs((s) => s.updatePrefs);
  const openSettings = usePrefs((s) => s.openSettings);
  const closeSettings = usePrefs((s) => s.closeSettings);

  const [appInfo, setAppInfo] = useState<{ version: string; electron: string; platform: string } | null>(null);
  const [psBusy, setPsBusy] = useState(false);
  const [psNotice, setPsNotice] = useState<string | null>(null);
  const [localQuality, setLocalQuality] = useState<number>(() => clampQuality(prefs?.defaultJpegQuality));
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setLocalQuality(clampQuality(prefs?.defaultJpegQuality));
  }, [prefs?.defaultJpegQuality]);

  useEffect(() => {
    if (settingsTab === null) return;
    if (!prefs) {
      void loadPrefs();
    }
    if (!appInfo) {
      void getDesktop()
        .getAppInfo()
        .then(setAppInfo)
        .catch(() => {});
    }
  }, [settingsTab, prefs, loadPrefs, appInfo]);

  useEffect(() => {
    if (settingsTab === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeSettings();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsTab, closeSettings]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (settingsTab === null) return null;

  const displayVersion = appInfo?.version || APP_VERSION;
  const invertTimelineWheel = Boolean(prefs?.invertTimelineWheel);
  const photoshopPath = prefs?.photoshopPath ?? null;

  const handleDetectPhotoshop = async () => {
    setPsBusy(true);
    setPsNotice(null);
    try {
      const res = await getDesktop().detectPhotoshop();
      await loadPrefs();
      setPsNotice(
        res.found && res.path
          ? 'Adobe Photoshop detectado e configurado automaticamente.'
          : 'Nenhuma instalação do Adobe Photoshop foi encontrada automaticamente.',
      );
    } finally {
      setPsBusy(false);
    }
  };

  const handlePickPhotoshop = async () => {
    setPsBusy(true);
    setPsNotice(null);
    try {
      const res = await getDesktop().pickPhotoshopExe();
      await loadPrefs();
      if (res.ok && res.path) {
        setPsNotice('Executável do Adobe Photoshop atualizado.');
      }
    } finally {
      setPsBusy(false);
    }
  };

  const handleQualityChange = (next: number) => {
    const clamped = clampQuality(next);
    setLocalQuality(clamped);
    void updatePrefs({ defaultJpegQuality: clamped });
  };

  const handleCopy = async (kind: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(kind);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      // Silencioso caso clipboard não esteja disponível
    }
  };

  const openExternalUrl = (url: string) => {
    void getDesktop().openExternal(url);
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={closeSettings}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Configurações e informações do aplicativo"
        className="flex max-h-[88vh] w-full max-w-[760px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#17191f] text-neutral-100 shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header + Tabs */}
        <div className="border-b border-white/[0.08] bg-[#1a1d24] px-6 pt-4">
          <div className="flex items-center justify-between gap-3 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-amber-600 text-sm font-black text-neutral-950 shadow-[0_2px_10px_rgba(245,158,11,0.3)]">
                V
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">{APP_NAME}</h2>
                <p className="text-[11px] text-neutral-400">Preferências globais, informações e apoio ao projeto</p>
              </div>
            </div>
            <button
              type="button"
              onClick={closeSettings}
              className="rounded-lg p-1.5 text-neutral-400 transition hover:bg-white/[0.08] hover:text-white"
              title="Fechar (Esc)"
              aria-label="Fechar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="-mb-px flex gap-1.5" role="tablist">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = settingsTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => openSettings(tab.id)}
                  className={`flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                    active
                      ? 'border-amber-400 text-amber-300'
                      : 'border-transparent text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {settingsTab === 'settings' ? (
            <div className="space-y-4 text-xs">
              {/* Adobe Photoshop */}
              <section className="rounded-xl border border-white/[0.08] bg-[#1e2129] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">Adobe Photoshop</h3>
                    <p className="mt-0.5 text-[11px] text-neutral-400">
                      Integração para editar fotos diretamente no Photoshop a partir do editor.
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      photoshopPath
                        ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/10 bg-white/[0.05] text-neutral-400'
                    }`}
                  >
                    {photoshopPath ? <CheckCircle2 className="h-3 w-3" /> : null}
                    {photoshopPath ? 'Conectado' : 'Não configurado'}
                  </span>
                </div>

                <div className="mt-3 rounded-lg border border-white/[0.07] bg-[#14161b] px-3 py-2 font-mono text-[11px] text-neutral-300 break-all">
                  {photoshopPath || 'Nenhum executável configurado'}
                </div>

                {psNotice ? (
                  <p className="mt-2 text-[11px] text-amber-300">{psNotice}</p>
                ) : null}

                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={psBusy}
                    onClick={() => void handleDetectPhotoshop()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#252934] px-3 py-1.5 font-semibold text-neutral-100 transition hover:border-white/20 hover:bg-[#2d3240] disabled:opacity-50"
                  >
                    <Search className="h-3.5 w-3.5 text-amber-400" />
                    Detectar automaticamente
                  </button>
                  <button
                    type="button"
                    disabled={psBusy}
                    onClick={() => void handlePickPhotoshop()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#14161b] px-3 py-1.5 font-semibold text-neutral-200 transition hover:border-white/20 hover:bg-[#222630] disabled:opacity-50"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-neutral-400" />
                    Localizar Photoshop.exe…
                  </button>
                </div>
              </section>

              {/* Navegação & Linha do Tempo */}
              <section className="rounded-xl border border-white/[0.08] bg-[#1e2129] p-4">
                <h3 className="text-sm font-bold text-white">Navegação &amp; Linha do Tempo</h3>
                <div className="mt-3 flex items-center justify-between gap-4 rounded-lg border border-white/[0.06] bg-[#14161b] px-3.5 py-3">
                  <div>
                    <div className="font-semibold text-neutral-100">
                      Inverter direção do scroll horizontal com a roda do mouse na linha do tempo
                    </div>
                    <div className="mt-0.5 text-[11px] text-neutral-400">
                      A roda vertical do mouse rola as lâminas horizontalmente; ative para inverter o sentido.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={invertTimelineWheel}
                    onClick={() => void updatePrefs({ invertTimelineWheel: !invertTimelineWheel })}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition ${
                      invertTimelineWheel
                        ? 'border-amber-400/60 bg-amber-500'
                        : 'border-white/15 bg-[#252934]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition ${
                        invertTimelineWheel ? 'translate-x-5.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </section>

              {/* Exportação Padrão */}
              <section className="rounded-xl border border-white/[0.08] bg-[#1e2129] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">Exportação Padrão</h3>
                    <p className="mt-0.5 text-[11px] text-neutral-400">
                      Qualidade inicial aplicada ao abrir o assistente de exportação JPEG (300 DPI).
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
                    <Gauge className="h-3.5 w-3.5" />
                    {localQuality}%
                  </span>
                </div>

                <div className="mt-3 rounded-lg border border-white/[0.06] bg-[#14161b] p-3.5">
                  <div className="grid grid-cols-3 gap-2">
                    {JPEG_QUALITY_PRESETS.map((preset) => {
                      const active = localQuality === preset.quality;
                      return (
                        <button
                          key={preset.quality}
                          type="button"
                          onClick={() => handleQualityChange(preset.quality)}
                          className={`rounded-lg border px-2.5 py-2 text-center text-[11px] font-bold transition ${
                            active
                              ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                              : 'border-white/[0.08] bg-[#1a1d24] text-neutral-300 hover:border-white/20 hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-3">
                    <input
                      type="range"
                      min={60}
                      max={100}
                      step={1}
                      value={localQuality}
                      onChange={(e) => handleQualityChange(Number(e.target.value))}
                      className="w-full accent-amber-500"
                      aria-label="Qualidade JPEG padrão"
                    />
                    <div className="mt-1 flex items-center justify-between text-[10px] text-neutral-500">
                      <span>60%</span>
                      <span>{localQuality >= 96 ? '4:4:4 sem perda de cor' : '4:2:0 otimizado para laboratório'}</span>
                      <span>100%</span>
                    </div>
                  </div>
                </div>

                {/* Últimas pastas */}
                <div className="mt-3 space-y-2">
                  {[
                    { label: 'Última pasta de projetos', dir: prefs?.lastProjectDir ?? null },
                    { label: 'Última pasta de exportação', dir: prefs?.lastExportDir ?? null },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.06] bg-[#14161b] px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-semibold text-neutral-300">{item.label}</div>
                        <div className="truncate font-mono text-[11px] text-neutral-500">
                          {item.dir || 'Nenhuma pasta registrada ainda'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!item.dir}
                        onClick={() => {
                          if (item.dir) void getDesktop().openFolderInExplorer(item.dir, false);
                        }}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-[#1e2129] px-2.5 py-1.5 text-[11px] font-semibold text-neutral-200 transition hover:border-white/20 hover:bg-[#262a34] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                        Abrir no Explorer
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          ) : null}

          {settingsTab === 'about' ? (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-white/[0.08] bg-[#1e2129] p-5">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 text-2xl font-black text-neutral-950 shadow-[0_4px_18px_rgba(245,158,11,0.35)]">
                  V
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-white">{APP_NAME}</h3>
                    <span className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] font-semibold text-neutral-200">
                      v{displayVersion}
                    </span>
                  </div>
                  <div className="mt-1.5 inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                    Projeto Independente · Open Source ({LICENSE_NAME})
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#1e2129] p-4 leading-relaxed text-neutral-300">
                <p>
                  O <strong className="text-white">{APP_NAME}</strong> é um{' '}
                  <strong className="text-amber-300">projeto independente</strong>, gratuito e 100% local (sem nuvem
                  obrigatória), criado para agilizar o fluxo de fotógrafos na diagramação de álbuns e entrega com
                  exportação em qualidade de laboratório (<strong className="text-white">300 DPI</strong>).
                </p>
                <p className="mt-2.5 text-neutral-400">
                  Seus arquivos originais e projetos permanecem sob seu controle total, no seu computador, com
                  integração direta ao Adobe Photoshop.
                </p>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => openExternalUrl(GITHUB_URL)}
                  className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#1e2129] px-4 py-3 text-left transition hover:border-amber-500/40 hover:bg-[#242832]"
                >
                  <div>
                    <div className="font-semibold text-white">GitHub ({GITHUB_REPO})</div>
                    <div className="mt-0.5 text-[11px] text-neutral-400">Código-fonte e documentação</div>
                  </div>
                  <ExternalLink className="h-4 w-4 text-neutral-400" />
                </button>

                <button
                  type="button"
                  onClick={() => openExternalUrl(GITHUB_ISSUES_URL)}
                  className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#1e2129] px-4 py-3 text-left transition hover:border-amber-500/40 hover:bg-[#242832]"
                >
                  <div>
                    <div className="font-semibold text-white">Issues e Sugestões</div>
                    <div className="mt-0.5 text-[11px] text-neutral-400">Reportar bugs ou propor melhorias</div>
                  </div>
                  <ExternalLink className="h-4 w-4 text-neutral-400" />
                </button>

                <button
                  type="button"
                  onClick={() => openExternalUrl(GITHUB_RELEASES_URL)}
                  className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#1e2129] px-4 py-3 text-left transition hover:border-amber-500/40 hover:bg-[#242832]"
                >
                  <div>
                    <div className="font-semibold text-white">Releases</div>
                    <div className="mt-0.5 text-[11px] text-neutral-400">Histórico de versões e downloads</div>
                  </div>
                  <ExternalLink className="h-4 w-4 text-neutral-400" />
                </button>

                <button
                  type="button"
                  onClick={() => openSettings('donations')}
                  className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-left transition hover:border-amber-400/60 hover:bg-amber-500/15"
                >
                  <div>
                    <div className="font-semibold text-amber-200">Apoiar / Doações</div>
                    <div className="mt-0.5 text-[11px] text-amber-300/80">Contribuir com o desenvolvimento</div>
                  </div>
                  <Heart className="h-4 w-4 text-amber-400" />
                </button>
              </div>

              {appInfo ? (
                <div className="pt-1 text-center font-mono text-[11px] text-neutral-500">
                  Electron {appInfo.electron} · Plataforma {appInfo.platform}
                </div>
              ) : null}
            </div>
          ) : null}

          {settingsTab === 'donations' ? (
            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-white/[0.08] bg-[#1e2129] p-4 leading-relaxed text-neutral-300">
                <p>
                  O <strong className="text-white">{APP_NAME}</strong> é um{' '}
                  <strong className="text-amber-300">projeto independente</strong> mantido de forma voluntária e sem
                  mensalidades. Se ele economiza tempo no seu estúdio, qualquer doação ajuda a financiar melhorias
                  contínuas, novas ferramentas e builds desktop.
                </p>
              </div>

              {/* Card Pix */}
              <section className="rounded-xl border border-white/[0.08] bg-[#1e2129] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">Doação via Pix</h3>
                    <p className="mt-0.5 text-[11px] text-neutral-400">Transferência instantânea em reais (BRL)</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy('pix', DONATION_PIX_KEY)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 font-bold text-neutral-950 transition hover:bg-amber-400"
                  >
                    {copiedKey === 'pix' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedKey === 'pix' ? 'Copiado!' : 'Copiar chave Pix'}
                  </button>
                </div>
                <div className="mt-3 rounded-lg border border-white/[0.07] bg-[#14161b] px-3.5 py-2.5 font-mono text-xs text-neutral-100 select-all break-all">
                  {DONATION_PIX_KEY}
                </div>
              </section>

              {/* Carteiras Cripto */}
              <div className="space-y-3">
                {DONATION_WALLETS.map((wallet) => {
                  const isCopied = copiedKey === wallet.id;
                  const isNative = wallet.networkKind === 'native';

                  return (
                    <section
                      key={wallet.id}
                      className="rounded-xl border border-white/[0.08] bg-[#1e2129] p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-white">{wallet.title}</h3>
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                isNative
                                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                  : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                              }`}
                            >
                              {isNative ? 'Rede Nativa (Mainnet)' : 'Rede BSC (BEP-20)'}
                            </span>
                            <span className="rounded border border-white/10 bg-white/[0.05] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-neutral-300">
                              {wallet.coin}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-neutral-400">
                            {wallet.subtitle} · {wallet.network}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleCopy(wallet.id, wallet.address)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-[#252934] px-3 py-1.5 font-semibold text-white transition hover:border-white/20 hover:bg-[#2d3240]"
                        >
                          {isCopied ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 text-amber-400" />
                          )}
                          {isCopied ? 'Copiado!' : 'Copiar'}
                        </button>
                      </div>

                      <div
                        className={`mt-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-[11px] font-semibold ${
                          isNative
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                            : 'border-amber-500/40 bg-amber-500/12 text-amber-200'
                        }`}
                      >
                        <AlertTriangle
                          className={`h-4 w-4 shrink-0 ${isNative ? 'text-emerald-400' : 'text-amber-400'}`}
                        />
                        <span>
                          Confira a rede antes do envio: envie somente pela rede {wallet.network}.
                        </span>
                      </div>

                      <div className="mt-2.5 rounded-lg border border-white/[0.07] bg-[#14161b] px-3.5 py-2.5 font-mono text-xs text-neutral-100 select-all break-all">
                        {wallet.address}
                      </div>
                    </section>
                  );
                })}
              </div>

              {/* Apoio gratuito */}
              <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#1e2129] p-4">
                <div>
                  <div className="font-bold text-white">Apoio gratuito</div>
                  <div className="mt-0.5 text-[11px] text-neutral-400">
                    Compartilhe com colegas fotógrafos ou dê uma estrela no repositório oficial.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openExternalUrl(GITHUB_URL)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#252934] px-3.5 py-2 font-semibold text-white transition hover:border-amber-400/50 hover:bg-[#2d3240]"
                >
                  <Star className="h-3.5 w-3.5 text-amber-400" />
                  Dar uma estrela no GitHub
                </button>
              </section>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
