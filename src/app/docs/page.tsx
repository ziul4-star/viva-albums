import { readFile } from 'node:fs/promises';
import path from 'node:path';
import Link from 'next/link';
import type { Metadata } from 'next';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export const metadata: Metadata = { title: 'Contexto de projeto v2 — Lâmina' };
export const dynamic = 'force-static';

export default async function DocsPage() {
  const md = await readFile(path.join(process.cwd(), 'docs', 'CONTEXTO_PROJETO.md'), 'utf8');
  return (
    <main className="min-h-dvh bg-stone-50 text-stone-900">
      <div className="sticky top-0 z-10 border-b border-stone-200 bg-stone-50/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-3 text-sm">
          <Link href="/" className="font-semibold text-stone-700 hover:text-amber-700">
            ← Lâmina
          </Link>
          <span className="text-stone-500">docs/CONTEXTO_PROJETO.md · v2.0</span>
        </div>
      </div>
      <article className="doc-md mx-auto max-w-5xl px-6 py-10">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            table: ({ children }) => (
              <div className="doc-table">
                <table>{children}</table>
              </div>
            ),
          }}
        >
          {md}
        </ReactMarkdown>
      </article>
    </main>
  );
}
