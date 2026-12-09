# Viva Albums

![Licença MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![Windows x64](https://img.shields.io/badge/Platform-Windows%20x64-0078D6.svg)
![Resolução 300 DPI](https://img.shields.io/badge/Export-300%20DPI%20sRGB-10B981.svg)
![Projeto Independente](https://img.shields.io/badge/Projeto-Independente%20%26%20Open%20Source-F59E0B.svg)

Aplicativo desktop gratuito e open source para **Windows**, feito para fotógrafos e estúdios que diagramam álbuns em lâminas abertas (*lay-flat*). O fluxo de trabalho é inspirado em ferramentas de diagramação rápida como o **SmartAlbums**: você importa as fotos, o app monta o álbum e você refina só o que precisa.

O **Viva Albums** é um **projeto independente (Licença MIT)**, construído para rodar **100% localmente** na sua máquina — sem assinaturas, sem upload obrigatório na nuvem e mantendo seus arquivos originais sempre intactos.

---

## Fluxo de Trabalho

1. **Importe** uma pasta de fotos (o nome do álbum é sugerido automaticamente a partir da pasta).
2. **Monte automaticamente:** as fotos são distribuídas em ordem natural por nome de arquivo (ou por data da captura, se preferir) pelas regras do formato escolhido.
3. **Refine na lâmina:** alterne variações de layout (`←` / `→`), reenquadre direto na foto (pan/zoom), mova ou troque fotos entre lâminas e ajuste bordas, filetes e cor do papel.
4. **Equilibre luz e cor por foto** diretamente no editor, sem precisar sair para o Photoshop para ajustes simples.
5. **Revise localmente** no Storyboard (`G`), no Lightbox (`Espaço`) ou no modo Apresentação (`F`).
6. **Exporte em 300 DPI** (`JPEG` configurável ou `TIFF` LZW sRGB), pronto para o laboratório.

---

## Semelhanças e Diferenças com o SmartAlbums

| Fluxo | Viva Albums v1.6.0 |
|---|---|
| Montagem automática do álbum | Distribuição por regra de formato; sobra de 1 foto vira panorâmica |
| Variações de layout por lâmina | Ciclar com `←` / `→`, gaveta visual de templates e espelhar layout (`M`) |
| Linha do tempo de lâminas | Miniaturas com reordenação por arrastar e scroll horizontal com a roda do mouse |
| Arrastar e soltar | Troca entre quadros e **movimentação/troca entre lâminas** (Timeline, carrossel lateral e Storyboard), além de `Ctrl+X`/`Ctrl+V` e `Ctrl+Shift+←/→` |
| Bandeja de fotos | Filtros por uso/orientação, classificação por estrelas, favoritas, busca e uso por lâmina |
| Edição no Photoshop | `Ctrl+E` abre a foto direto; ao salvar no Photoshop, o álbum recarrega automaticamente |
| Revisão antes de entregar | Storyboard (`G`), Apresentação (`F`), Lightbox (`Espaço`) e marcação de lâminas (100% local) |
| Exportação para impressão | `JPEG` (60–100%, padrão 92% Lab) ou `TIFF` LZW sem perdas, `300 DPI` com perfil `sRGB` |

**Onde difere do SmartAlbums:**
- É **gratuito, open source (MIT) e exclusivo para Windows**.
- Funciona **100% offline/local**: não possui prova online na nuvem para o cliente (toda revisão é local).
- É um **projeto independente**, mantido de forma voluntária.

> *Aviso: o Viva Albums não possui vínculo com a Pixellu nem com o SmartAlbums. O nome é citado apenas como referência de fluxo de trabalho; todas as marcas pertencem aos seus respectivos proprietários.*

---

## Formatos Suportados (300 DPI · Full Spread · Trim 0 · Safe Zone 0)

| Formato | Lâmina Aberta (cm) | Resolução Final (300 DPI) | Regra de Distribuição Automática |
|---|---|---|---|
| **15x21** | `42,5 × 15,2 cm` | `5020 × 1795 px` | 1 foto por página (2 por lâmina); sobra 1 foto → panorâmica |
| **20x30** | `60 × 20 cm` | `7087 × 2362 px` | 1 foto por página (2 por lâmina); sobra 1 foto → panorâmica |
| **30x30** | `60 × 28 cm` | `7087 × 3307 px` | Ciclo alternado `1+1 → 2+1`; sobra 1 foto → panorâmica |
| **Personalizado** | `10–120 × 10–60 cm` | Calculada a `300 DPI` | Escolha entre `1+1`, alternada `1+1 → 2+1` ou `1 panorâmica` |

---

## Novidades da v1.6.0

- **Ordenação Padrão por Nome (Ordem Natural `1, 2, 10`):** importação de fotos, bandeja, Lightbox (`Espaço`) e montagem automática do álbum agora ordenam por **Nome** por padrão (com opção de alternar para **Data** na bandeja e no assistente de montagem automática).
- **Exportação Acelerada em `20x30` e `30x30`:** pipeline RGB direto sem geração de PNG intermediário, codificação `libjpeg-turbo` baseline a `300 DPI` `sRGB` (otimização Huffman rápida) e processamento paralelo multi-lâmina.

---

## Novidades da v1.5.0

- **Movimentação e Troca Direta de Fotos entre Lâminas:** mova ou troque fotos entre lâminas arrastando diretamente para a Linha do Tempo (com auto-scroll horizontal) ou para os vãos entre lâminas, soltando nas lâminas laterais do carrossel, ou por arrasto individual entre lâminas no Storyboard (`G`).
- **Controles Rápidos & Atalhos de Movimentação:** alça `"Mover"` em fotos já selecionadas, seletor rápido `"Mover p/…"` na barra flutuante e no menu de contexto, além dos atalhos `Ctrl+Shift+←/→` e `Ctrl+X`/`Ctrl+V`.
- **Limpeza Automática e Desfazer:** lâminas que ficarem vazias após mover fotos são removidas automaticamente de forma reversível com `Ctrl+Z`.

---

## Novidades da v1.4.0

- **Formato Personalizado (`L × A cm`, 300 DPI):** suporte a dimensões customizadas diretamente no assistente *Novo Álbum*, com escolha da regra de distribuição automática das fotos.
- **Nova Tela Inicial Orientada à Produção em Gráfica:** busca instantânea, filtros por formato e horário nos *Projetos Recentes*, arrastar-e-soltar (*drag-and-drop*) de arquivos `.viva`, pastas e fotos, atalhos visíveis (`Ctrl+N` / `Ctrl+O`) e botão **Mostrar no Explorer** nos cards recentes.
- **Memória de Estúdio e Sugestão Inteligente:** preservação automática do último estilo de bordas utilizado pelo estúdio e sugestão automática do nome do álbum a partir da pasta importada.
- **Acessibilidade WCAG AA & Experiência Windows:** navegação completa por teclado, foco âmbar visível, suporte a `Esc` e atributos ARIA no assistente de criação, aliados à tipografia nativa do Windows.

---

## Novidades da v1.3.0

- **Scroll Horizontal na Linha do Tempo com a Roda do Mouse:** role naturalmente pela timeline de lâminas usando a roda vertical do mouse, com suporte à opção de **inverter direção do scroll** nas configurações (mantendo gestos horizontais do touchpad e zoom intactos).
- **Modal Unificado — Configurações, Sobre o App & Doações (`Ctrl+,`):**
  - **Configurações:** caminho e detecção automática do Adobe Photoshop, inversão do scroll da linha do tempo, qualidade JPEG padrão (persistida entre sessões) e pastas recentes com abertura direta no Explorer.
  - **Sobre o App:** informações da versão instalada, licença MIT e links diretos para repositório, issues e releases no GitHub.
  - **Apoiar / Doações:** canais diretos para apoiar a continuidade do projeto (Pix e Bitcoin na rede BSC / BEP-20).

---

## Principais Recursos (v1.0 → v1.6)

- **Montagem Automática & Templates Visuais:** distribuição instantânea das fotos respeitando a orientação (paisagem/retrato) e as regras de cada formato, com troca rápida de variações de layout (`←` / `→` ou gaveta visual), troca de posição por arrastar-e-soltar (*swap*), Pan/Zoom direto no quadro e trava de lâmina (`L`).
- **Sistema Completo de Bordas e Filetes:**
  - **4 Presets Rápidos:** *Sem Borda* (`0 mm`), *Borda Fina* (`3 mm`), *Clássica* (`8 mm` margem / `4 mm` espaço) e *Passe-partout* (`14 mm` margem / `6 mm` espaço / filete `0,6 mm`).
  - **Controle Fino:** margem externa (`0–30 mm` no Editor / `0–25 mm` no assistente), **margem simétrica na dobra** para emoldurar cada página nos 4 lados, opção de **Panorâmicas Sangradas (`0~F`)** em `100%`, espaçamento entre fotos, **filete colorido** e seleção de cor de fundo/papel com **prévia ao vivo** no assistente de criação.
- **Ajuste Fino Não-Destrutivo de Luz e Cor (`A`):**
  - Controles por foto direto na lâmina (*Exposição*, *Altas Luzes*, *Sombras*, *Contraste*, *Temperatura* e *Saturação / P&B*) sem alterar os arquivos originais em disco.
  - Botão **Igualar Luz** com foto vizinha, **Copiar / Colar** ajustes entre fotos, visualização **Antes / Depois** segurando `\` e paridade colorimétrica sRGB entre a prévia e a exportação em 300 DPI.
- **Exportação Profissional em 300 DPI:**
  - Renderização direta dos originais em disco via `sharp` (`libvips`, resample `lanczos3`, perfil `sRGB` embutido).
  - **JPEG configurável (`60%–100%`):** padrão **92%** (`4:2:0` com otimização Huffman rápida via `libjpeg-turbo` baseline) para impressão em laboratório, pré-ajuste **80%** (prova leve) e **100%** com subamostragem **`4:4:4`** (sem perda de croma).
  - **TIFF Sem Perdas (LZW):** máxima preservação para fluxo editorial e gráfica.
- **Integração Direta com Adobe Photoshop (`Ctrl+E`):** detecção automática de `Photoshop.exe` no Windows (com opção de caminho manual), abertura da foto selecionada e recarregamento automático no álbum ao salvar (`Ctrl+S`) no Photoshop.
- **Revisão Local Rápida:** **Storyboard em Grade (`G`)**, **Modo Apresentação (`F`)** em tela cheia e **Lightbox (`Espaço`)** para inspeção de nitidez e detalhes.

---

## Atalhos de Teclado

| Atalho | Ação |
|---|---|
| `←` / `→` ou `Alt + Scroll` | Ciclar variações de layout da lâmina (`Enter` confirma, `Esc` cancela) |
| `↑` / `↓` | Navegar para a lâmina anterior / próxima |
| `Roda do Mouse` (sobre a Linha do Tempo) | Rolar horizontalmente pelas lâminas da linha do tempo |
| `Ctrl + ,` | Abrir Configurações / Sobre o App / Doações |
| `Ctrl + E` | Abrir foto selecionada no Adobe Photoshop |
| `A` | Abrir/alternar painel de ajuste fino de luz e cor da foto selecionada |
| `\` (segurar) | Visualizar Antes / Depois dos ajustes de luz e cor |
| `Espaço` | Ampliar foto selecionada (Lightbox) |
| `M` / `T` / `L` | Espelhar layout (`M`), alternar posição das fotos (`T`), travar lâmina (`L`) |
| `Ctrl + Shift + ←` / `Ctrl + Shift + →` | Mover foto selecionada para a lâmina anterior / próxima |
| `Ctrl + X` / `Ctrl + V` | Recortar foto selecionada e colar na lâmina atual |
| `G` / `F` | Alternar Storyboard (`G`) / Modo Apresentação (`F`) |
| `Del` / `0–5` | Remover foto da lâmina / definir classificação (estrelas) |

---

## Download (Windows)

Baixe o instalador oficial mais recente na página de Releases do GitHub:

- **Releases:** [https://github.com/ziul4-star/viva-albums/releases](https://github.com/ziul4-star/viva-albums/releases)
- **Instalador v1.6.0:** `VivaAlbums-Setup-1.6.0.exe` (Windows x64)

---

## Desenvolvimento e Build

Pré-requisitos: **Node.js 20+** e **npm** no Windows.

```bash
# 1. Instalar dependências
npm install

# 2. Verificação de tipos TypeScript
npm run typecheck

# 3. Testes do motor de layout, formatos e distribuição
npm run check:engine

# 4. Verificação do pipeline de exportação (300 DPI, sRGB, bordas e JPEG/TIFF)
npx tsx scripts/verify-export.ts

# 5. Gerar build de produção e instalador Windows NSIS (release/VivaAlbums-Setup-1.6.0.exe)
npm run dist:win
```

---

## Projeto Independente & Apoio / Doações

O **Viva Albums** é um **projeto independente e voluntário**, desenvolvido e mantido de forma aberta para fotógrafos e diagramadores que precisam de uma ferramenta leve, rápida e local no Windows.

Se o aplicativo economiza tempo no seu fluxo de trabalho e você quiser apoiar a evolução e manutenção do projeto, qualquer contribuição é muito bem-vinda:

- **Pix (BRL · chave aleatória):** `6535f92e-372d-4cd6-a918-a5fe6339dee7`
- **Bitcoin (BTC · Rede Nativa Bitcoin / Mainnet Bech32):** `bc1q42lcehfahap9q9eaf7z38ecq27tjmufx93ptyk`
- **Litecoin (LTC · Rede Nativa Litecoin / Mainnet Bech32):** `ltc1qy6xndqvxy4ejkjpvjdw4vm52gz30hgssxum0kf`
- **BNB (Rede BSC · BNB Smart Chain / BEP-20):** `0x5b6D907E6362aEcEC488434A0D916016681eEfD8`
- **Bitcoin (BTCB · Rede BSC · BNB Smart Chain / BEP-20):** `0xcfaf5c44090bd64f49eba11b94b0b18538cc9897`

> **Atenção:** para doações em criptomoedas, confira exatamente a **rede correspondente a cada endereço** antes de enviar (Bitcoin Nativo/Mainnet Bech32, Litecoin Nativo/Mainnet Bech32 ou BSC · BNB Smart Chain / BEP-20). Envios por redes incompatíveis (como ERC-20 ou rede trocada) podem resultar na perda permanente dos fundos.

---

## Contribuição

Sugestões de melhorias, relatos de bugs e contribuições de código são bem-vindos!

- Abra uma **Issue** em [github.com/ziul4-star/viva-albums/issues](https://github.com/ziul4-star/viva-albums/issues) descrevendo o cenário ou melhoria.
- Envie um **Pull Request** mantendo o foco em simplicidade, performance local e fidelidade de exportação a 300 DPI.

---

## Licença

Distribuído sob a **Licença MIT**. Consulte o arquivo [LICENSE](./LICENSE) para o texto completo.
