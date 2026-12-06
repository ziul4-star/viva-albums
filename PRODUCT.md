# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Diagramadores profissionais e equipes de gráfica/estúdio no Windows que montam grande volume de álbuns fotográficos de múltiplos fotógrafos e clientes, precisando de agilidade operacional, consistência de impressão e previsibilidade sob prazos apertados.

## Product Purpose

Permitir a diagramação rápida, confiável e 100% local de álbuns fotográficos em formato aberto (*lay-flat*), com montagem automática, ajustes finos de enquadramento, bordas e luz/cor no próprio editor e exportação pronta para laboratório a 300 DPI. O sucesso do produto é medido por velocidade de produção em série sem perda de controle técnico nem necessidade de sair do aplicativo para ajustes simples.

## Positioning

Aplicativo desktop independente, gratuito e open source (licença MIT), focado em produção offline de alta velocidade sem assinatura nem dependência de nuvem. Combina motor determinístico de distribuição por regras de lâmina, ajuste não-destrutivo de luz e cor com paridade exata sRGB entre prévia e exportação 300 DPI via `sharp`, e round-trip direto com o Adobe Photoshop (`Ctrl+E` com recarregamento automático ao salvar).

## Operating Context

- Ambiente desktop Windows (`Electron` + `React` + `sharp` + `chokidar`) operando inteiramente sobre arquivos locais no disco.
- Projetos salvos em arquivos `.viva` (JSON atômico), com fotos originais mantidas intactas e atualizações monitoradas em tempo real quando editadas no Adobe Photoshop.
- Interface e documentação voltadas para fluxo operacional em português (`pt-BR`), com atalhos de teclado, revisão local em Storyboard/Apresentação/Lightbox e exportação em JPEG configurável (60–100%, padrão 92% Lab) ou TIFF LZW com perfil sRGB a 300 DPI.

## Capabilities and Constraints

- Preservar fluxo 100% offline/local (sem nuvem obrigatória ou telemetria invasiva), integração direta com Adobe Photoshop (`Ctrl+E`) e edição não-destrutiva (originais no disco nunca modificados pelo editor).
- Hoje trabalha com 3 tamanhos fixos a 300 DPI (`15x21`, `20x30`, `30x30`, Trim 0, Safe Zone 0, *Full spread*), mas o modelo e o fluxo devem permanecer preparados para abrir suporte a tamanhos customizados no futuro sem quebrar projetos existentes.
- Suporte a montagem automática configurável, margens externas/simétricas, espaçamento entre fotos, filete interno colorido, panorâmicas sangradas e ajuste fino de Exposição, Altas Luzes, Sombras, Contraste, Temperatura e Saturação/P&B (incluindo "Igualar Luz").
- Preferências persistentes do aplicativo: caminho do Photoshop, qualidade JPEG padrão, inversão do scroll horizontal na linha do tempo e pastas recentes.

## Brand Commitments

- Nome oficial: **Viva Albums** (projeto independente mantido em `github.com/ziul4-star/viva-albums` sob licença MIT).
- Transparência como projeto independente e open source, mantendo seção clara "Sobre" e de apoio voluntário (Pix e Bitcoin na rede BSC/BEP-20).
- Comunicação direta, técnica e objetiva em português (`pt-BR`).

## Evidence on Hand

- Base de código real e funcional em Electron + React 19 + TypeScript + Tailwind CSS v4 (`src/`, `electron/`), com suíte de verificação automatizada (`scripts/check-engine.ts`, `scripts/verify-export.ts`) e instalador Windows NSIS v1.3.0.
- Documentação de produto e repositório em `README.md` e `LICENSE` (MIT).
- Ausência de backend remoto ou plataforma web hospedada: não fabricar métricas de usuários em nuvem, depoimentos ou integrações de prova online.

## Product Principles

1. **Velocidade de produção em lote:** cada fluxo (seleção, montagem, troca, ajuste de luz, revisão e exportação) deve minimizar cliques e trocas de janela para diagramadores de alto volume.
2. **Previsibilidade de impressão:** o que o diagramador vê na lâmina (enquadramento, dobra central, filetes, luz e cor sRGB) deve corresponder fielmente ao arquivo final de 300 DPI.
3. **Independência local e não-destrutividade:** arquivos originais do fotógrafo e projetos `.viva` permanecem sob controle total do usuário na máquina, sem lock-in.
4. **Escalabilidade futura para formatos:** manter a clareza operacional dos formatos atuais enquanto preserva arquitetura limpa para futuros tamanhos customizados.
