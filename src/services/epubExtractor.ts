import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import JSZip from 'jszip';
import { Platform } from 'react-native';

export interface ExtractedBook {
	title: string;
	fileName: string;
	chunks: string[];
}

function getXmlAttr(tagAttrs: string, attrName: string): string | null {
	const regex = new RegExp(`${attrName}\\s*=\\s*["']([^"']+)["']`, 'i');
	const match = tagAttrs.match(regex);
	return match?.[1] ?? null;
}

function normalizeZipPath(baseDir: string, relativePath: string): string {
	const cleanRel = decodeURIComponent(relativePath.split('#')[0] ?? '');
	const combined = `${baseDir}${cleanRel}`.replace(/\\/g, '/');
	const parts = combined.split('/');
	const resolved: string[] = [];

	for (const part of parts) {
		if (!part || part === '.') continue;
		if (part === '..') {
			resolved.pop();
		} else {
			resolved.push(part);
		}
	}
	return resolved.join('/');
}

function decodeHtmlEntities(text: string): string {
	const named: Record<string, string> = {
		'&nbsp;': ' ',
		'&amp;': '&',
		'&lt;': '<',
		'&gt;': '>',
		'&quot;': '"',
		'&#39;': "'",
		'&apos;': "'",
		'&mdash;': '—',
		'&ndash;': '–',
		'&hellip;': '…',
		'&lsquo;': '‘',
		'&rsquo;': '’',
		'&ldquo;': '“',
		'&rdquo;': '”',
	};

	let result = text.replace(
		/&(?:nbsp|amp|lt|gt|quot|#39|apos|mdash|ndash|hellip|lsquo|rsquo|ldquo|rdquo);/gi,
		(entity) => named[entity.toLowerCase()] ?? entity,
	);

	result = result.replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
		String.fromCodePoint(parseInt(hex, 16)),
	);
	result = result.replace(/&#(\d+);/g, (_, dec: string) =>
		String.fromCodePoint(parseInt(dec, 10)),
	);

	return result;
}

function htmlToStructuredText(html: string): string {
	let text = html;

	// حذف تگ‌های غیرمتنی
	text = text.replace(/<head[\s\S]*?<\/head>/gi, '');
	text = text.replace(/<script[\s\S]*?<\/script>/gi, '');
	text = text.replace(/<style[\s\S]*?<\/style>/gi, '');

	// حفظ ساختار تیترها به فرمت مارک‌داون
	text = text.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n# $1\n\n');
	text = text.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n');
	text = text.replace(/<h[3-6][^>]*>([\s\S]*?)<\/h[3-6]>/gi, '\n\n### $1\n\n');

	// تبدیل مرزهای پاراگراف و بلوک به خطوط خالی مضاعف
	text = text.replace(/<br\s*\/?>/gi, '\n');
	text = text.replace(
		/<\/(?:p|div|li|blockquote|section|article|tr)>/gi,
		'\n\n',
	);
	text = text.replace(/<hr\s*\/?>/gi, '\n\n');

	// حذف باقی تگ‌های HTML
	text = text.replace(/<[^>]+>/g, '');

	text = decodeHtmlEntities(text);

	// مرتب‌سازی فضاهای خالی
	text = text.replace(/\r\n/g, '\n');
	text = text.replace(/[ \t]+\n/g, '\n');
	text = text.replace(/\n{3,}/g, '\n\n');

	return text.trim();
}

export function splitIntoChunks(
	fullText: string,
	maxChunkChars = 2200,
): string[] {
	const rawParagraphs = fullText
		.replace(/\r\n/g, '\n')
		.split(/\n\s*\n/)
		.map((p) => p.replace(/\s+/g, ' ').trim())
		.filter((p) => p.length > 0 && p !== '---');

	const finalChunks: string[] = [];

	for (const para of rawParagraphs) {
		if (para.length <= maxChunkChars) {
			finalChunks.push(para);
			continue;
		}

		// اگر پاراگراف بیش از حد طولانی بود، روی مرز جملات تقسیم می‌کنیم
		const sentences = para.match(/[^.!?؟]+[.!?؟]*\s*/g) ?? [para];
		let buffer = '';

		for (const sentence of sentences) {
			if (
				(buffer + sentence).length > maxChunkChars &&
				buffer.trim().length > 0
			) {
				finalChunks.push(buffer.trim());
				buffer = sentence;
			} else {
				buffer += sentence;
			}
		}
		if (buffer.trim().length > 0) {
			finalChunks.push(buffer.trim());
		}
	}

	return finalChunks;
}

function readViaXhrArrayBuffer(uri: string): Promise<Uint8Array> {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open('GET', uri, true);
		xhr.responseType = 'arraybuffer';

		xhr.onload = () => {
			if (xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)) {
				if (
					xhr.response instanceof ArrayBuffer &&
					xhr.response.byteLength > 0
				) {
					resolve(new Uint8Array(xhr.response));
					return;
				}
				reject(new Error('محتوای دریافتی از فایل خالی یا نامعتبر بود.'));
			} else {
				reject(new Error(`خطا در خواندن فایل (کد ${xhr.status})`));
			}
		};

		xhr.onerror = () => reject(new Error('خطای دسترسی در خواندن باینری فایل'));
		xhr.send();
	});
}

function readViaXhrText(uri: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open('GET', uri, true);
		xhr.responseType = 'text';

		xhr.onload = () => {
			if (xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)) {
				resolve(typeof xhr.responseText === 'string' ? xhr.responseText : '');
			} else {
				reject(new Error(`خطا در خواندن فایل متنی (کد ${xhr.status})`));
			}
		};

		xhr.onerror = () => reject(new Error('خطای دسترسی در خواندن فایل متنی'));
		xhr.send();
	});
}

async function readAssetBytes(
	asset: DocumentPicker.DocumentPickerAsset,
): Promise<Uint8Array> {
	if (Platform.OS === 'web') {
		if (asset.file) {
			const buf = await asset.file.arrayBuffer();
			return new Uint8Array(buf);
		}
		const res = await fetch(asset.uri);
		return new Uint8Array(await res.arrayBuffer());
	}

	try {
		return await readViaXhrArrayBuffer(asset.uri);
	} catch {
		try {
			const res = await fetch(asset.uri);
			const buf = await res.arrayBuffer();
			if (buf.byteLength > 0) {
				return new Uint8Array(buf);
			}
		} catch {
			// ادامه به روش نهایی
		}
		const file = new File(asset.uri);
		return file.bytes();
	}
}

async function readAssetText(
	asset: DocumentPicker.DocumentPickerAsset,
): Promise<string> {
	if (Platform.OS === 'web') {
		if (asset.file) {
			return asset.file.text();
		}
		const res = await fetch(asset.uri);
		return res.text();
	}

	try {
		return await readViaXhrText(asset.uri);
	} catch {
		try {
			const res = await fetch(asset.uri);
			return await res.text();
		} catch {
			const file = new File(asset.uri);
			return file.text();
		}
	}
}

function findZipFile(zip: JSZip, targetPath: string): JSZip.JSZipObject | null {
	const exact = zip.file(targetPath);
	if (exact) return exact;

	const lowerTarget = targetPath.toLowerCase();
	const matchedKey = Object.keys(zip.files).find(
		(key) => key.toLowerCase() === lowerTarget,
	);
	return matchedKey ? zip.file(matchedKey) : null;
}

async function extractEpub(
	bytes: Uint8Array,
	fallbackTitle: string,
): Promise<{ title: string; text: string }> {
	const zip = await JSZip.loadAsync(bytes);

	// ۱. پیدا کردن مسیر فایل OPF از container.xml
	let opfPath: string | null = null;
	const containerFile = findZipFile(zip, 'META-INF/container.xml');
	if (containerFile) {
		const containerXml = await containerFile.async('string');
		const rootfileMatch = containerXml.match(/<rootfile\b([^>]*)\/?>/i);
		if (rootfileMatch?.[1]) {
			opfPath = getXmlAttr(rootfileMatch[1], 'full-path');
		}
	}

	if (!opfPath) {
		opfPath =
			Object.keys(zip.files).find((name) =>
				name.toLowerCase().endsWith('.opf'),
			) ?? null;
	}

	if (!opfPath) {
		throw new Error(
			'ساختار OPF در فایل EPUB یافت نشد. فایل ممکن است خراب یا DRM باشد.',
		);
	}

	const opfFile = findZipFile(zip, opfPath);
	if (!opfFile) {
		throw new Error(`فایل ${opfPath} داخل آرشیو EPUB پیدا نشد.`);
	}

	const opfXml = await opfFile.async('string');
	const opfDir = opfPath.includes('/')
		? opfPath.slice(0, opfPath.lastIndexOf('/') + 1)
		: '';

	// ۲. استخراج عنوان کتاب
	const titleMatch = opfXml.match(
		/<(?:[a-zA-Z0-9_-]+:)?title[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?title>/i,
	);
	const title = titleMatch?.[1]
		? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '').trim())
		: fallbackTitle;

	// ۳. خواندن manifest (نقشه id به مسیر فایل‌ها)
	const manifest = new Map<string, { href: string; mediaType: string }>();
	const itemRegex = /<(?:[a-zA-Z0-9_-]+:)?item\b([^>]*)\/?>/gi;
	let itemMatch: RegExpExecArray | null;

	while ((itemMatch = itemRegex.exec(opfXml)) !== null) {
		const attrs = itemMatch[1] ?? '';
		const id = getXmlAttr(attrs, 'id');
		const href = getXmlAttr(attrs, 'href');
		const mediaType = getXmlAttr(attrs, 'media-type') ?? '';
		if (id && href) {
			manifest.set(id, { href, mediaType });
		}
	}

	// ۴. خواندن ترتیب فصول از spine
	const chapterPaths: string[] = [];
	const spineRegex = /<(?:[a-zA-Z0-9_-]+:)?itemref\b([^>]*)\/?>/gi;
	let spineMatch: RegExpExecArray | null;

	while ((spineMatch = spineRegex.exec(opfXml)) !== null) {
		const attrs = spineMatch[1] ?? '';
		const idref = getXmlAttr(attrs, 'idref');
		if (!idref) continue;
		const entry = manifest.get(idref);
		if (entry) {
			chapterPaths.push(normalizeZipPath(opfDir, entry.href));
		}
	}

	// Fallback در صورت خالی بودن spine
	if (chapterPaths.length === 0) {
		for (const entry of manifest.values()) {
			if (
				entry.mediaType.includes('html') ||
				/\.(x?html?|htm)$/i.test(entry.href)
			) {
				chapterPaths.push(normalizeZipPath(opfDir, entry.href));
			}
		}
	}

	// ۵. استخراج متن فصول به ترتیب
	const chaptersText: string[] = [];
	for (const chapterPath of chapterPaths) {
		const chapterFile = findZipFile(zip, chapterPath);
		if (!chapterFile) continue;

		const html = await chapterFile.async('string');
		const cleaned = htmlToStructuredText(html);
		if (cleaned.length > 0) {
			chaptersText.push(cleaned);
		}
	}

	const fullText = chaptersText.join('\n\n');
	if (!fullText.trim()) {
		throw new Error(
			'هیچ متنی از این EPUB استخراج نشد (احتمالاً فایل رمزگذاری/DRM است).',
		);
	}

	return { title, text: fullText };
}

export async function extractBookFromAsset(
	asset: DocumentPicker.DocumentPickerAsset,
): Promise<ExtractedBook> {
	const fileName = asset.name || 'book.epub';
	const lowerName = fileName.toLowerCase();
	const baseTitle =
		fileName.replace(/\.(epub|txt|md)$/i, '').trim() || 'کتاب بدون عنوان';

	if (lowerName.endsWith('.epub')) {
		const bytes = await readAssetBytes(asset);
		const { title, text } = await extractEpub(bytes, baseTitle);
		const chunks = splitIntoChunks(text);
		if (chunks.length === 0) {
			throw new Error('هیچ قطعهٔ متنی معتبری در این کتاب یافت نشد.');
		}
		return { title, fileName, chunks };
	}

	if (lowerName.endsWith('.txt') || lowerName.endsWith('.md')) {
		const rawText = await readAssetText(asset);
		const chunks = splitIntoChunks(rawText);
		if (chunks.length === 0) {
			throw new Error('فایل متنی انتخاب‌شده خالی است.');
		}
		return { title: baseTitle, fileName, chunks };
	}

	throw new Error(
		'فرمت پشتیبانی نمی‌شود. لطفاً فایل با پسوند .epub، .txt یا .md انتخاب کن.',
	);
}
