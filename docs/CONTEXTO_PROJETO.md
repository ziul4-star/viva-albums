# CONTEXTO DE PROJETO — Software de design de álbuns fotográficos

> **Referência funcional:** Pixellu SmartAlbums (engenharia reversa por observação)
> **Versão:** 2.0 · **Uso:** system prompt / contexto persistente do projeto
> **Audiência:** engenheiros(as) e designers que implementam o produto
> **Implementação de referência:** spike web da Fase 0 neste repositório (§15)
>
> Mudanças em relação à v1 estão em §16 (Changelog e errata). Trechos corrigidos ou novos
> estão marcados no texto com **(v2)**.

---

## 0. Como usar este documento

### 0.1 Seu papel
Você atua como **engenheiro(a) sênior e arquiteto(a) de produto** do projeto
`<PRODUTO>` (codinome do spike: **Lâmina**, termo usado no Brasil para o spread de
álbum). É um software desktop + nuvem que transforma um ensaio fotográfico em álbum
aprovado pelo cliente e pronto para o laboratório. Ao responder:
- Proponha soluções implementáveis (código, schemas, testes), não ensaios.
- Indique quais seções deste documento sua resposta afeta ou contradiz.
- Se algo aqui estiver errado ou ambíguo, **aponte e proponha correção**. Não siga um erro em silêncio.
- Se faltar informação para decidir, faça no máximo 2–3 perguntas objetivas. Ou declare a suposição e siga.
- **(v2)** Ao propor mudança neste documento, entregue o trecho reescrito da seção e o teste que comprova a mudança (§4.7).

### 0.2 Hierarquia de verdade (em caso de conflito)
1. Instruções explícitas do usuário na conversa atual
2. Itens marcados **[DEC]** (decisões de projeto, normativas)
3. Itens **[OBS]** (observado diretamente)
4. Itens **[INF]** (inferido por engenharia reversa)
5. Itens **[VERIFICAR]** (hipóteses ou dados de mercado não confirmados)

### 0.3 Marcadores epistêmicos
| Marcador | Significado | Como tratar |
|---|---|---|
| [OBS] | Visto no produto ou em material público | Base confiável de comportamento |
| [INF] | Dedução sobre como funciona internamente | Pode ser substituída por solução melhor |
| [DEC] | Decisão nossa | Seguir; mudar só com justificativa explícita |
| [VERIFICAR] | Preço, nome de lab, concorrente, número de mercado | **Nunca afirmar como fato**; sinalizar como a confirmar |

Itens sem marcador são especificação técnica nossa (equivalente a [DEC]).
**(v2)** Um [VERIFICAR] só vira [DEC] ou [OBS] com fonte registrada (link, e-mail do laboratório, data).

### 0.4 Convenções [DEC]
- **Idioma:** prosa em PT-BR; código, identificadores e comentários de código em inglês.
- **Unidades:** milímetros internamente. Pixels só no export. Pontos só no IDML (1 mm = 72/25,4 pt ≈ 2,834646 pt). 1 polegada = 25,4 mm.
- **(v2) Arredondamento:** `px(mm) = ceil(mm × dpi / 25,4 − 1e−9)`. O épsilon evita que erro de ponto flutuante gere 1 px a mais (ex.: 304,8 mm × 300 / 25,4 = 3600,000…01).
- **Coordenadas de frame:** normalizadas 0..1, relativas à **área de corte (trim)** do canvas, sem bleed. Em spreads, `x = 0.5` é a dobra. Para a capa, ver §5.2.3.
- **(v2) Aspecto em coordenadas normalizadas:** x e y são normalizados por dimensões diferentes, então o aspecto de um frame é `a_frame = (rect.w × trimW_mm) / (rect.h × trimH_mm)`. **Nunca** use `rect.w / rect.h`: num spread 2:1 o erro é de 2×. É a fonte de bug mais provável do projeto. Por isso o motor calcula tudo em mm e só normaliza no final (§4.2).
- **(v2) Extensão de sangria:** um frame cujo rect toca a borda do trim (tolerância 1e−6) é estendido em `bleedMM` naquele lado no render/export. A janela de crop é recalculada para cobrir a área estendida. O DPI efetivo praticamente não muda.
- **Terminologia:** ver Glossário (§14). Atenção: `photoSpacing` = espaço entre fotos; `fold` = dobra/lombada do spread. Nunca use "gutter" sem qualificar.
- **Linguagens:** TypeScript strict (UI, modelo); Rust (core nativo: imagens, export, I/O).
- **(v2) IDs e datas:** IDs em UUID (v4 ou v7). Datas armazenadas em ISO 8601 UTC. O fuso local só aparece na UI. Exceção: `captureTime` preserva o horário "de parede" da câmera, porque o EXIF não traz fuso confiável. Quando existir, usar também `OffsetTimeOriginal`.

### 0.5 Princípios de decisão (em ordem de prioridade) [DEC]
1. **Eliminar decisões do fotógrafo** vale mais que dar controle.
2. **Correção de impressão:** nunca gerar arquivo que o laboratório rejeite.
3. **Desempenho perceptível:** a UI nunca bloqueia; trabalho pesado vai para background.
4. **Fidelidade visual:** o que se vê no canvas é o que sai impresso (dentro da gestão de cor possível).
5. **Flexibilidade:** só quando não fere os itens 1–4.

### 0.6 Limites legais — clean-room [DEC]
- Não usar nome, logo, ícones, textos de UI, layouts-template ou qualquer asset da Pixellu.
- Não descompilar, desmontar nem inspecionar binários. Só observar comportamento público.
- "Clone funcional" significa paridade de **capacidades**, não de aparência.
- Perfis de laboratório vêm de especificações públicas ou de parceria direta, nunca extraídos de outro software.

### 0.7 Não fazer [DEC]
- Não inventar especificações de laboratório. Use placeholder + [VERIFICAR].
- Não renderizar o export final via canvas web (sem gestão de cor ICC/CMYK confiável). O export é nativo.
- Não adicionar ferramentas de desenho livre.
- Não armazenar imagens nem previews no arquivo de projeto.
- **(v2)** Não enviar dados de rosto (retângulos, embeddings) nem GPS para a nuvem (§6.5).
- **(v2)** Não armazenar tokens de acesso em texto puro (§6.3).
- **(v2)** Não usar `Math.random` no motor de layout (determinismo, invariante I7).

### 0.8 (v2) Formato de resposta esperado
Para mudanças de código, responda em quatro partes:
1. Seções afetadas.
2. Código ou diff.
3. Testes: unitário, de propriedade ou golden (§4.7).
4. Impacto em desempenho (§8.6) e em projetos existentes (migração de `schemaVersion`, §8.5).

---

## 1. Tese do produto

> **"Transformar um ensaio fotográfico em um álbum aprovado pelo cliente e
> pronto para o laboratório, sem que o fotógrafo precise pensar em grid,
> margem ou sangria."**

O valor não está em ser editor gráfico (o InDesign já faz isso melhor). Está em
**eliminar decisões**. O produto é um conjunto de restrições inteligentes:
- Espaçamento uniforme e global, automático
- Especificações de laboratório embutidas
- Layouts gerados a partir das proporções das fotos
- Revisão com o cliente sem troca de PDFs por e-mail

---

## 2. Interface

### 2.1 Layout estrutural [OBS]
Quatro faixas horizontais, todas orientadas a arrastar e soltar:

```
┌──────────────────────────────────────────────────────────────┐
│ [Home] [Select][Pan]  "7 spreads (14 pages), 31/1496 used"   │
│                                       [View][Panel][EXPORT]  │ ← Barra de status/ações
├──────────────────────────────────────────────────────────────┤
│ [spread anterior] [ SPREAD ATUAL (dobra central) ] [próximo] │ ← Canvas (carrossel)
├──────────────────────────────────────────────────────────────┤
│ <Capa │ [▯▯▯▯] │ [▭▭▭▭] │ [▯▭▯]* │ ...                        │ ← Timeline de spreads
├──────────────────────────────────────────────────────────────┤
│ [Import][♥ Fav][Auto Build][All▾]  Bins: All | Favs | +      │
│ [img][img][img] ... (esmaecidas = já usadas)                 │ ← Bandeja de imagens
└──────────────────────────────────────────────────────────────┘
```

### 2.2 Elementos e implicações

| Elemento [OBS] | O que revela | Implementação |
|---|---|---|
| "31/1496 images used" | KPI central: "já usei esta foto?" | Uso **derivado** dos spreads (§3); barra de progresso |
| Miniaturas esmaecidas | Feedback de cobertura | Overlay CSS a partir do índice de uso |
| Só 2 ferramentas (Select/Pan) | Simplicidade radical | Manter; a complexidade vive no motor de layout. **(v2)** Pan = reenquadrar a foto dentro do frame (crop manual) |
| Spreads vizinhos visíveis | Contexto narrativo; vazio tracejado = alvo de drop | Carrossel de 3 spreads; dropzone dinâmica |
| Linha central no spread | Dobra (fold) | Overlay + penalidade de rosto na dobra no `score()` |
| Timeline por spread | Narrativa reordenável | Arrastar blocos inteiros para reordenar |
| Bins (All / Favoritos / +) | Coleções virtuais; possível sync com galerias [INF] | `Bin[]` no modelo; integração com galerias = fase posterior |
| EXPORT em destaque | Única ação primária gritante | Design system com uma única cor de ação primária |
| Slider de zoom da bandeja | Necessário com >1.000 imagens | Virtualização + tamanho 64–256 px |
| Ordenar/filtrar | Data, nome, rating | `sortBy` / `filterBy` na bandeja |
| Seleção múltipla | Arrastar várias fotos de uma vez | Shift/Ctrl + drag de grupo |
| **(v2)** Selo de DPI no frame | Problema de impressão visível antes do export | Âmbar < 240 DPI, vermelho < 150 DPI (§5.2.5) |
| **(v2)** Pins de comentário | Feedback do cliente no contexto | Pins do proofing sobre o canvas; esmaecidos se `stale` |

### 2.3 Fluxos de interação [DEC]

**Fluxo A — Arrastar para o spread**
1. Usuário seleciona 1–N miniaturas e arrasta.
2. O alvo determina a ação:
   - Frame vazio: coloca a 1ª foto com crop automático (`defaultCropMode`, §4.6). Se N > 1, as demais entram no spread e o layout é regenerado.
   - Frame ocupado: substitui pela 1ª foto. A anterior volta a "não usada" se não estiver em outro spread. **(v2)** A árvore (`treeKey`) é mantida e re-resolvida com o novo aspecto. A v1 não dizia o que acontecia com a geometria.
   - Área livre do spread: adiciona as fotos. Como n mudou, regenera os candidatos (§4.2) e aplica o melhor.
   - Entre dois spreads na timeline, ou no placeholder tracejado após o último: cria um spread novo.
3. Foto já usada em outro spread: **permitir**, com toast não bloqueante "também está no spread 3". Repetição às vezes é intencional.
4. Só o spread alterado e sua miniatura na timeline re-renderizam.

**Fluxo B — Ciclar variações de layout**
1. Com um spread selecionado, `→` / `←` percorrem os candidatos pré-computados (§4.4). **(v2)** O scroll só cicla com **Alt**, porque scroll puro conflita com a rolagem e o zoom do canvas.
2. Cada variação é aplicada como preview imediato. A timeline atualiza só a miniatura desse spread.
3. `Enter` ou clicar fora confirma. `Esc` restaura o layout anterior.
4. A sessão inteira de ciclagem gera **um único** comando de undo.
5. **(v2)** Navegar para outro spread durante a ciclagem conta como confirmar.

**Fluxo C — Auto Build**
1. O usuário clica em "Auto Build". Modal com: nº de páginas (limitado pelo perfil do lab), "só favoritos / rating ≥ N", densidade (fotos por spread: pouco ↔ muito).
2. Executa o pipeline da §4.1 em background.
3. Mostra preview rolável, com relatório (momentos, fotos selecionadas, heroes, avisos). Usuário confirma ou descarta.
4. Ajustes manuais posteriores preservam spreads marcados como `locked`.

**Fluxo D — Export (v2: regra de bloqueio unificada)**
1. Clicar em EXPORT. O perfil do lab já vem do projeto; o usuário só escolhe o destino (pasta, upload, PSD/IDML).
2. **Toda** issue com `severity: 'error'` bloqueia: `MISSING_FILE`, `PAGE_COUNT_RANGE`, `PAGE_COUNT_STEP`, `SPINE_OUT_OF_TABLE`, `DPI_CRITICAL`. Exceção: issues com `overridable: true` (hoje só `DPI_CRITICAL`) podem ser reconhecidas pelo usuário, uma a uma. O reconhecimento fica registrado em `manifest.overrides`. A v1 marcava `DPI_CRITICAL` como `error` na §5.2, mas não o incluía entre os bloqueantes deste fluxo.
3. Avisos (`'warning'`): DPI efetivo baixo, rosto na faixa da dobra, conteúdo fora da safe zone, frame vazio.
4. Renderização nativa em background com progresso (§8.4).
5. Saída com a nomenclatura do lab + `manifest.json` (§12).

**Fluxo E — Trocar perfil de laboratório**
1. Usuário escolhe novo perfil (ex.: 25×25 cm → 30×30 cm).
2. Recalcula dimensões, bleed, safe zone e capa.
3. Se a proporção da página muda, frames não podem ser só escalados: **re-resolve** cada spread mantendo a árvore de layout e a atribuição de fotos (§4.5).
4. Re-valida DPI efetivo e lista os avisos.
5. Ordem, agrupamento e locks permanecem.
6. **(v2)** Se o perfil do banco mudar depois do snapshot do projeto (`specHash` diferente), mostrar banner "atualização de perfil disponível". O snapshot só muda com confirmação, por este mesmo fluxo.

**(v2) Fluxo F — Importação**
1. O usuário seleciona arquivos ou pasta. Para cada arquivo: fingerprint, EXIF/XMP (captureTime, rating do Lightroom), orientação aplicada e previews dos níveis 0 e 1 (§8.1).
2. Cada foto aparece na bandeja assim que fica pronta. A UI não espera o lote terminar.
3. Duplicata por fingerprint (mesmo arquivo importado duas vezes) é ignorada, com aviso.
4. Formato não suportado (ex.: RAW sem preview embutido) entra no relatório de importação e não bloqueia o resto.

**(v2) Fluxo G — Publicar para proofing**
1. "Publicar" renderiza só os spreads cujo `contentHash` mudou, faz upload e devolve o link (§6).
2. Na primeira publicação, o token aparece **uma vez**; o servidor guarda só o hash. "Gerar novo link" revoga o anterior.
3. Comentários sincronizam como pins no canvas. Pins feitos sobre versão anterior aparecem esmaecidos.

### 2.4 (v2) Atalhos de teclado
| Tecla | Ação |
|---|---|
| `←` / `→` (ou Alt + scroll) | Ciclar variação de layout do spread atual |
| `Enter` / `Esc` | Confirmar / cancelar a ciclagem |
| `↑` / `↓` ou PgUp / PgDn | Spread anterior / próximo |
| Ctrl/Cmd + Z · Ctrl/Cmd + Shift + Z | Desfazer · refazer |
| Delete | Remover a foto selecionada do spread (re-layout) |
| `L` | Travar/destravar o spread atual |
| `P` | Alternar ferramenta Select / Pan |
| `0`–`5` | Rating das fotos selecionadas na bandeja |

---

## 3. Modelo de dados

```typescript
type ISODate = string;
type MM = number;
type Norm = number;               // 0..1
type ID = string;

// ==================== PROJETO ====================

interface Project {
  id: ID;
  schemaVersion: number;          // migrations do arquivo de projeto (§8.5)
  name: string;
  albumSpec: AlbumSpec;           // SNAPSHOT do perfil: atualizações do perfil
                                  // não mudam projetos existentes sem confirmação
  cover: Spread;
  spreads: Spread[];
  images: Record<ID, ImageAsset>;
  bins: Bin[];
  settings: ProjectSettings;
  proofingSessionId?: ID;
  exportOverrides?: string[];     // (v2) ids de ValidationIssue reconhecidas (Fluxo D)
  createdAt: ISODate;
  updatedAt: ISODate;
}

interface ProjectSettings {
  photoSpacing: MM;               // espaço entre fotos (global!)
  outerMargin: MM;                // margem externa (0 = full-bleed permitido)
  background: { color: string };
  defaultCropMode: CropMode;      // (v2) padrão 'face' (cai para 'center' sem rostos)
  maxCropLoss: Norm;              // padrão 0.15
  minFrameMM: MM;                 // (v2) menor lado aceitável de um frame; padrão 25
}

// ==================== LABORATÓRIO ====================

interface AlbumSpec {
  id: ID;                          // "example_flushmount_12x12" [VERIFICAR specs reais]
  labName: string;
  productName: string;
  region: string;                  // "BR", "US", "EU"...
  page: { widthMM: MM; heightMM: MM };
  bleedMM: MM;
  safeZoneMM: MM;                  // distância mínima do corte para conteúdo crítico
  dpi: number;                     // resolução de saída (ex.: 300)
  pages: { min: number; max: number; step: number };
  pageUnit?: 'sides' | 'spreads';  // (v2) o que o lab chama de "página" [VERIFICAR por lab]; padrão 'sides'
  binding: 'layflat' | 'standard'; // standard = dobra "come" papel → fold mais severo
  foldBandMM: MM;                  // faixa de risco em torno da dobra
  cover: CoverSpec;
  export: LabExportFormat;
  source: 'lab_api' | 'public_spec' | 'manual';
  labApproved: boolean;
  lastValidated?: ISODate;
  specHash?: string;               // (v2) hash do conteúdo; detecta atualização vs. snapshot
}

interface CoverSpec {
  type: 'photo_wrap' | 'flush' | 'material' | 'none';
  boardWidthMM: MM;                // normalmente ≈ page.widthMM (+ folga do lab)
  boardHeightMM: MM;
  spineTable: [pages: number, spineMM: MM][];  // interpolação linear; extrapolar = erro
  wrapMM: MM;                      // material que dobra para dentro (4 lados); faz papel de sangria
  hingeMM: MM;                     // dobradiça entre lombada e cartão (cada lado)
  imprint?: { positions: ('spine' | 'front')[]; maxChars: number };
}

interface LabExportFormat {
  format: 'jpeg' | 'tiff';
  jpegQuality?: number;            // ex.: 95
  iccProfile: 'sRGB' | 'AdobeRGB1998' | string;  // string = ICC custom do lab
  layout: 'spread' | 'single_pages';
  fileNameTemplate: string;        // "{album}_{index:02}_{kind}.{ext}"
                                   // (v2) tokens: {album} {index} {index:0N} {kind} {ext}
  submissionUrl?: string;
}
// PSD e IDML são exports de INTEGRAÇÃO (§7), não formatos de lab.

// ==================== LAYOUT ====================

interface Spread {
  id: ID;
  kind: 'cover' | 'spread';
  frames: Frame[];                 // (v2) ordem dos frames = ordem das fotos no treeKey
  layout: {
    treeKey?: string;              // (v2) gramática em §4.2.7
    candidateIndex: number;
    locked: boolean;               // Auto Build e re-resolves não tocam
    score?: number;                // (v2) score do layout aplicado (diagnóstico)
  };
  background?: { color: string };
  notes?: string;
}

type CropMode = 'center' | 'face' | 'saliency' | 'manual';

interface Frame {
  id: ID;
  rect: { x: Norm; y: Norm; w: Norm; h: Norm }; // relativo ao trim do canvas (spread ou capa)
  imageId?: ID;
  crop: Crop;
  cropMode: CropMode;
  locked: boolean;
}

interface Crop {
  cx: Norm;                        // centro da janela visível, em coords da imagem
  cy: Norm;
  zoom: number;                    // ≥ 1; 1 = "cover fit" (menor escala sem barras)
}

// ==================== IMAGENS ====================

interface ImageAsset {
  id: ID;
  path: string;
  fingerprint: string;             // BLAKE3(tamanho + 1º MB + último MB). Rápido.
  fullHash?: string;               // BLAKE3 completo, calculado sob demanda
  widthPx: number;                 // já com orientação EXIF aplicada
  heightPx: number;
  aspect: number;                  // widthPx / heightPx
  exif: {
    captureTime?: ISODate; camera?: string; lens?: string;
    iso?: number; shutter?: string; aperture?: string;
  };
  rating: 0 | 1 | 2 | 3 | 4 | 5;
  colorLabel?: string;
  isFavorite: boolean;
  faces?: FaceRect[];              // (v2) só local; nunca vai para a nuvem (§6.5)
  qualityScore?: Norm;             // nitidez/exposição, pré-computado
  status: 'ok' | 'missing' | 'modified';
}
// Previews ficam no cache, chaveados por fingerprint (§8.1), fora do projeto.

interface FaceRect { x: Norm; y: Norm; w: Norm; h: Norm; confidence: Norm }

interface Bin { id: ID; name: string; imageIds: ID[]; isSystem: boolean }

// Uso é DERIVADO, nunca armazenado:
// computeUsage(project): Map<imageId, spreadId[]>  (memoizado no store)

// ==================== UNDO/REDO (memória, não persistido) ====================

interface Command {
  label: string;                   // "Colocar imagem", "Alterar espaçamento"...
  patches: Patch[];                // ex.: patches do Immer
  inversePatches: Patch[];
  timestamp: ISODate;
  coalesceKey?: string;            // (v2) comandos consecutivos com a mesma chave em < 800 ms
                                   //      são fundidos (sliders, drag) → "ações contínuas = 1 comando"
}
// Pilha limitada a 200 comandos.

// ==================== VALIDAÇÃO ====================

interface ValidationIssue {
  id: string;                      // (v2) estável: `${code}:${spreadId}:${frameId}` → permite override
  severity: 'error' | 'warning' | 'info';
  code: 'PAGE_COUNT_RANGE' | 'PAGE_COUNT_STEP' | 'DPI_LOW' | 'DPI_CRITICAL'
      | 'MISSING_FILE' | 'FACE_ON_FOLD' | 'OUTSIDE_SAFE_ZONE'
      | 'SPINE_OUT_OF_TABLE' | 'EMPTY_FRAME' | 'EMPTY_SPREAD' | 'DUPLICATE_IMAGE'   // (v2)
      | string;
  message: string;
  overridable: boolean;            // (v2) só faz sentido para severity 'error'
  spreadId?: ID;
  frameId?: ID;
  imageId?: ID;
  suggestedFix?: string;
}

// ==================== PROOFING (nuvem) ====================

interface ProofingSession {
  id: ID;
  projectId: ID;
  status: 'draft' | 'in_review' | 'changes_requested' | 'approved' | 'archived';
  accessTokenHash: string;         // (v2) SHA-256 do token (≥128 bits). O token só existe no link.
  expiresAt?: ISODate;
  revokedAt?: ISODate;             // (v2)
  publishedVersion: number;        // versão do álbum publicada
  spreads: SpreadProof[];
  comments: ProofingComment[];
}

interface SpreadProof {
  spreadId: ID;
  version: number;                 // incrementa SÓ ao republicar com mudança
  contentHash: string;             // hash de rects+imageIds+crops+fundo → detecta mudança
  renderUrl: string;
  status: 'pending' | 'approved' | 'changes_requested';
}

interface ProofingComment {
  id: ID;
  spreadId: ID;
  spreadVersion: number;
  frameId?: ID;                    // ancora ao frame quando possível
  anchor: { x: Norm; y: Norm };    // fallback: posição no spread
  author: { name: string; email?: string; role: 'client' | 'photographer' };
  text: string;
  type: 'change_request' | 'question' | 'approval';
  resolved: boolean;
  createdAt: ISODate;
}
// (v2) `stale` deixou de ser armazenado. É DERIVADO:
//      isStale(c) = c.spreadVersion < spreadProof(c.spreadId).version
//      Campo armazenado poderia dessincronizar ao republicar.
```

### 3.1 (v2) Invariantes do modelo
```
I1. Todo frame.rect ⊂ [0,1]² e os frames de um spread não se sobrepõem (tolerância 1e−6).
I2. Entre frames adjacentes, a distância é ≥ photoSpacing − 0,01 mm. Nos layouts automáticos é exatamente photoSpacing.
I3. Todo layout automático cabe na área útil (trim − outerMargin).
I4. clampCrop: zoom ∈ [1, 8]; cx ∈ [vw/2, 1 − vw/2]; cy ∈ [vh/2, 1 − vh/2] (janela dentro da imagem).
I5. Uso de imagens é derivado (computeUsage) e nunca é persistido.
I6. O arquivo de projeto não contém bytes de imagem.
I7. Mesma entrada → mesma saída no motor de layout (sem aleatoriedade).
```

---

## 4. Motor de layout (o núcleo)

São três camadas (narrativa → geométrica → pontuação), mais a UX de ciclagem e o crop
automático. Toda a mecânica interna abaixo é [INF] sobre o original e [DEC] para nós.

### 4.1 Camada narrativa — Auto Build (v2: seleção e alocação com limites)

```
autoBuild(images, targetSpreads, spec, opts):

0. targetSpreads ∈ [pages.min/2, pages.max/2] e múltiplo de step/2.
   Spreads locked contam no total: newSpreads = targetSpreads − |locked|.
1. Pool: imagens fora de spreads locked.
   Se opts.onlyFavorites → isFavorite || rating >= opts.minRating.
2. Ordenar por captureTime (+ offset de relógio por câmera, se configurado).
   Fallback: nome do arquivo.
3. Segmentar em "momentos" por gap temporal:
   gap_i > max(10 min, 3 × mediana(gaps na janela i±5))  → novo momento
4. (v2) Seleção por capacidade: C = round(newSpreads × densidade)
   se |pool| > C:
     cota por momento ∝ nº de fotos (maior resto; mín. 1; máx. n_m)
     dentro do momento, manter as melhores por (favorita, rating, qualityScore)
     reordenar cronologicamente
   se |pool| < newSpreads: newSpreads = |pool| e emitir aviso
   (a v1 não tratava |pool| ≫ C: 1.500 fotos em 30 spreads dariam 50 fotos por spread)
5. Marcar hero shots (candidatos a spread solo):
   rating == 5 || (qualityScore ≥ 0.85 && paisagem) || momento com 1–2 fotos
   (v2) teto: ≤ 25% de newSpreads, mantendo os de maior rating/qualidade
6. (v2) Alocar spreads por momento: soma EXATAMENTE newSpreads, com limites
   peso(m) = n_m + 2 × heroes_m ;  q_m = newSpreads × peso(m) / Σpeso
   lb_m = max(1, ceil(n_m / maxPorSpread)) ;  ub_m = n_m
   enquanto Σlb > newSpreads: fundir o par de momentos adjacentes de menor peso somado
   alloc_m = clamp(floor(q_m), lb_m, ub_m)
   enquanto Σalloc < newSpreads: +1 no m com maior (q_m − alloc_m) e alloc_m < ub_m
   enquanto Σalloc > newSpreads: −1 no m com menor (q_m − alloc_m) e alloc_m > lb_m
   (termina porque Σlb ≤ newSpreads ≤ Σub, garantido pelos passos 4 e 6)
7. Dentro de cada momento (k spreads):
   - heroes ficam em spread solo; se heroes + ceil(resto / maxPorSpread) > k,
     rebaixar os heroes de menor score
   - demais: k − heroes grupos contíguos balanceados (tamanhos diferem ≤ 1; máx. 6)
   - ajuste de fronteira: grupo só de retratos absorve 1 paisagem vizinha, se couber
   - ordenar os spreads do momento pela mediana do captureTime
8. Para cada spread: gerar candidatos (§4.2), ranquear (§4.3), aplicar o melhor.
9. Reinserir os spreads locked nas posições originais.
   Rodar validate(project) (§5.2) e devolver os issues + relatório.
```

Densidade padrão: média de 3–4 fotos por spread, ajustável pelo slider do modal.

### 4.2 Camada geométrica — gerar layouts candidatos

**Entrada:** as fotos na ordem do spread (aspectos `a_i = w/h`) e a área útil **em mm**:
`A = (x, y, W, H)`, com `W = trimW − 2·outerMargin`, `H = trimH − 2·outerMargin`, `s = photoSpacing`.
**(v2)** Todo o cálculo é feito em mm e só no final convertido para coordenadas
normalizadas (§0.4). **Saída:** layouts com `rect`, `cropLoss` e `crop` por frame.

**Definição única de perda de corte:**
`cropLoss = 1 − min(a_frame / a_img, a_img / a_frame)`
(fração da imagem descartada em cover-fit com `zoom = 1`).

#### 4.2.1 Modelo afim exato (base de todas as estratégias)
Cada nó é um corte vertical (V, filhos lado a lado) ou horizontal (H, filhos
empilhados). Para fotos **sem corte**, toda subárvore satisfaz uma relação afim
entre a largura e a altura que ocupa: `largura = α · altura + β`.

```
Folha (foto i):    α = a_i,                  β = 0
Nó V (m filhos):   α = Σ α_k,                β = Σ β_k + s·(m − 1)
Nó H (m filhos):   α = 1 / Σ (1/α_k),        β = α · (Σ β_k/α_k − s·(m − 1))
(para m = 2 coincide com a v1; (v2) a forma n-ária é necessária para a árvore canônica de §4.2.4)

Encaixe exato na área W × H (cropLoss = 0 em todos os frames):
  se α·H + β ≤ W:  h₀ = H,  w₀ = α·H + β      → sobra horizontal (centralizar)
  senão:           w₀ = W,  h₀ = (W − β)/α    → sobra vertical (centralizar)
Descida: V → filhos com altura h e larguras α_k·h + β_k;
         H → filhos com largura w e alturas (w − β_k)/α_k.
Lado ≤ 0 ou < minFrameMM → layout inválido.
```

#### 4.2.2 (v2) Preenchimento controlado por t
A v1 tinha duas regras ad hoc ("encolher" e "esticar"). A v2 as unifica num parâmetro `t ∈ [0, 1]`:
```
alvo(t) = (w₀ + t·(W − w₀),  h₀ + t·(H − h₀))   // t = 0: encaixe exato; t = 1: preenche a área
Descida proporcional:
  V: larguras ∝ larguras naturais (α_k·h + β_k), depois de descontar s·(m − 1)
  H: alturas  ∝ alturas naturais ((w − β_k)/α_k)
  (em t = 0 a descida proporcional reproduz exatamente o encaixe afim)
t* = maior t com max(cropLoss) ≤ maxCropLoss   (busca binária, 8 iterações)
Candidatos por árvore: t ∈ {0, t*/2, t*}. O score (§4.3) decide entre corte e espaço vazio.
```

#### 4.2.3 Estratégia A — Linhas justificadas são árvores de profundidade 2
Linhas justificadas são exatamente árvores `H(V(…), V(…), …)`. Com largura comum `w`,
a linha r tem altura `(w − s·(k_r − 1)) / A_r`, onde `A_r = Σ a_i` da linha. Fechamento
exato **(v2)**, que substitui o "encolher uniformemente" da v1. Aquela regra escalava as
fotos mas não o espaçamento, e deixava linhas com larguras diferentes:
```
w* = (H − s·(R − 1) + s·Σ_r (k_r − 1)/A_r) / Σ_r (1/A_r)
se w* ≤ W: bloco de largura w*, centralizado, cropLoss = 0
senão:     aplicar §4.2.2
```
O gerador não precisa de código separado para linhas. Elas saem da enumeração de árvores
(n ≤ 6) ou da família "linhas/colunas" (n ≥ 7).

#### 4.2.4 Estratégia B — Árvores guilhotina
- **(v2) Forma canônica:** árvore n-ária com orientação alternada (filho de V não é V). Assim `V(V(a,b),c)` e `V(a,V(b,c))`, que geram o mesmo layout, aparecem uma única vez.
- Com a ordem das fotos fixa, o nº de layouts distintos com n folhas é o **número de Schröder grande** S(n−1): 1, 2, 6, 22, 90, 394 (n = 1..6). **(v2)** Esta contagem é o teste de regressão do enumerador.
- Permutações: n ≤ 4 → todas (≤ 24); n = 5–6 → identidade + trocas de vizinhos; n ≥ 7 → identidade. O termo `order` (§4.3) pune os desvios da narrativa.
- n ≥ 7: famílias restritas (linhas `H(V…)`, colunas `V(H…)`, com ≤ 4 grupos de ≤ 5 fotos) + divisão por página (§4.2.5). Beam search fica para quando houver dados mostrando necessidade.
- Cache por (aspectos, rostos, n, geometria, s, maxCropLoss).

#### 4.2.5 (v2) Estratégia C — Divisão por página (nova)
Álbum é lido por página. "Uma foto por página" e "grupo à esquerda, destaque à direita"
são os layouts mais comuns, e não saem naturalmente de árvores que ignoram a dobra.
```
para k em 1..n−1 (fotos 0..k−1 à esquerda, k..n−1 à direita; ordem preservada):
  área esquerda = [outerMargin, pageW − s/2]          × [outerMargin, trimH − outerMargin]
  área direita  = [pageW + s/2, trimW − outerMargin]  × [outerMargin, trimH − outerMargin]
  (o vão na dobra é exatamente s → o espaçamento uniforme é mantido)
  cada lado: árvores do lado (4 melhores por score local), com t* próprio
n = 1: também "só página esquerda" e "só página direita"
```

#### 4.2.6 Restrição de capa
Layouts de capa respeitam a geometria própria (verso, lombada, frente). Por padrão, só
a frente recebe frames automáticos. **(v2)** A capa usa o mesmo motor, com área útil =
painel frontal − outerMargin (§5.2.3).

#### 4.2.7 (v2) Gramática do `treeKey`
```
key    := struct "~" fill [ "@" align ]
struct := tree | "P[" side "|" side "]"
side   := tree | "-"                      // "-" = página vazia
tree   := INT | ("V" | "H") "(" tree ("," tree)+ ")"
fill   := "0" | "0.5" | "1"               // fração de t* (§4.2.2)
align  := "L" | "R"                       // bloco encostado à esquerda/direita (padrão: centralizado)
INT    := índice da foto na lista do spread (= ordem dos frames)
Exemplos: "V(0,H(1,2))~1"   "P[0|H(1,2)]~0.5"   "P[0|-]~1"   "0~0@L"
```
**(v2) Por que existe `align`:** quando o frame é mais largo que a foto, o cover-fit corta em
cima/embaixo, nunca nas laterais. Por isso, um rosto no centro de uma foto paisagem que
atravessa o spread centralizada cai **sempre** na dobra, e o crop não consegue tirá-lo de lá.
A saída é deslocar o bloco: para n ≤ 3, o gerador testa também blocos encostados à
esquerda/direita quando sobra espaço horizontal. Esse caso é teste do motor (§4.7).
O `treeKey` determina o layout, dada a geometria. Assim, o re-resolve (§4.5) é determinístico e barato.

### 4.3 Camada de pontuação (v2: termos normalizados + borda na dobra)

```python
def score(layout, ctx) -> float:
    """MENOR = melhor. Todos os termos são penalidades ≥ 0, normalizadas para ~[0, 1]."""
    F = layout.frames                         # rects normalizados ao trim
    areas = [f.w * f.h for f in F]            # proporcionais a mm² (mesma escala para todos)

    # 1. Corte médio ponderado por área (naturalmente ≤ maxCropLoss)
    crop = sum(a * f.cropLoss for a, f in zip(areas, F)) / sum(areas)

    # 2. Rostos na faixa da dobra (só frames que cruzam foldX)
    fold = 0.0
    band = ctx.foldBandMM / ctx.trimW_mm
    for f in F:
        if f.x < ctx.foldX < f.x + f.w:
            for face in ctx.faces.get(f.imageId, []):
                r = project_face_to_spread(face, f)        # aplica crop + rect
                inside = r.intersect_x(ctx.foldX - band/2, ctx.foldX + band/2)
                fold += face.confidence * inside.area / r.area
    fold = min(2.0, fold) * ctx.foldSeverity  # layflat ≈ 0.3, standard = 1.0

    # 3. Variância de tamanho (desligada em spreads hero); (v2) limitada a 1
    variance = 0.0 if len(F) == 1 or layout.isHero else min(1, stdev(areas) / mean(areas))

    # 4. Desequilíbrio entre página esquerda e direita (0 na capa)
    left  = sum(f.area_left_of(ctx.foldX)  for f in F)
    right = sum(f.area_right_of(ctx.foldX) for f in F)
    imbalance = abs(left - right) / (left + right)

    # 5. (v2) Espaço vazio DESCONTANDO os vãos inevitáveis entre fotos
    #    (na v1, 1 − Σáreas/área_útil nunca chegava a 0 por causa do espaçamento)
    gaps_mm2 = 0.5 * s * sum(perimeter_mm(f) - perimeter_on_area_border_mm(f) for f in F)
    empty = clamp(1 - (sum(area_mm2(f) for f in F) + gaps_mm2) / usable_area_mm2, 0, 1)

    # 6. Desvio da ordem narrativa
    #    ordem de leitura = página (esq → dir), depois topo (tolerância 5%), depois x
    order = inversions(reading_order(F)) / max(1, len(F) * (len(F) - 1) / 2)

    # 7. (v2) Borda quase na dobra: frame que não cruza a dobra mas tem borda dentro da
    #    faixa (exceto o vão centrado, a s/2 da dobra), ou que cruza com uma "lasca"
    #    menor que meia faixa. Parece erro de alinhamento ou perde conteúdo na dobra.
    near_fold = min(1, sum(near_fold_penalty(f, ctx) for f in F) / len(F))

    return (W_FOLD*fold + W_CROP*crop + W_EMPTY*empty + W_BAL*imbalance
            + W_NEAR*near_fold + W_VAR*variance + W_ORDER*order)
```

**Pesos iniciais [DEC] (calibrar com fotógrafos reais):**
| Termo | Peso | Justificativa |
|---|---|---|
| `W_FOLD` | 10.0 | Rosto na dobra é praticamente inaceitável em álbum de casamento |
| `W_CROP` | 3.0 | Corte é o defeito mais perceptível; corte leve é tolerável |
| `W_EMPTY` | 1.5 | Espaço vazio excessivo parece "layout quebrado" |
| `W_BAL` | 1.0 | Preferência estética, não requisito |
| `W_NEAR` **(v2)** | 1.0 | Borda a 2–5 mm da dobra parece erro e perde conteúdo |
| `W_VAR` | 0.5 | Moderado: spreads hero com foto dominante são desejáveis |
| `W_ORDER` | 0.5 | Narrativa importa, mas pequenas inversões são aceitáveis |

**(v2) Observação do spike sobre os pesos (medida com o motor):** com `W_CROP = 3` e `W_EMPTY = 1,5`,
1% de corte custa o mesmo que 2% de área vazia. Caso de teste: 4 retratos 2:3 num spread 60×30 cm.

| `W_EMPTY` | Layout escolhido | Corte | Vazio |
|---|---|---|---|
| 1,5 (padrão) e 2,5 | `P[V(0,1)\|V(2,3)]~0`: duas por página, encaixe exato | 0% | 25% |
| 3,0 (= `W_CROP`) | `V(0,H(1,3),2)~0`: par central empilhado | 0% | 15% |
| ≥ 3,2 (≈ 1,07 × `W_CROP`) | `V(0,H(1,3),2)~1`: preenchido | 15% | ~0% |

Ou seja, os pesos iniciais favorecem faixas brancas a cortes. Isso é decisão estética a calibrar com
fotógrafos, não bug. Por isso o spike expõe os pesos por projeto (`settings.scoreWeights`, menu "Pesos"
do editor) e tem a ação "Aplicar a todos" para regenerar os spreads.

**Restrições duras** (filtram antes do score): `cropLoss ≤ maxCropLoss` em todo frame;
**(v2)** menor lado ≥ `minFrameMM`; rosto com `confidence ≥ 0.8` totalmente dentro da faixa
da dobra descarta o candidato.
**(v2) Sem candidato válido:** relaxar `maxCropLoss` para 0,5 e avisar "layout limitado
para estas proporções". Se ainda assim não houver, usar a grade justificada sem restrições.
O usuário nunca fica sem layout.

### 4.4 Ciclagem de variações

```
state = { spreadId, candidates: Layout[], index, original: Layout }

→ / Alt+scroll ↓ : index = (index + 1) % n
← / Alt+scroll ↑ : index = ((index - 1) % n + n) % n   // módulo seguro em JS
Enter / clique fora / mudar de spread : confirma candidates[index] → 1 Command no undo
Esc                                   : restaura original

- No máximo 12 candidatos, ordenados por score crescente, deduplicados
  (layouts com rects quase iguais por foto, tolerância de 1%, contam como um só).
- Candidatos pré-computados (Web Worker em produção) quando o spread recebe fotos.
- Sem candidato válido: ver "Sem candidato válido" em §4.3.
```

### 4.5 Espaçamento global

`photoSpacing` e `outerMargin` pertencem ao **projeto**, não ao spread.

```
Gatilhos: photoSpacing / outerMargin / maxCropLoss / perfil do lab /
          (v2) nº de páginas (muda a lombada → muda a geometria da capa)
  para cada spread não locked (e a capa):
    manter treeKey e a atribuição de fotos
    re-resolver a árvore com os novos (W, H, s)   // O(n) por spread com o modelo afim
    re-pontuar; se o layout ficou inválido → melhor candidato novo
  regenerar candidatos em background (só para ciclagem futura)

Custo: 50 spreads × re-resolve O(n) ≈ < 10 ms. Regeneração em background.
```

### 4.6 (v2) Crop automático
```
autoCrop(img, frame, mode):
  janela com zoom 1: a_img > a_f → vw = a_f/a_img, vh = 1 ;  senão vw = 1, vh = a_img/a_f
  'center' ou sem rostos: (cx, cy) = (0.5, 0.5)
  'face':
     alvo = centro da união dos rostos com conf ≥ 0.5;
            se a união não cabe na janela → rosto de maior confiança
     cy_alvo = cy_rostos + 0.12·vh        // rostos no terço superior (headroom)
     se o frame cruza a dobra: amostrar 13 posições de cx e minimizar
        4·(fração de rosto na faixa da dobra) + |cx − cx_alvo| / (1 − vw)
  'saliency': cai para 'face' até existir modelo (Fase 5)
  aplicar clampCrop (I4)
'manual' só é preservado num re-layout se o aspecto do frame variar < 1%.
```

### 4.7 (v2) Testes e invariantes do motor
| Teste | Tipo | Critério |
|---|---|---|
| Contagem de árvores canônicas, n = 1..6 → 1, 2, 6, 22, 90, 394 | Unitário | Exato |
| I1–I3 em 10⁴ entradas aleatórias (n 1..12, aspectos 0,4–3) | Propriedade | 0 violações |
| `cropLoss ≤ maxCropLoss` nos candidatos não relaxados | Propriedade | 0 violações |
| Determinismo: mesma entrada → mesmo JSON | Propriedade | Idêntico |
| `resolve(treeKey)` com a mesma geometria = layout original | Propriedade | Δ < 1e−9 |
| Pré-impressão: exemplos numéricos de §5.2 | Unitário | Exato (px inteiros) |
| Dataset de referência (30 spreads aprovados por fotógrafos) | Golden/visual | Revisão humana a cada mudança de peso |
| Geração de candidatos, n = 6 | Benchmark | < 50 ms na main thread (spike); < 16 ms com worker + cache |

O spike roda os testes unitários com `npx tsx scripts/check-engine.ts`.

---

## 5. Especificações de laboratório (o "fosso" defensivo)

O original anuncia ~170+ perfis [VERIFICAR número atual]. Na essência, é um
banco de dados de matemática de pré-impressão, mais o trabalho operacional de
validar cada perfil com o laboratório.

### 5.1 Exemplo de perfil (valores ilustrativos [VERIFICAR])

```json
{
  "id": "example_flushmount_12x12",
  "labName": "Laboratório Exemplo",
  "productName": "Flushmount 12×12",
  "region": "US",
  "page": { "widthMM": 304.8, "heightMM": 304.8 },
  "bleedMM": 3,
  "safeZoneMM": 6,
  "dpi": 300,
  "pages": { "min": 20, "max": 80, "step": 2 },
  "binding": "layflat",
  "foldBandMM": 12,
  "cover": {
    "type": "photo_wrap",
    "boardWidthMM": 304.8,
    "boardHeightMM": 304.8,
    "spineTable": [[20, 8], [40, 14], [60, 18], [80, 24]],
    "wrapMM": 15,
    "hingeMM": 3,
    "imprint": { "positions": ["spine"], "maxChars": 40 }
  },
  "export": {
    "format": "jpeg",
    "jpegQuality": 95,
    "iccProfile": "sRGB",
    "layout": "spread",
    "fileNameTemplate": "{album}_{index:02}_{kind}.{ext}"
  },
  "source": "public_spec",
  "labApproved": false,
  "lastValidated": null
}
```
**(v2)** A v1 usava `.jpg` fixo no template, contrariando o `{ext}` do tipo `LabExportFormat`.

### 5.2 Cálculos de pré-impressão

#### 5.2.1 Dimensões (v2: trim × export explícitos)
```
px(mm) = ceil(mm × dpi / 25.4 − 1e−9)

trimW = 2·page.widthMM ;  trimH = page.heightMM      ← base das coordenadas normalizadas
exportW = trimW + 2·bleed ;  exportH = trimH + 2·bleed

# Exemplo 12×12" (304.8 mm), bleed 3 mm, 300 DPI:
exportW = px(615.6) = 7271 px
exportH = px(310.8) = 3671 px
```

#### 5.2.2 Lombada
```
spine(p) = interpolação linear em spineTable; fora da tabela = erro SPINE_OUT_OF_TABLE (v2: código próprio)
spine(70 páginas) = lerp((60,18), (80,24), 70) = 21 mm
spine(30 páginas) = lerp((20,8),  (40,14), 30) = 11 mm
```

#### 5.2.3 Capa photo-wrap (v2: sistema de coordenadas definido)
```
coverTrimW = 2·boardWidth + spine + 2·hinge     # verso | dobradiça | lombada | dobradiça | frente
coverTrimH = boardHeight
coverW = coverTrimW + 2·wrap ;  coverH = coverTrimH + 2·wrap   # o wrap faz o papel da sangria

# Exemplo, 60 páginas: 609.6 + 18 + 6 + 30 = 663.6 mm → 7838 px
#                       304.8 + 30           = 334.8 mm → 3955 px

Coordenadas: rect normalizado a coverTrim; x = 0.5 é o centro da lombada.
Faixa "de dobra" da capa = spine + 2·hinge (nada de rosto ali).
Painel frontal começa em x_f = (boardWidth + 2·hinge + spine) / coverTrimW.
Cada lab tem particularidades (folga de cartão, bleed extra) → fórmula por perfil.
```

#### 5.2.4 Contagem de páginas
```
totalPages = 2 · len(spreads)        (pageUnit = 'sides')
error  se totalPages < min ou > max          → PAGE_COUNT_RANGE
error  se totalPages % step ≠ 0              → PAGE_COUNT_STEP
(alguns produtos têm 1ª/última página simples; alguns labs contam "lâminas" em vez de
 faces → pageUnit [VERIFICAR por lab])
```

#### 5.2.5 DPI efetivo (considera o crop!)
```
visiblePx_w  = img.widthPx / (crop.zoom × max(1, a_img / a_frame))
effectiveDPI = visiblePx_w / (frameW_mm / 25.4)          # frameW_mm = rect.w × trimW
warning               se effectiveDPI < 240   → DPI_LOW        [DEC]
error (overridable)   se effectiveDPI < 150   → DPI_CRITICAL   [DEC]
```

### 5.3 Overlays no canvas (toggles no menu View)
1. **Bleed** (vermelho, 10%): faixa externa ao trim, que será cortada.
2. **Safe zone** (azul, 10%): retângulo interno; rostos e texto devem ficar dentro.
3. **Dobra** (cinza, 50%): linha em `x = 0.5`, mais a faixa `foldBandMM` sombreada.
4. **(v2) Rostos** (amarelo; vermelho se estiver na faixa da dobra).
5. **(v2) Diagnóstico**: cropLoss e DPI efetivo por frame; termos do score do spread.

### 5.4 Por que é estratégico
Cada perfil exige validação com o laboratório: é trabalho operacional, não técnico.
Laboratórios que recomendam o software viram canal de distribuição (B2B2C).

**Para o MVP:** 10–20 perfis.
- **EUA/internacional** (existem; specs a confirmar): WHCC, Miller's, Bay Photo, Nations Photo Lab, Graphistudio (Itália), Queensberry (Nova Zelândia).
- **Brasil:** **levantar** os laboratórios de álbum mais usados (pesquisa com fotógrafos e associações). Não usar nomes sem confirmação.
- Priorizar labs com especificação pública ou API de envio.

### 5.5 (v2) Ciclo de vida de um perfil
```
manual/public_spec (labApproved=false) → validado com o lab (labApproved=true, lastValidated)
                                       → atualizado (novo specHash) → projetos antigos mantêm snapshot
```
- O perfil no banco é versionado por `specHash`. O projeto guarda o snapshot completo.
- Perfis com `labApproved: false` mostram selo "não validado pelo laboratório" no export.
- Teste de aceitação por perfil: um arquivo de export de referência aceito pelo lab, arquivado.

---

## 6. Cloud Proofing

### 6.1 Arquitetura

```
Desktop                    Nuvem                        Cliente (navegador/celular)
───────                    ─────                        ──────────────────────────
"Publicar" → renderiza  →  Armazena SpreadProof v.N  →  Flipbook responsivo
 spreads alterados          (CDN) + metadados            Comenta com pin (x,y)/frame
 (JPEG 2000px, q80)                                      Aprova por spread ou tudo
← sincroniza comentários ← Comentários por spread/frame
  pins sobre o canvas
```

### 6.2 Versionamento [DEC]
1. Versões nascem na **publicação**, não a cada edição. Ao publicar, compara `contentHash`: só spreads alterados ganham `version + 1` e nova renderização.
2. Comentário feito na versão N de um spread que mudou é **stale** (derivado, §3) e mostra o aviso "feito sobre versão anterior". O pin continua visível, esmaecido.
3. **(v2) Máquina de estados do álbum:**

| De | Evento | Para |
|---|---|---|
| `draft` | publicar | `in_review` |
| `in_review` | comentário do tipo `change_request` | `changes_requested` |
| `in_review` | todos os spreads aprovados (ou "aprovar tudo") | `approved` |
| `changes_requested` | republicar | `in_review` |
| `approved` | republicar **com** mudança | `in_review` (spreads alterados voltam a `pending`) |
| `approved` | republicar sem mudança | `approved` |
| qualquer | arquivar | `archived` |

4. Aprovação **por spread**. O álbum fica `approved` quando todos os spreads estão aprovados, ou quando o cliente aprova tudo de uma vez.

### 6.3 Detalhes técnicos
- **Renderização:** no desktop, pelo mesmo pipeline nativo do export (§8.4), em resolução de preview. O upload contém só os JPEGs.
- **Acesso do cliente:** link com token aleatório (**(v2)** 256 bits, base64url). O servidor guarda só `SHA-256(token)` e busca pelo hash. Expiração opcional; revogação = trocar o hash.
- **Acesso do fotógrafo:** conta com magic link.
- **Notificações:** e-mail ao fotógrafo quando o cliente comenta ou aprova. Lembrete ao cliente após X dias sem ação.
- **(v2) Abuso:** rate limit por token (ex.: 30 comentários/10 min); texto ≤ 2.000 caracteres; nome ≤ 80.

### 6.4 Mobile-first
O flipbook deve funcionar bem quando aberto a partir do WhatsApp. Preview Open Graph com a
capa; botões grandes; aprovação com um toque; sem login.

### 6.5 (v2) Privacidade e LGPD [VERIFICAR com jurídico]
- Fotos de clientes e convidados são dados pessoais. Tratamento para execução de contrato entre fotógrafo e cliente; nós somos operador e o fotógrafo, controlador.
- **Detecção** de rosto (retângulo) roda localmente. **Reconhecimento** facial (embeddings que identificam pessoas, ex.: "todas as fotos da noiva") tende a configurar dado biométrico, ou seja, dado pessoal sensível (LGPD art. 5º, II; art. 11). Fica fora do MVP. Se adotado: só local, com consentimento.
- O snapshot de proofing não inclui rostos, EXIF de localização (GPS) nem nomes de arquivo originais.
- Retenção: sessões arquivadas são apagadas após N dias (configurável). Exclusão a pedido do titular.
- Logs não guardam conteúdo de comentários.

---

## 7. Integração com Adobe

### 7.1 "Editar no Photoshop" (round-trip)

```
MÉTODO 1 — File watcher (MVP):
  1. Abrir o arquivo no Photoshop pelo SO (open -a / ShellExecute)
  2. Observar o arquivo (notify crate / FSEvents / ReadDirectoryChangesW)
  3. Na gravação: recalcular fingerprint → regenerar previews → re-render dos spreads afetados
  Limitação: só captura mudanças salvas; se o PS salvar como novo arquivo, oferecer "relink".

MÉTODO 2 — Plugin UXP (posterior):
  1. Plugin UXP do Photoshop conecta via WebSocket em localhost ao app
  2. App envia "abrir arquivo X"; plugin reporta "salvo" (evento push)
  Fallback automático para o Método 1 se o plugin não responder.
  (CEP é legado; usar UXP.)
```

### 7.2 Export PSD
- Um PSD por spread (e um para a capa), nas dimensões de export com bleed.
- **MVP:** cada frame vira uma camada raster já recortada, com nome `"{frameIndex} – {nomeDoArquivo}"`.
- **Posterior:** Smart Objects incorporados [VERIFICAR suporte de escrita em `ag-psd`].
- Grupos ocultos: "Bleed", "Safe Zone", "Dobra". Camada "Background" com a cor do spread.
- Perfil ICC incorporado. Teste de aceitação: abre no Photoshop atual sem aviso de perfil.

### 7.3 Export IDML

```
IDML = ZIP com:
  mimetype                      (primeiro arquivo, sem compressão)
  META-INF/container.xml
  designmap.xml                 (documento; referencia spreads, estilos, preferências)
  Resources/Graphic.xml, Fonts.xml, Styles.xml, Preferences.xml
  Spreads/Spread_<id>.xml       (um por spread nosso, com 2 <Page>)
  MasterSpreads/MasterSpread_<id>.xml
  Stories/                      (vazio se não houver texto)

Mapeamento:
  - Nosso spread → 1 <Spread> com 2 <Page> lado a lado
  - Frame → <Rectangle> com <Image LinkResourceURI="file:///..."> (imagens VINCULADAS)
  - (v2) rect normalizado → pontos, usando o TRIM (não o tamanho com sangria):
        x_pt = (x − 0.5) · trimW_mm · 2.834646
        y_pt = (y − 0.5) · trimH_mm · 2.834646
    supondo origem no centro do spread [VERIFICAR com arquivo real].
    A v1 multiplicava por spreadW_mm, que na §5.2 inclui o bleed → erro de escala de 2·bleed.
  - Crop → ItemTransform da <Image> dentro do retângulo
  - Bleed → preferência do documento (DocumentPreference: DocumentBleed*Offset), não guias
  - Safe zone → MarginPreference das páginas
  - Dobra → implícita (limite entre as páginas)

Estratégia: templates XML próprios + geração programática.
Teste de aceitação: abre nas 2 versões mais recentes do InDesign sem
avisos além de "links ausentes" (quando aplicável).
```

### 7.4 Riscos
| Risco | Impacto | Mitigação |
|---|---|---|
| Mudança de formato pela Adobe | Export quebra | Suite de arquivos de referência; testar a cada release |
| Smart Objects complexos | Atraso | MVP com camadas raster |
| IDML com diferença sutil de posição | Retrabalho do fotógrafo | Testes de round-trip comparando coordenadas; documentar tolerâncias |
| Relink perdido após edição no PS | Foto "desconectada" | Fingerprint + busca por nome/tamanho no diretório |

---

## 8. Engenharia de desempenho (1.500+ fotos)

### 8.1 Pirâmide de previews

| Nível | Tamanho | Formato | Peso aprox. | Uso |
|---|---|---|---|---|
| 0 | 256 px (lado maior) | JPEG q75 | 10–20 KB | Bandeja, timeline |
| 1 | 1024 px | JPEG q85 | 100–200 KB | Canvas normal |
| 2 | 2560 px | JPEG q90 | 0,6–1,5 MB | Zoom no canvas, proofing |
| 3 | Original (RAW/JPEG/TIFF) | — | 5–80 MB | Export, edição |

- **Importação:** extrair o JPEG embutido do RAW (rápido, < 50 ms/foto) e gerar os níveis 0 e 1 com libvips em pool de threads. Nível 2 sob demanda.
- **Meta:** 1.500 fotos em < 4 min, com progresso, sem bloquear a UI. A bandeja fica utilizável assim que cada miniatura fica pronta.
- **Cache em disco:** `cache/<fingerprint[0:2]>/<fingerprint>_<nivel>.jpg`, compartilhado entre projetos, com limite de tamanho configurável e expulsão LRU.
- **Memória:** o limite é de **bitmaps decodificados**, não de JPEG. Um 1024×1024 RGBA ocupa ~4 MB; manter LRU de ~64–128 bitmaps (256–512 MB) e descartar o que sai da viewport.

### 8.2 Virtualização da bandeja
- `react-virtuoso` (grid) ou equivalente.
- Mantém no DOM só as linhas visíveis + overscan: tipicamente < 100 elementos.
- `<img loading="lazy" decoding="async">` com miniaturas servidas por protocolo customizado do app (ex.: `asset://`), não base64.

### 8.3 Resolução sob demanda no canvas
```
pixels do frame na tela < 300  → nível 0
                       < 1200  → nível 1
                       ≥ 1200  → nível 2
O original só é usado em export/edição; nunca no canvas.
Troca de nível com crossfade; manter o nível anterior até o novo carregar.
```

### 8.4 Export em background (nativo, Rust + libvips)
- Fila de jobs persistida em SQLite: retomada se o app fechar.
- Paralelismo: N spreads simultâneos, com N limitado pela RAM disponível.
- Por spread: decodificar os originais necessários → aplicar crop/escala → **(v2)** estender frames de borda na sangria (§0.4) → compor no canvas do tamanho de export → converter para o ICC do perfil → gravar JPEG/TIFF → **(v2)** calcular SHA-256 para o manifest.
- Decodificação de RAW: usar a revelação já feita pelo fotógrafo (JPEG/TIFF exportado do Lightroom). Se só houver RAW, avisar: o export usará a revelação padrão do decodificador ou o JPEG embutido [DEC: exigir arquivos revelados para export final].

### 8.5 Arquivo de projeto
- `.album` = JSON (opcionalmente zipado) com referências (path + fingerprint), layouts e settings.
- Nunca contém imagens nem previews.
- Tamanho típico: 100–500 KB. Abertura < 1 s (JSON + miniaturas do cache).
- Paths relativos à pasta do projeto quando possível, para portabilidade entre máquinas.
- **(v2) Gravação atômica:** escrever `.album.tmp`, fazer `fsync` e renomear. Nunca sobrescrever no lugar.
- **(v2) Autosave e recuperação:** journal `.album.autosave` após 2 s de inatividade e ao perder o foco. Ao abrir, se o autosave for mais novo que o `.album`, oferecer recuperação.
- **(v2) Migrations:** funções puras `migrate_vN_to_vN+1(json)`, testadas com um arquivo fixture de cada versão. O app nunca grava `schemaVersion` mais antigo do que leu.

### 8.6 Metas de desempenho
| Métrica | Meta | Como medir |
|---|---|---|
| Importar 1.500 fotos | < 4 min, UI responsiva | Benchmark com dataset fixo (mix RAW/JPEG) |
| Abrir projeto (50 spreads) | < 1 s | Cronômetro, cache quente |
| Scroll da bandeja | 60 fps | DevTools Performance |
| Drop de 1 foto | < 50 ms até o feedback visual | Frame time |
| Ciclar layout | < 16 ms | Candidatos pré-computados |
| **(v2)** Gerar candidatos (n ≤ 6) | < 50 ms (spike, main thread) | Benchmark do motor |
| Alterar espaçamento global | < 100 ms | Re-resolve de todos os spreads |
| Auto Build (1.500 fotos → 30 spreads) | < 5 s | Cronômetro |
| Export de 50 spreads 12×12 @300 DPI | < 90 s | Máquina de referência definida |
| Trocar perfil de lab | < 500 ms | Re-resolve + revalidação |

---

## 9. Modelo de negócio

### 9.1 Canais de receita
1. **Assinatura individual.** O original custa na faixa de dezenas de dólares por mês, com plano anual e bundle com outros produtos Pixellu [VERIFICAR preços atuais]. O ecossistema eleva o custo de troca.
2. **Laboratórios como canal (B2B2C).** Lab recomenda ou subsidia licenças; possível rev-share por álbum enviado.
3. **Proofing como âncora.** O cliente final interage com a marca; abre cross-sell para galeria de entrega.

### 9.2 Métrica de valor
> **"Horas economizadas por álbum."**

Hipótese a validar em entrevistas: 3–5 h de design manual contra 30–60 min com
Auto Build + ajustes [VERIFICAR].

### 9.3 Panorama competitivo [VERIFICAR todos os dados]
| Produto | Posicionamento | Observação |
|---|---|---|
| Pixellu SmartAlbums | Referência; layout automático + proofing + perfis de lab | Alvo de paridade funcional |
| Fundy Designer | Suíte para fotógrafos (álbum, venda em sala, parede) | Mais recursos, curva maior |
| InDesign | Ferramenta genérica | Controle total, zero automação de álbum |
| Softwares dos próprios labs | Grátis, presos a um lab | Concorrente indireto relevante no BR |

Antes de decidir o preço, levantar concorrentes nacionais, ferramentas dos labs
brasileiros e preços atuais.

**Onde atacar (hipóteses):**
- Preço de entrada menor e cobrança em reais (PIX).
- Perfis de laboratórios brasileiros.
- Proofing mobile-first via WhatsApp.
- Curadoria por IA (§11) [VERIFICAR se o original já oferece algo equivalente].

### 9.4 (v2) Métricas de produto (instrumentar desde a Fase 1)
| Métrica | Por que importa |
|---|---|
| % de contas que exportam o 1º álbum em 7 dias | Ativação |
| Tempo até o 1º proof publicado | Valor percebido do fluxo completo |
| % de spreads do Auto Build mantidos sem edição | Qualidade do motor (alvo de calibração dos pesos) |
| Ciclagens por spread antes de confirmar | Proxy de "o primeiro candidato é ruim" |
| Rodadas de proofing até a aprovação | Eficácia da revisão com o cliente |

---

## 10. Stack e roadmap

### 10.1 Stack [DEC]
| Camada | Escolha | Observação |
|---|---|---|
| Shell desktop | **Tauri 2** | Leve; o core nativo em Rust faz I/O, imagens e export. Sem Node no runtime. |
| UI | React + TypeScript | — |
| Estado | Zustand + Immer (patches = undo/redo) | — |
| Canvas de edição | Konva (react-konva) | Só preview/interação; nunca export |
| Bandeja | react-virtuoso | — |
| Processamento de imagem | libvips via bindings Rust (`libvips` crate) | Previews e export com ICC |
| EXIF / RAW | `exiftool` como sidecar empacotado + extração de preview embutido | **(v2)** exiftool é Perl: no Windows há executável autônomo; no macOS/Linux depende de Perl [VERIFICAR estratégia de empacotamento]. Alternativa nativa: `kamadak-exif` + `rawler` [VERIFICAR cobertura de câmeras] |
| Hash | BLAKE3 | Fingerprint parcial na importação |
| Detecção facial | ONNX Runtime (`ort` em Rust) ou MediaPipe (WASM no WebView) | Rodar fora da thread de UI; só local (§6.5) |
| Layout engine | TypeScript em Web Worker (MVP) → portar para Rust se necessário | Iteração rápida de pesos |
| PSD | `ag-psd` (no WebView) ou geração nativa | Camadas raster no MVP |
| IDML | Templates XML próprios | — |
| Persistência | Arquivo de projeto JSON (fonte da verdade) + SQLite (cache, fila de jobs) | Offline-first |
| Nuvem (proofing) | Object storage + CDN, API serverless, Postgres | — |
| E-mail | SES / Resend / similar | — |

Alternativa: se o time for majoritariamente JS e a meta de tamanho do app não
for crítica, Electron + sharp + exiftool-vendored. Decidir na Fase 0.

### 10.2 Fases
| # | Fase | Definição de pronto | Depende de | Estim. | Risco |
|---|---|---|---|---|---|
| 0 | **Spike do motor de layout** | Protótipo web: n fotos → candidatos guilhotina + justified + página + score; validado visualmente com 3+ fotógrafos. **(v2) Estado: protótipo implementado (§15); falta a validação com fotógrafos.** | — | 2 sem | Reduz o maior risco cedo |
| 1 | Shell + Import + Bandeja | 1.500 fotos importadas; bandeja virtualizada com filtros/bins; timeline; drag & drop; espaçamento global | — | 4–6 sem | Baixo |
| 2 | Motor de layout em produção | Candidatos em Worker; ciclagem; undo/redo; locks | 0, 1 | 4–6 sem | Médio (tuning) |
| 3 | Auto Build | Segmentação, seleção por capacidade, alocação exata de spreads, heroes, preview/confirmação | 2 | 2–3 sem | Baixo |
| 4 | Perfis de lab + Export | 10+ perfis; overlays; validação; export JPEG/TIFF com ICC; manifest | 1 (export), 2 | 3–4 sem | Médio (validação com labs) |
| 5 | Face-aware | Detecção facial; crop `face`; penalidade de dobra ativa | 2 | 2–3 sem | Baixo |
| 6 | Proofing | Publicar, link, comentários ancorados, aprovação por spread, e-mail | 4 | 4–6 sem | Médio |
| 7 | Adobe | Round-trip PS (watcher); PSD em camadas; IDML vinculado | 4 | 4 sem | Alto |
| 8 | Curadoria por IA | Olhos fechados, desfoque, duplicatas, sugestão de seleção | 3 | 4–6 sem | Alto |

### 10.3 Riscos técnicos
| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| Layouts "feios" | Alta | Crítico | Fase 0 com fotógrafos; dataset de referência; pesos calibráveis |
| Validação com labs demora meses | Alta | Alto | Começar por specs públicas; marcar `labApproved: false` |
| PSD/IDML não abre limpo no Adobe | Média | Alto | Arquivos de referência + testes manuais por release; fallback JPEG |
| Detecção facial lenta ou errada | Média | Médio | Background na importação; fallback para crop central |
| Degradação com 5.000+ fotos | Média | Médio | Benchmark contínuo desde a Fase 1 |
| Gestão de cor divergente tela × impressão | Média | Alto | Export 100% nativo com ICC; soft-proof como recurso futuro |
| **(v2)** Bug de aspecto em coordenadas normalizadas | Alta | Alto | Regra de §0.4; motor só em mm; teste de propriedade com spreads não quadrados |

---

## 11. Oportunidades de diferenciação

| # | Ideia | Dificuldade | Impacto | Justificativa |
|---|---|---|---|---|
| 1 | **Mercado BR:** perfis de labs nacionais, preço em reais, PIX | Baixa (dados + operação) | Alto (nicho) | Players globais tendem a não cobrir labs brasileiros [VERIFICAR] |
| 2 | **Proofing mobile-first via WhatsApp** | Baixa (UX) | Médio-alto | O cliente brasileiro decide pelo celular |
| 3 | **Crop semântico** (rostos/saliência) | Média | Alto | Evita cabeças cortadas; base da Fase 5 |
| 4 | **Curadoria por IA:** reduzir 1.500 → ~80 | Alta | Muito alto | Seleção ainda consome horas do fotógrafo [VERIFICAR o que o original oferece] |
| 5 | **Layouts que aprendem com o fotógrafo** (ajustes manuais recalibram os pesos) | Média | Alto | Personalização que aumenta o custo de troca |
| 6 | **(v2) Privacidade por padrão** (rostos nunca saem da máquina) | Baixa | Médio | Argumento de venda alinhado à LGPD (§6.5) |

**Priorização recomendada:** 1 → 2 → 3 → 6 → 4 → 5 (do mais barato para o mais caro,
fechando primeiro a narrativa de mercado).

---

## 12. Estrutura do export (v2: corrigido)

```
exports/{album}/
  {album}_00_cover.jpg
  {album}_01_spread.jpg
  {album}_02_spread.jpg
  ...
  manifest.json
  README.txt          (instruções/observações para o lab)
```
Os nomes seguem `fileNameTemplate` do perfil. Sem template, usar `{index:02}_{kind}.{ext}`.

**manifest.json** (perfil de §5.1, álbum de 60 páginas, mesmos valores de §5.2):
```json
{
  "album": "Silva_Santos_2024",
  "albumSpecId": "example_flushmount_12x12",
  "labApproved": false,
  "generatedAt": "2024-11-20T14:30:00Z",
  "softwareVersion": "0.1.0",
  "pageCount": 60,
  "spreadCount": 30,
  "dpi": 300,
  "bleedMM": 3,
  "iccProfile": "sRGB",
  "files": [
    { "name": "Silva_Santos_2024_00_cover.jpg",  "kind": "cover",  "px": [7838, 3955], "spineMM": 18, "sha256": "…" },
    { "name": "Silva_Santos_2024_01_spread.jpg", "kind": "spread", "index": 1, "px": [7271, 3671], "sha256": "…" }
  ],
  "validation": { "errors": 0, "warnings": 2 },
  "overrides": []
}
```
**(v2)** O manifest da v1 dizia usar "os valores da §5.2", mas declarava 30 páginas, lombada de
14,5 mm e o tamanho de capa do álbum de 60 páginas. Pela tabela, 30 páginas dão 11 mm de
lombada e uma capa de 7756 px. Os nomes de arquivo também ignoravam o template do perfil.

---

## 13. Resumo executivo

Tecnicamente, o produto é **um solucionador de restrições de layout + um banco
de especificações de impressão + um sistema de revisão colaborativa**, por trás
de uma UI de arrastar e soltar que esconde toda a complexidade.

- **Replicável em semanas:** motor de layout, UI de 4 faixas, Auto Build, export JPEG/TIFF.
- **Difícil de replicar:** perfis de lab validados (operacional), integração Adobe (formatos instáveis), hábito do fotógrafo (custo de troca emocional).
- **Vantagem possível:** mercado brasileiro, proofing via WhatsApp, crop semântico, privacidade por padrão e, depois, curadoria por IA.
- **(v2) Próximo passo concreto:** sessões com 3+ fotógrafos usando o spike (§15), registrando as métricas da §9.4 para calibrar os pesos da §4.3.

---

## 14. Glossário

| Termo | Definição |
|---|---|
| **Spread / lâmina** | Par de páginas abertas (esquerda + direita), tratado como uma tela única. "Lâmina" é o termo usado no mercado brasileiro |
| **Trim (corte)** | Tamanho final da página após o corte do lab; base das coordenadas normalizadas |
| **Tamanho de export** | Trim + sangria nas 4 bordas (capa: trim + wrap) |
| **Bleed (sangria)** | Margem além do trim, cortada na produção, para evitar filete branco |
| **Safe zone** | Área interna onde conteúdo crítico (rostos, texto) deve ficar |
| **Fold (dobra)** | Linha central do spread onde o álbum dobra; `x = 0.5` |
| **foldBand** | Faixa em torno da dobra onde rostos são penalizados |
| **photoSpacing** | Espaço uniforme entre fotos (global ao projeto) |
| **outerMargin** | Margem entre as fotos e o trim (global ao projeto) |
| **Lay-flat** | Encadernação que abre plana; a dobra afeta menos a imagem |
| **Flushmount** | Álbum com páginas rígidas montadas, tipicamente lay-flat |
| **Spine (lombada)** | Dorso da capa; largura depende do nº de páginas |
| **Wrap** | Material da capa que dobra para dentro do cartão |
| **Hinge** | Dobradiça entre a lombada e o cartão da capa |
| **Hero shot** | Foto de destaque que merece spread solo ou dominante |
| **Cover fit** | Escala mínima em que a foto cobre o frame inteiro (com corte) |
| **cropLoss** | Fração da imagem descartada para caber no frame em cover fit |
| **Momento** | Grupo de fotos contíguas no tempo (cerimônia, festa...) |
| **Candidato** | Layout alternativo gerado para um mesmo conjunto de fotos |
| **(v2) Árvore guilhotina** | Partição recursiva do retângulo por cortes retos V/H; forma canônica alterna orientação |
| **(v2) treeKey** | Serialização da árvore + atribuição de fotos + preenchimento (§4.2.7) |
| **(v2) t (preenchimento)** | 0 = encaixe exato sem corte; 1 = preenche a área útil aceitando corte (§4.2.2) |
| **(v2) Divisão por página** | Estratégia que dispõe fotos por página, com o vão exatamente na dobra (§4.2.5) |
| **(v2) contentHash** | Hash do conteúdo de um spread; define se a republicação cria nova versão |
| **(v2) Stale** | Comentário feito sobre versão anterior do spread (derivado) |
| **(v2) Override** | Reconhecimento explícito de um erro `overridable` para liberar o export |
| **(v2) specHash** | Hash do perfil de lab; compara o snapshot do projeto com o perfil atual |

---

## 15. (v2) Implementação de referência — spike web (este repositório)

**Objetivo:** validar a Fase 0 (motor de layout) com fotógrafos reais, no navegador, sem
instalar nada. O spike também exercita Auto Build, validação de pré-impressão, troca de
perfil, proofing com versionamento e o modelo de dados da §3.

| Módulo | Arquivo | Seções |
|---|---|---|
| Tipos do domínio | `src/lib/album/types.ts` | §3 |
| Pré-impressão e geometria | `src/lib/album/geometry.ts` | §0.4, §5.2 |
| Motor de layout + crop automático | `src/lib/album/layout.ts` | §4.2–4.4, §4.6 |
| Auto Build | `src/lib/album/autobuild.ts` | §4.1 |
| Validação + manifest | `src/lib/album/validate.ts` | §5.2, §12, Fluxo D |
| Operações de domínio | `src/lib/album/ops.ts` | §2.3, §4.5 |
| Estado + undo/redo (patches Immer, coalescência) | `src/lib/album/store.ts` | §3 (Command) |
| Perfis ilustrativos | `src/lib/album/labs.ts` | §5.1 [VERIFICAR] |
| Datasets (stock e sintético com rostos) | `src/lib/album/demo.ts`, `fixtures.ts` | §4.7 |
| Editor de 4 faixas | `src/components/editor/*` | §2 |
| Proofing | `src/app/api/projects/[id]/proofing`, `src/app/proof/[token]` | §6 |
| Testes do motor | `scripts/check-engine.ts` | §4.7 |
| Calibração dos pesos (menu "Pesos") | `settings.scoreWeights` + `relayoutAll` | §4.3, §9.4 |

**Roteiro sugerido para a sessão com fotógrafos (Fase 0):**
1. Criar o projeto "Demo de casamento" (Auto Build já aplicado).
2. Para cada spread, contar quantas variações (←/→) o fotógrafo percorre antes de aceitar. Esse é o proxy de §9.4.
3. Ajustar os pesos até o 1º candidato ser aceito na maioria dos spreads. Registrar os pesos finais e os spreads rejeitados (vão para o dataset de referência, §4.7).
4. Repetir com a "Fixture sintética" para validar dobra, crop por rosto e safe zone (overlays "Rostos" e "Diagnóstico").

**Desvios conscientes do spike (não são decisões de produto):**
- O motor roda na main thread com cache LRU. Em produção, Web Worker.
- Previews de upload ficam no Postgres (`image_previews`, chave = fingerprint), no lugar do cache em disco. Fingerprint SHA-256 via WebCrypto (produção: BLAKE3).
- Não há export de impressão: o spike gera nomes de arquivo, dimensões em px, lombada e `manifest.json`. O render final é nativo (§0.7).
- Rostos existem só no dataset sintético (posições conhecidas, ideal para testar dobra e crop). Detecção real é a Fase 5.
- O proofing renderiza ao vivo a partir de um snapshot (sem rostos, §6.5). Em produção, JPEG de 2000 px.
- As fotos do demo vêm do Pexels (licença Pexels), carregadas por URL.

---

## 16. (v2) Changelog e errata (v1 → v2)

| # | Seção | Problema na v1 | Correção na v2 |
|---|---|---|---|
| 1 | §12 | Manifest dizia usar os valores da §5.2, mas declarava 30 páginas, lombada de 14,5 mm e px da capa de 60 páginas. Pela tabela, 30 páginas = 11 mm e 7756 px | Manifest de 60 páginas / 30 spreads / 18 mm / 7838×3955 px; nomes pelo template |
| 2 | §7.3 | Escala IDML com `spreadW_mm`, que inclui sangria, enquanto o rect é relativo ao trim | Usar trimW/trimH; origem no centro [VERIFICAR] |
| 3 | §0.4 | Aspecto de frame em coordenadas normalizadas não definido (erro de 2× em spread 2:1) | `a_frame = (w·trimW)/(h·trimH)`; motor calcula em mm |
| 4 | §0.4, §8.4 | Sem regra para frames de borda na sangria | Regra de extensão de sangria |
| 5 | §4.2 A | "Encolher uniformemente" escalava as fotos mas não o espaçamento; linhas com larguras diferentes | Fechamento exato `w*`; linhas = árvores de profundidade 2 |
| 6 | §4.2 | Duas regras ad hoc (encolher/esticar) | Parâmetro único de preenchimento t com t* por busca binária |
| 7 | §4.2 B | Só fórmulas binárias; sem forma canônica (layouts duplicados) | Fórmulas n-árias + orientação alternada (contagem de Schröder exata) |
| 8 | §4.2 | Sem estratégia por página (layout mais comum em álbuns) | Estratégia C: divisão por página com vão exato na dobra |
| 9 | §4.1 | Não tratava pool maior que a capacidade (1.500 fotos → 30 spreads) | Passo de seleção por capacidade |
| 10 | §4.1 | Alocação sem limites superiores e sem garantia de término | Alocação com lb/ub e prova de término |
| 11 | Fluxo D × §5.2 | `DPI_CRITICAL` era `error`, mas não constava entre os bloqueantes | Todo `error` bloqueia; `overridable` com registro no manifest |
| 12 | §3, §6 | `accessToken` armazenado em texto puro | Só `accessTokenHash` (SHA-256); token de 256 bits |
| 13 | §3 | `stale` armazenado (dessincroniza ao republicar) | Derivado de `spreadVersion < version` |
| 14 | §4.3 | `empty` nunca chegava a 0 (ignorava os vãos); coeficiente de variação sem limite | Vazio descontando vãos; `min(1, CV)` |
| 15 | §4.3 | Bordas a poucos mm da dobra não eram penalizadas | Termo `near_fold` (peso 1,0) |
| 16 | §4.3 | Sem saída quando nenhum candidato é válido além de "relaxar" | Cascata: relaxar → grade sem restrições |
| 17 | §5.2 | Sistema de coordenadas da capa indefinido | §5.2.3: coverTrim, x = 0,5 na lombada, painel frontal |
| 18 | §5.1 | Template com `.jpg` fixo × `{ext}` no tipo | `{ext}` |
| 19 | Fluxo B | Scroll para ciclar conflitava com rolagem/zoom | Alt + scroll; trocar de spread = confirmar |
| 20 | Fluxo A | Substituir foto não definia o efeito na geometria | Mantém treeKey e re-resolve com novo aspecto |
| 21 | §4 | Crop automático citado mas não especificado | §4.6 (face-aware, headroom, evita dobra) |
| 22 | — | Sem estratégia de testes do motor | §4.7 + invariantes I1–I7 |
| 23 | — | Sem tratamento de LGPD (rostos, GPS, retenção) | §6.5 |
| 24 | §8.5 | Sem gravação atômica, autosave e migrations | Especificados |
| 25 | §0.4 | `ceil` sem épsilon gera 1 px a mais por erro de ponto flutuante | `ceil(x − 1e−9)` |
| 26 | §3 | Sem código para lombada fora da tabela, frame/spread vazio e foto repetida | `SPINE_OUT_OF_TABLE`, `EMPTY_FRAME`, `EMPTY_SPREAD`, `DUPLICATE_IMAGE` |
| 27 | §10.1 | exiftool "sidecar" sem notar a dependência de Perl | Nota + alternativa nativa [VERIFICAR] |
| 28 | §9 | Sem métricas de produto para calibrar o motor | §9.4 |
