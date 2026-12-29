import {
	getGlossaryTerms,
	getPendingChunks,
	getPreviousCompletedChunk,
	markChunksStatus,
	saveBatchTranslations,
} from '../db/database';
import type { Chunk, GlossaryTerm } from '../types/werger';
import {
	buildThinkingGenerationConfig,
	getOrderedFallbackModels,
	loadSettings,
	saveLastWorkingModel,
	type AppSettings,
} from './settingsService';

export interface TranslationRunCallbacks {
	onLog: (message: string) => void;
	onModelChange: (modelId: string, engine: 'local' | 'server') => void;
	onBatchSaved: (savedCount: number) => Promise<void> | void;
}

export interface TranslationRunOptions {
	bookId: number;
	maxBatches?: number; // مثلاً 1 برای دکمهٔ «ترجمهٔ سریع ۱ دسته»
	signal: AbortSignal;
	callbacks: TranslationRunCallbacks;
}

interface TranslatedItem {
	id: number;
	translated_text: string;
}

const sleep = (ms: number, signal?: AbortSignal) =>
	new Promise<void>((resolve, reject) => {
		if (signal?.aborted) {
			reject(new Error('ABORTED'));
			return;
		}
		const timer = setTimeout(resolve, ms);
		signal?.addEventListener(
			'abort',
			() => {
				clearTimeout(timer);
				reject(new Error('ABORTED'));
			},
			{ once: true },
		);
	});

function filterRelevantGlossary(
	chunks: Chunk[],
	allTerms: GlossaryTerm[],
): GlossaryTerm[] {
	if (allTerms.length === 0) return [];
	const combinedLower = chunks
		.map((c) => c.source_text)
		.join('\n')
		.toLowerCase();
	return allTerms.filter(
		(t) => t.source_term && combinedLower.includes(t.source_term.toLowerCase()),
	);
}

function buildSystemInstruction(
	persona: string,
	matchedGlossary: GlossaryTerm[],
): string {
	const glossaryBlock =
		matchedGlossary.length > 0
			? `\nواژه‌نامهٔ الزامی این بخش (اصطلاحات زیر را دقیقاً با معادل داده‌شده ترجمه کن):\n${matchedGlossary
					.map((t) => `- ${t.source_term} =>${t.target_term}`)
					.join('\n')}`
			: '';

	return `${persona}

قوانین غیرقابل‌تغییر:
۱. یک آرایهٔ JSON از قطعات انگلیسی دریافت می‌کنی. مقدار "source_text" هر آیتم را به فارسی روان، دقیق و طبیعی ترجمه کن.
۲. خروجی باید فقط و فقط یک آرایهٔ JSON معتبر باشد و هیچ متن توضیحی قبل یا بعد آن ننویسی.
۳. برای هر آیتم در خروجی دقیقاً کلیدهای "id" (همان عدد ورودی) و "translated_text" (ترجمهٔ فارسی) را برگردان.
۴. تعداد آیتم‌های خروجی باید دقیقاً برابر با تعداد آیتم‌های ورودی باشد و ساختار تیترهای مارک‌داون (# یا ##) حفظ شود.${glossaryBlock}`;
}

function buildUserPrompt(
	chunks: Chunk[],
	previousContext: string | null,
): string {
	const payload = chunks.map((c) => ({
		id: c.id,
		chunk_index: c.chunk_index,
		source_text: c.source_text,
	}));

	const contextSection = previousContext
		? `بافت پاراگراف قبلی (صرفاً جهت حفظ پیوستگی لحن؛ این بخش را در خروجی نیاور):\n${previousContext.slice(
				0,
				500,
			)}\n\n---\n\n`
		: '';

	return `${contextSection}آرایهٔ ورودی برای ترجمه:\n${JSON.stringify(payload, null, 2)}`;
}

function extractJsonArrayFromText(rawText: string): TranslatedItem[] {
	const cleaned = rawText
		.trim()
		.replace(/^```(?:json)?\s*/i, '')
		.replace(/\s*```$/i, '')
		.trim();

	const tryParse = (candidate: string): TranslatedItem[] | null => {
		try {
			const parsed = JSON.parse(candidate);
			if (Array.isArray(parsed)) return parsed;
			if (parsed && Array.isArray(parsed.translations))
				return parsed.translations;
			if (parsed && Array.isArray(parsed.items)) return parsed.items;
			return null;
		} catch {
			return null;
		}
	};

	const direct = tryParse(cleaned);
	if (direct) return direct;

	// استخراج محدودهٔ [ ... ] در صورتی که مدل متن اضافه قبل یا بعد JSON نوشته باشد
	const firstBracket = cleaned.indexOf('[');
	const lastBracket = cleaned.lastIndexOf(']');
	if (firstBracket !== -1 && lastBracket > firstBracket) {
		const sliced = tryParse(cleaned.slice(firstBracket, lastBracket + 1));
		if (sliced) return sliced;
	}

	throw new Error('خروجی مدل ساختار JSON معتبر نداشت.');
}

function mapParsedResultsToChunks(
	parsedItems: any[],
	batch: Chunk[],
): { id: number; translatedText: string }[] {
	const byId = new Map<number, string>();
	const byIndex = new Map<number, string>();

	for (const item of parsedItems) {
		if (!item || typeof item !== 'object') continue;
		const text =
			typeof item.translated_text === 'string'
				? item.translated_text
				: typeof item.translatedText === 'string'
					? item.translatedText
					: typeof item.translation === 'string'
						? item.translation
						: '';

		const trimmed = text.trim();
		if (!trimmed) continue;

		if (item.id !== undefined && Number.isFinite(Number(item.id))) {
			byId.set(Number(item.id), trimmed);
		}
		if (
			item.chunk_index !== undefined &&
			Number.isFinite(Number(item.chunk_index))
		) {
			byIndex.set(Number(item.chunk_index), trimmed);
		}
	}

	const matched: { id: number; translatedText: string }[] = [];
	for (let i = 0; i < batch.length; i++) {
		const chunk = batch[i];
		let text = byId.get(chunk.id) ?? byIndex.get(chunk.chunk_index);

		// Fallback ترتیبی اگر تعداد آیتم‌ها دقیقاً برابر بود ولی مدل id را جا انداخته بود
		if (!text && parsedItems.length === batch.length) {
			const fallbackItem = parsedItems[i];
			const raw =
				fallbackItem?.translated_text ??
				fallbackItem?.translatedText ??
				fallbackItem?.translation;
			if (typeof raw === 'string' && raw.trim()) {
				text = raw.trim();
			}
		}

		if (text) {
			matched.push({ id: chunk.id, translatedText: text });
		}
	}

	return matched;
}

async function checkServerAvailable(
	serverUrl: string,
	signal: AbortSignal,
): Promise<boolean> {
	const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
	if (!cleanUrl) return false;

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 3500);
	const onAbort = () => controller.abort();
	signal.addEventListener('abort', onAbort, { once: true });

	try {
		const res = await fetch(`${cleanUrl}/health`, {
			method: 'GET',
			signal: controller.signal,
		});
		return res.ok;
	} catch {
		return false;
	} finally {
		clearTimeout(timeout);
		signal.removeEventListener('abort', onAbort);
	}
}

async function callRemoteServerBatch(
	serverUrl: string,
	batch: Chunk[],
	systemInstruction: string,
	previousContext: string | null,
	signal: AbortSignal,
): Promise<{ id: number; translatedText: string }[]> {
	const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
	const res = await fetch(`${cleanUrl}/translate-batch`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		signal,
		body: JSON.stringify({
			systemInstruction,
			previousContext,
			chunks: batch.map((c) => ({
				id: c.id,
				chunk_index: c.chunk_index,
				source_text: c.source_text,
			})),
		}),
	});

	if (!res.ok) {
		const errText = await res.text();
		throw new Error(
			`خطای سرور Wergêr (${res.status}): ${errText.slice(0, 140)}`,
		);
	}

	const data = await res.json();
	const items = Array.isArray(data)
		? data
		: Array.isArray(data?.translations)
			? data.translations
			: [];
	const mapped = mapParsedResultsToChunks(items, batch);
	if (mapped.length === 0) {
		throw new Error('سرور هیچ ترجمهٔ معتبری برنگرداند.');
	}
	return mapped;
}

class GeminiHttpError extends Error {
	status: number;
	body: string;
	constructor(status: number, body: string) {
		super(`API Error ${status}: ${body.slice(0, 180)}`);
		this.status = status;
		this.body = body;
	}
}

async function callGeminiSingleRequest(params: {
	apiKey: string;
	modelId: string;
	systemInstruction: string;
	userPrompt: string;
	useThinking: boolean;
	thinkingLevel: AppSettings['thinkingLevel'];
	signal: AbortSignal;
}): Promise<string> {
	const {
		apiKey,
		modelId,
		systemInstruction,
		userPrompt,
		useThinking,
		thinkingLevel,
		signal,
	} = params;

	const isGemma = modelId.toLowerCase().startsWith('gemma-');
	const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
		modelId,
	)}:generateContent?key=${encodeURIComponent(apiKey)}`;

	const generationConfig: Record<string, unknown> = {
		temperature: 0.3,
	};

	if (!isGemma) {
		generationConfig.responseMimeType = 'application/json';
	}

	if (useThinking && thinkingLevel !== 'default') {
		const thinkingPart = buildThinkingGenerationConfig(thinkingLevel);
		if (thinkingPart) {
			Object.assign(generationConfig, thinkingPart);
		}
	}

	const body: Record<string, unknown> = {
		generationConfig,
		contents: [
			{
				role: 'user',
				parts: [
					{
						text: isGemma
							? `${systemInstruction}\n\n---\n\n${userPrompt}`
							: userPrompt,
					},
				],
			},
		],
	};

	if (!isGemma) {
		body.systemInstruction = {
			parts: [{ text: systemInstruction }],
		};
	}

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 90000);
	const onParentAbort = () => controller.abort();
	signal.addEventListener('abort', onParentAbort, { once: true });

	try {
		const res = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			signal: controller.signal,
			body: JSON.stringify(body),
		});

		if (!res.ok) {
			const errText = await res.text();
			throw new GeminiHttpError(res.status, errText);
		}

		const data = await res.json();
		const parts = data?.candidates?.[0]?.content?.parts;
		if (!Array.isArray(parts) || parts.length === 0) {
			const reason = data?.promptFeedback?.blockReason || 'پاسخ خالی از مدل';
			throw new Error(`مسدودشدن یا پاسخ نامعتبر از مدل (${reason})`);
		}

		// برخی مدل‌های Thinking بخش فکر (thought: true) را جدا برمی‌گردانند؛ فقط متن پاسخ نهایی را می‌گیریم
		const answerText = parts
			.filter((p: any) => !p?.thought && typeof p?.text === 'string')
			.map((p: any) => p.text)
			.join('');

		const finalText =
			answerText || parts.map((p: any) => p?.text ?? '').join('');
		if (!finalText.trim()) {
			throw new Error('متن ترجمه‌شده در پاسخ API خالی بود.');
		}
		return finalText;
	} catch (err: any) {
		if (signal.aborted) {
			throw new Error('ABORTED');
		}
		if (err?.name === 'AbortError') {
			throw new Error('زمان پاسخ‌دهی مدل به پایان رسید (Timeout 90s).');
		}
		throw err;
	} finally {
		clearTimeout(timeout);
		signal.removeEventListener('abort', onParentAbort);
	}
}

export async function runBookTranslation(
	options: TranslationRunOptions,
): Promise<{ totalTranslated: number; stoppedByUser: boolean }> {
	const { bookId, maxBatches, signal, callbacks } = options;
	const settings = await loadSettings();

	// تصمیم‌گیری هیبریدی بین سرور و موتور محلی
	let useServer = false;
	if (settings.mode === 'server') {
		if (!settings.serverUrl.trim()) {
			throw new Error(
				'حالت «فقط سرور» انتخاب شده اما آدرس سرور در تنظیمات خالی است.',
			);
		}
		const online = await checkServerAvailable(settings.serverUrl, signal);
		if (!online) {
			throw new Error(
				'سرور Wergêr در دسترس نیست. حالت را روی «خودکار» یا «محلی» بگذار.',
			);
		}
		useServer = true;
		callbacks.onModelChange('Wergêr Server', 'server');
		callbacks.onLog('اتصال به سرور شخصی Wergêr برقرار شد.');
	} else if (settings.mode === 'auto' && settings.serverUrl.trim()) {
		callbacks.onLog('بررسی دسترسی سرور شخصی (حالت هیبریدی)...');
		const online = await checkServerAvailable(settings.serverUrl, signal);
		if (online) {
			useServer = true;
			callbacks.onModelChange('Wergêr Server', 'server');
			callbacks.onLog('سرور آنلاین است؛ پردازش از طریق سرور انجام می‌شود.');
		} else {
			callbacks.onLog('سرور در دسترس نیست ← سوییچ خودکار به موتور محلی گوشی.');
		}
	}

	if (!useServer && !settings.apiKey.trim()) {
		throw new Error('کلید Gemini API در بخش تنظیمات وارد نشده است.');
	}

	const allGlossary = await getGlossaryTerms(bookId);
	const candidateModels = getOrderedFallbackModels(settings);
	let activeModelIndex = 0;

	if (!useServer) {
		callbacks.onModelChange(candidateModels[0], 'local');
	}

	let totalTranslated = 0;
	let batchesDone = 0;

	while (!signal.aborted) {
		if (maxBatches !== undefined && batchesDone >= maxBatches) {
			break;
		}

		const batch = await getPendingChunks(bookId, settings.batchSize);
		if (batch.length === 0) {
			callbacks.onLog('تمام قطعات این کتاب با موفقیت ترجمه شده‌اند.');
			break;
		}

		const chunkIds = batch.map((c) => c.id);
		const startIdx = batch[0].chunk_index + 1;
		const endIdx = batch[batch.length - 1].chunk_index + 1;

		await markChunksStatus(chunkIds, 'processing');

		try {
			const prevChunk = await getPreviousCompletedChunk(
				bookId,
				batch[0].chunk_index,
			);
			const matchedGlossary = filterRelevantGlossary(batch, allGlossary);
			const systemInstruction = buildSystemInstruction(
				settings.systemPersona,
				matchedGlossary,
			);
			const userPrompt = buildUserPrompt(
				batch,
				prevChunk?.translated_text ?? null,
			);

			let translatedResults: { id: number; translatedText: string }[] = [];

			if (useServer) {
				callbacks.onLog(`ارسال چانک ${startIdx} تا ${endIdx} به سرور...`);
				try {
					translatedResults = await callRemoteServerBatch(
						settings.serverUrl,
						batch,
						systemInstruction,
						prevChunk?.translated_text ?? null,
						signal,
					);
				} catch (serverErr: any) {
					if (settings.mode === 'auto' && settings.apiKey.trim()) {
						callbacks.onLog(
							`خطا در سرور (${serverErr?.message}) ← بازگشت خودکار به موتور محلی گوشی.`,
						);
						useServer = false;
						callbacks.onModelChange(candidateModels[activeModelIndex], 'local');
					} else {
						throw serverErr;
					}
				}
			}

			if (!useServer) {
				let succeeded = false;
				let lastError: Error | null = null;

				while (activeModelIndex < candidateModels.length && !signal.aborted) {
					const modelId = candidateModels[activeModelIndex];
					callbacks.onModelChange(modelId, 'local');
					callbacks.onLog(
						`ترجمهٔ چانک ${startIdx} تا ${endIdx} با ${modelId}${
							matchedGlossary.length > 0
								? ` (${matchedGlossary.length} واژهٔ تخصصی)`
								: ''
						}...`,
					);

					try {
						let rawText: string;
						try {
							rawText = await callGeminiSingleRequest({
								apiKey: settings.apiKey.trim(),
								modelId,
								systemInstruction,
								userPrompt,
								useThinking: settings.thinkingLevel !== 'default',
								thinkingLevel: settings.thinkingLevel,
								signal,
							});
						} catch (err: any) {
							// اگر فقط به‌خاطر Thinking خطای 400 داد، همین مدل را بدون Thinking تکرار کن
							if (
								err instanceof GeminiHttpError &&
								err.status === 400 &&
								/thinking/i.test(err.body)
							) {
								callbacks.onLog(
									`مدل ${modelId} از Thinking پشتیبانی نمی‌کند ← تکرار بدون Thinking...`,
								);
								rawText = await callGeminiSingleRequest({
									apiKey: settings.apiKey.trim(),
									modelId,
									systemInstruction,
									userPrompt,
									useThinking: false,
									thinkingLevel: 'default',
									signal,
								});
							} else {
								throw err;
							}
						}

						const parsedArray = extractJsonArrayFromText(rawText);
						translatedResults = mapParsedResultsToChunks(parsedArray, batch);

						if (translatedResults.length === 0) {
							throw new Error(
								'هیچ قطعه‌ای از خروجی JSON با چانک‌های ارسالی منطبق نشد.',
							);
						}

						await saveLastWorkingModel(modelId);
						succeeded = true;
						break;
					} catch (err: any) {
						if (err?.message === 'ABORTED' || signal.aborted) {
							throw new Error('ABORTED');
						}

						lastError = err instanceof Error ? err : new Error(String(err));

						const isInvalidKey =
							err instanceof GeminiHttpError &&
							(err.status === 401 ||
								/API_KEY_INVALID|API key not valid/i.test(err.body));
						if (isInvalidKey) {
							throw new Error(
								'کلید API نامعتبر است. لطفاً کلید را در تنظیمات اصلاح کن.',
							);
						}

						const shouldSwitchModel =
							(settings.autoFallback || settings.model === 'auto') &&
							activeModelIndex + 1 < candidateModels.length &&
							(err instanceof GeminiHttpError
								? [400, 403, 404, 429, 500, 503].includes(err.status)
								: true);

						if (shouldSwitchModel) {
							const reason =
								err instanceof GeminiHttpError
									? err.status === 429
										? 'اتمام سهمیه (429)'
										: `خطای ${err.status}`
									: 'خطای پردازش پاسخ';
							const nextModel = candidateModels[activeModelIndex + 1];
							callbacks.onLog(
								`مدل ${modelId} به ${reason} خورد ← سوییچ خودکار به ${nextModel}`,
							);
							activeModelIndex++;
							await sleep(1200, signal);
							continue;
						}

						throw lastError;
					}
				}

				if (!succeeded) {
					throw (
						lastError ??
						new Error(
							'سهمیهٔ همهٔ مدل‌های جایگزین تمام شده است. کمی بعد دوباره تلاش کن.',
						)
					);
				}
			}

			// ذخیرهٔ چانک‌های ترجمه‌شده در SQLite
			await saveBatchTranslations(translatedResults);

			// اگر چند چانک از دسته جا افتاده بودند، به pending برگردان تا در دور بعدی ترجمه شوند
			const savedSet = new Set(translatedResults.map((r) => r.id));
			const missedIds = chunkIds.filter((id) => !savedSet.has(id));
			if (missedIds.length > 0) {
				await markChunksStatus(missedIds, 'pending');
				callbacks.onLog(
					`${translatedResults.length} چانک ذخیره شد (${missedIds.length} چانک برای تلاش مجدد در صف ماند).`,
				);
			} else {
				callbacks.onLog(
					`✓ چانک ${startIdx} تا ${endIdx} با موفقیت در SQLite ذخیره شد.`,
				);
			}

			totalTranslated += translatedResults.length;
			batchesDone++;
			await callbacks.onBatchSaved(translatedResults.length);

			// توقف کوتاه بین دسته‌ها برای جلوگیری از عبور از RPM
			if (maxBatches === undefined || batchesDone < maxBatches) {
				await sleep(2500, signal);
			}
		} catch (err: any) {
			// جلوگیری از قفل شدن چانک‌ها در حالت processing
			if (err?.message === 'ABORTED' || signal.aborted) {
				await markChunksStatus(chunkIds, 'pending');
				callbacks.onLog(
					'فرآیند ترجمه توسط کاربر متوقف شد (چانک‌های ناتمام حفظ شدند).',
				);
				return { totalTranslated, stoppedByUser: true };
			}

			await markChunksStatus(chunkIds, 'pending');
			throw err;
		}
	}

	return { totalTranslated, stoppedByUser: signal.aborted };
}
