import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Lâmina — spike do motor de layout de álbuns',
  description:
    'Protótipo (Fase 0) de software de design de álbuns: layout automático por árvores guilhotina, perfis de laboratório, validação de pré-impressão e cloud proofing.',
};

export const viewport: Viewport = { themeColor: '#0a0a0a' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="bg-neutral-950 text-neutral-100 antialiased">{children}</body>
    </html>
  );
}
