import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import type { Book, Chunk } from '../types/werger';

function sanitizeFileName(name: string): string {
	const cleaned = name
		.replace(/[^\p{L}\p{N}\s_-]/gu, '')
		.trim()
		.replace(/\s+/g, '_');
	return cleaned || 'werger_book';
}

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function buildMarkdownContent(book: Book, completedChunks: Chunk[]): string {
	const header = `# ${book.title}\n\n> ترجمه‌شده با اپلیکیشن Wergêr (${completedChunks.length} از ${book.total_chunks} قطعه)\n\n---\n\n`;
	const body = completedChunks
		.map((c) => (c.translated_text ?? '').trim())
		.filter(Boolean)
		.join('\n\n');
	return header + body + '\n';
}

function buildHtmlContent(book: Book, completedChunks: Chunk[]): string {
	const paragraphsHtml = completedChunks
		.map((c) => {
			const text = (c.translated_text ?? '').trim();
			if (!text) return '';
			if (text.startsWith('### ')) {
				return `<h3>${escapeHtml(text.slice(4))}</h3>`;
			}
			if (text.startsWith('## ')) {
				return `<h2>${escapeHtml(text.slice(3))}</h2>`;
			}
			if (text.startsWith('# ')) {
				return `<h1>${escapeHtml(text.slice(2))}</h1>`;
			}
			return `<p>${escapeHtml(text).replace(/\n/g, '<br/>')}</p>`;
		})
		.filter(Boolean)
		.join('\n');

	return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(book.title)} — Wergêr</title>
  <style>
    body {
      font-family: Vazirmatn, Tahoma, -apple-system, sans-serif;
      max-width: 760px;
      margin: 0 auto;
      padding: 28px 20px 60px;
      line-height: 2;
      font-size: 17px;
      color: #1e293b;
      background: #f8fafc;
    }
    header {
      border-bottom: 2px solid #e2e8f0;
      padding-bottom: 16px;
      margin-bottom: 28px;
    }
    .meta { color: #64748b; font-size: 13px; margin-top: 6px; }
    h1, h2, h3 { color: #0f172a; margin-top: 1.6em; }
    p { text-align: justify; margin: 1em 0; }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(book.title)}</h1>
    <div class="meta">ترجمه‌شده با Wergêr • ${completedChunks.length} از ${book.total_chunks} قطعه</div>
  </header>
  <main>
    ${paragraphsHtml}
  </main>
</body>
</html>`;
}

export async function exportTranslatedBook(
	book: Book,
	chunks: Chunk[],
	format: 'md' | 'html',
): Promise<void> {
	const completed = chunks.filter(
		(c) =>
			c.status === 'completed' &&
			c.translated_text &&
			c.translated_text.trim().length > 0,
	);

	if (completed.length === 0) {
		throw new Error('هنوز هیچ قطعه‌ای از این کتاب ترجمه نشده است.');
	}

	const baseName = sanitizeFileName(book.title);
	const fileName = `${baseName}_fa.${format}`;
	const mimeType = format === 'html' ? 'text/html' : 'text/markdown';
	const content =
		format === 'html'
			? buildHtmlContent(book, completed)
			: buildMarkdownContent(book, completed);

	if (Platform.OS === 'web') {
		const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = fileName;
		a.click();
		URL.revokeObjectURL(url);
		return;
	}

	const file = new File(Paths.cache, fileName);
	if (file.exists) {
		file.delete();
	}
	file.write(content);

	const canShare = await Sharing.isAvailableAsync();
	if (!canShare) {
		throw new Error(
			`فایل ذخیره شد اما اشتراک‌گذاری روی این دستگاه فعال نیست:\n${file.uri}`,
		);
	}

	await Sharing.shareAsync(file.uri, {
		mimeType,
		dialogTitle: `خروجی ترجمهٔ «${book.title}»`,
	});
}
