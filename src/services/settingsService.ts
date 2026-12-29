import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import {
	getAllSettingsMap,
	initDatabase,
	saveSettingsMap,
} from '../db/database';
import type {
	AvailableModel,
	ThinkingLevel,
	TranslationMode,
} from '../types/werger';

const SECURE_API_KEY_NAME = 'werger_gemini_api_key';
export const FALLBACK_MODEL_ID = 'gemini-3.6-flash';

// حذف مدل‌های غیرمرتبط با ترجمه کتاب (تصویر، موسیقی، رباتیک، ویدیو، ایجنت، صدا و...)
const IRRELEVANT_MODEL_PATTERN =
	/image|nano[\s-]?banana|imagen|veo|lyria|omni|robotics|transcribe|deep[\s-]?research|antigravity|embedding|aqa|tts|audio|speech|live|computer[\s-]?use|music|clip/i;

export interface AppSettings {
	apiKey: string;
	mode: TranslationMode;
	serverUrl: string;
	model: string; // 'auto' یا شناسه دقیق مدل
	thinkingLevel: ThinkingLevel;
	autoFallback: boolean;
	lastWorkingModel: string;
	batchSize: number;
	systemPersona: string;
	cachedModels: AvailableModel[];
}

export const DEFAULT_SETTINGS: AppSettings = {
	apiKey: '',
	mode: 'auto',
	serverUrl: '',
	model: 'auto',
	thinkingLevel: 'default',
	autoFallback: true,
	lastWorkingModel: '',
	batchSize: 15,
	systemPersona:
		'تو یک مترجم ارشد و متخصص هستی. لحن ترجمه باید دقیق، آکادمیک، روان و وفادار به متن اصلی باشد.',
	cachedModels: [],
};

export function isTranslationCandidateModel(
	id: string,
	displayName = '',
): boolean {
	const cleanId = id.trim().toLowerCase();
	if (!cleanId) return false;

	// فقط خانوادهٔ مدل‌های متنی Gemini و Gemma
	if (!/^(gemini|gemma)-/.test(cleanId)) return false;

	if (IRRELEVANT_MODEL_PATTERN.test(cleanId)) return false;
	if (displayName && IRRELEVANT_MODEL_PATTERN.test(displayName)) return false;

	return true;
}

async function readSecret(key: string): Promise<string> {
	if (Platform.OS === 'web') {
		try {
			return globalThis.localStorage?.getItem(key) ?? '';
		} catch {
			return '';
		}
	}
	return (await SecureStore.getItemAsync(key)) ?? '';
}

async function writeSecret(key: string, value: string): Promise<void> {
	const trimmed = value.trim();
	if (Platform.OS === 'web') {
		try {
			if (trimmed) {
				globalThis.localStorage?.setItem(key, trimmed);
			} else {
				globalThis.localStorage?.removeItem(key);
			}
		} catch {
			// محیط مرورگر محدود
		}
		return;
	}

	if (trimmed) {
		await SecureStore.setItemAsync(key, trimmed);
	} else {
		await SecureStore.deleteItemAsync(key);
	}
}

function parseCachedModels(raw?: string): AvailableModel[] {
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		// پاک‌سازی مدل‌های غیرمرتبطِ کش‌شده از نسخه‌های قبلی
		return parsed
			.filter(
				(m) =>
					m &&
					isTranslationCandidateModel(
						String(m.id ?? ''),
						String(m.displayName ?? ''),
					),
			)
			.sort((a, b) => getModelPriorityScore(b) - getModelPriorityScore(a));
	} catch {
		return [];
	}
}

export async function loadSettings(): Promise<AppSettings> {
	await initDatabase();
	const [apiKey, map] = await Promise.all([
		readSecret(SECURE_API_KEY_NAME),
		getAllSettingsMap(),
	]);

	const rawMode = map.mode as TranslationMode | undefined;
	const mode: TranslationMode =
		rawMode === 'local' || rawMode === 'server' || rawMode === 'auto'
			? rawMode
			: DEFAULT_SETTINGS.mode;

	const rawThinking = map.thinkingLevel as ThinkingLevel | undefined;
	const thinkingLevel: ThinkingLevel =
		rawThinking === 'default' ||
		rawThinking === 'low' ||
		rawThinking === 'medium' ||
		rawThinking === 'high'
			? rawThinking
			: DEFAULT_SETTINGS.thinkingLevel;

	const parsedBatch = parseInt(map.batchSize ?? '', 10);
	const batchSize =
		Number.isFinite(parsedBatch) && parsedBatch >= 1 && parsedBatch <= 50
			? parsedBatch
			: DEFAULT_SETTINGS.batchSize;

	const autoFallback =
		map.autoFallback === undefined ? true : map.autoFallback === 'true';

	const cachedModels = parseCachedModels(map.cachedModels);
	const rawLastWorking = (map.lastWorkingModel ?? '').trim();
	const lastWorkingModel = isTranslationCandidateModel(rawLastWorking)
		? rawLastWorking
		: '';

	return {
		apiKey,
		mode,
		serverUrl: map.serverUrl ?? DEFAULT_SETTINGS.serverUrl,
		model: map.model || DEFAULT_SETTINGS.model,
		thinkingLevel,
		autoFallback,
		lastWorkingModel,
		batchSize,
		systemPersona: map.systemPersona || DEFAULT_SETTINGS.systemPersona,
		cachedModels,
	};
}

export async function saveSettings(settings: AppSettings): Promise<void> {
	await initDatabase();
	await writeSecret(SECURE_API_KEY_NAME, settings.apiKey);

	const safeBatch = Math.min(
		50,
		Math.max(1, Math.round(settings.batchSize) || 15),
	);
	const cleanModels = (settings.cachedModels ?? []).filter((m) =>
		isTranslationCandidateModel(m.id, m.displayName),
	);

	await saveSettingsMap({
		mode: settings.mode,
		serverUrl: settings.serverUrl.trim().replace(/\/+$/, ''),
		model: settings.model.trim() || 'auto',
		thinkingLevel: settings.thinkingLevel,
		autoFallback: String(Boolean(settings.autoFallback)),
		lastWorkingModel: settings.lastWorkingModel.trim(),
		batchSize: String(safeBatch),
		systemPersona:
			settings.systemPersona.trim() || DEFAULT_SETTINGS.systemPersona,
		cachedModels: JSON.stringify(cleanModels),
	});
}

export async function saveLastWorkingModel(modelId: string): Promise<void> {
	await initDatabase();
	await saveSettingsMap({ lastWorkingModel: modelId.trim() });
}

function getModelPriorityScore(model: AvailableModel): number {
	const id = model.id.toLowerCase();
	let score = 0;

	// اولویت‌بندی نسل‌ها با در نظر گرفتن کیفیت ترجمه
	if (id.includes('gemini-4') || id.includes('helium')) {
		score += 400;
	} else if (id.includes('gemini-3')) {
		score += 320;
	} else if (
		id.includes('gemini-flash-latest') ||
		id.includes('gemini-pro-latest')
	) {
		score += 290;
	} else if (id.includes('gemini-2.5')) {
		score += 260;
	} else if (id.includes('gemini-2')) {
		score += 210;
	} else if (id.startsWith('gemma-')) {
		score += 140;
	} else {
		score += 100;
	}

	// استخراج نسخه اعشاری (مثلاً 3.8 بالاتر از 3.7 و 3.6)
	const versionMatch = id.match(/(?:gemini|gemma)-(\d+)(?:\.(\d+))?/);
	if (versionMatch) {
		const major = parseInt(versionMatch[1] ?? '0', 10);
		const minor = parseInt(versionMatch[2] ?? '0', 10);
		score += major * 15 + minor * 4;
	}

	// مدل‌های سریع/متعادل برای ترجمه کتاب ارجح‌اند
	if (id.includes('neon') || id.includes('helium') || id.includes('flash')) {
		score += 30;
	} else if (
		id.includes('argon') ||
		id.includes('carbon') ||
		id.includes('pro')
	) {
		score += 20;
	}

	// امتیاز بیشتر برای Gemmaهای بزرگ‌تر
	const paramMatch = id.match(/(\d+)b/);
	if (id.startsWith('gemma-') && paramMatch) {
		score += Math.min(40, parseInt(paramMatch[1], 10));
	}

	if (model.supportsThinking) score += 8;
	if (id.includes('lite')) score -= 6;
	if (id.includes('preview') || id.includes('exp')) score -= 4;

	return score;
}

export function resolveEffectiveModel(
	modelSelection: string,
	cachedModels: AvailableModel[],
	lastWorkingModel = '',
): string {
	const trimmed = modelSelection.trim();
	if (trimmed && trimmed !== 'auto') {
		return trimmed;
	}

	if (lastWorkingModel && isTranslationCandidateModel(lastWorkingModel)) {
		return lastWorkingModel;
	}

	if (cachedModels.length > 0) {
		const sorted = [...cachedModels].sort(
			(a, b) => getModelPriorityScore(b) - getModelPriorityScore(a),
		);
		return sorted[0].id;
	}

	return FALLBACK_MODEL_ID;
}

/**
 * زنجیرهٔ مرتب مدل‌ها برای Auto-Probe و Auto-Fallback حین ترجمه
 */
export function getOrderedFallbackModels(settings: AppSettings): string[] {
	const ordered: string[] = [];
	const pushUnique = (id: string) => {
		const clean = id.trim();
		if (clean && clean !== 'auto' && !ordered.includes(clean)) {
			ordered.push(clean);
		}
	};

	if (settings.model !== 'auto') {
		pushUnique(settings.model);
		if (!settings.autoFallback) {
			return ordered;
		}
	}

	// اگر قبلاً مدل سالمی روی این کلید تایید شده، اول از همه آن را امتحان کن
	if (
		settings.lastWorkingModel &&
		isTranslationCandidateModel(settings.lastWorkingModel)
	) {
		pushUnique(settings.lastWorkingModel);
	}

	const sortedCached = [...settings.cachedModels]
		.filter((m) => isTranslationCandidateModel(m.id, m.displayName))
		.sort((a, b) => getModelPriorityScore(b) - getModelPriorityScore(a));

	for (const m of sortedCached) {
		pushUnique(m.id);
	}

	// مدل‌های جایگزین پیش‌فرض در صورت خالی بودن کش
	for (const fallback of [
		'gemini-3.8-flash',
		'gemini-3.7-flash',
		'gemini-3.6-flash',
		'gemini-flash-latest',
		'gemini-flash-lite-latest',
	]) {
		pushUnique(fallback);
	}

	return ordered;
}

export function buildThinkingGenerationConfig(
	thinkingLevel: ThinkingLevel,
): Record<string, unknown> | undefined {
	if (thinkingLevel === 'default') {
		return undefined;
	}

	return {
		thinkingConfig: {
			thinkingLevel: thinkingLevel.toUpperCase(),
		},
	};
}

export async function fetchAvailableModels(
	apiKey: string,
): Promise<{ ok: boolean; models: AvailableModel[]; message: string }> {
	const key = apiKey.trim();
	if (!key) {
		return {
			ok: false,
			models: [],
			message:
				'ابتدا کلید Gemini API را وارد کن تا لیست مدل‌های فعال دریافت شود.',
		};
	}

	const collected: AvailableModel[] = [];
	let pageToken: string | undefined;
	let pages = 0;

	try {
		while (pages < 6) {
			pages++;
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), 12000);

			try {
				const params = new URLSearchParams({ key, pageSize: '100' });
				if (pageToken) params.set('pageToken', pageToken);

				const url = `https://generativelanguage.googleapis.com/v1beta/models?${params.toString()}`;
				const res = await fetch(url, {
					method: 'GET',
					signal: controller.signal,
				});

				if (!res.ok) {
					const errText = await res.text();
					if (res.status === 401 || res.status === 403) {
						return {
							ok: false,
							models: [],
							message: `کلید API نامعتبر یا بدون مجوز است (کد ${res.status}).`,
						};
					}
					return {
						ok: false,
						models: [],
						message: `خطا در دریافت لیست مدل‌ها (${res.status}): ${errText.slice(0, 140)}`,
					};
				}

				const data = await res.json();
				const rawModels = Array.isArray(data?.models) ? data.models : [];

				for (const item of rawModels) {
					const methods: string[] = Array.isArray(
						item?.supportedGenerationMethods,
					)
						? item.supportedGenerationMethods
						: [];
					if (!methods.includes('generateContent')) continue;

					const rawName = String(item?.name ?? '');
					const id = rawName.replace(/^models\//, '').trim();
					const displayName = String(item?.displayName || id);

					if (!isTranslationCandidateModel(id, displayName)) continue;

					collected.push({
						id,
						displayName,
						description: String(item?.description || ''),
						inputTokenLimit: Number(item?.inputTokenLimit) || 0,
						outputTokenLimit: Number(item?.outputTokenLimit) || 0,
						supportsThinking: Boolean(item?.thinking),
					});
				}

				pageToken =
					typeof data?.nextPageToken === 'string'
						? data.nextPageToken
						: undefined;
				if (!pageToken) break;
			} finally {
				clearTimeout(timeout);
			}
		}

		const uniqueMap = new Map<string, AvailableModel>();
		for (const m of collected) {
			if (!uniqueMap.has(m.id)) {
				uniqueMap.set(m.id, m);
			}
		}

		const sortedModels = Array.from(uniqueMap.values()).sort(
			(a, b) => getModelPriorityScore(b) - getModelPriorityScore(a),
		);

		if (sortedModels.length === 0) {
			return {
				ok: false,
				models: [],
				message: 'هیچ مدل متنی مناسب ترجمه روی این کلید API یافت نشد.',
			};
		}

		await initDatabase();
		await saveSettingsMap({ cachedModels: JSON.stringify(sortedModels) });

		return {
			ok: true,
			models: sortedModels,
			message: `${sortedModels.length} مدل متنی مناسب ترجمه دریافت شد (مدل‌های تصویری/صوتی حذف شدند).`,
		};
	} catch (err: any) {
		if (err?.name === 'AbortError') {
			return {
				ok: false,
				models: [],
				message:
					'دریافت لیست مدل‌ها بیش از حد طول کشید (Timeout). VPN را چک کن.',
			};
		}
		return {
			ok: false,
			models: [],
			message: `خطای شبکه: ${err?.message || String(err)}`,
		};
	}
}

async function pingSingleModel(
	apiKey: string,
	modelName: string,
	thinkingLevel: ThinkingLevel,
): Promise<{
	ok: boolean;
	status: number;
	invalidKey?: boolean;
	thinkingUnsupported?: boolean;
	quotaExceeded?: boolean;
	rawError?: string;
}> {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 12000);

	try {
		const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
			modelName,
		)}:generateContent?key=${encodeURIComponent(apiKey)}`;

		const generationConfig = buildThinkingGenerationConfig(thinkingLevel);
		const body: Record<string, unknown> = {
			contents: [{ role: 'user', parts: [{ text: 'OK' }] }],
		};
		if (generationConfig) {
			body.generationConfig = generationConfig;
		}

		const res = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			signal: controller.signal,
			body: JSON.stringify(body),
		});

		if (res.ok) {
			return { ok: true, status: res.status };
		}

		const errText = await res.text();
		const invalidKey =
			res.status === 401 || /API_KEY_INVALID|API key not valid/i.test(errText);
		const thinkingUnsupported = res.status === 400 && /thinking/i.test(errText);
		const quotaExceeded = res.status === 429;

		return {
			ok: false,
			status: res.status,
			invalidKey,
			thinkingUnsupported,
			quotaExceeded,
			rawError: errText.slice(0, 160),
		};
	} catch (err: any) {
		return {
			ok: false,
			status: 0,
			rawError:
				err?.name === 'AbortError' ? 'Timeout' : err?.message || String(err),
		};
	} finally {
		clearTimeout(timeout);
	}
}

/**
 * یافتن خودکار بهترین مدلِ دارای سهمیه روی کلید کاربر
 */
export async function probeBestWorkingModel(
	settings: AppSettings,
	onProgress?: (statusText: string) => void,
): Promise<{
	ok: boolean;
	resolvedModel?: string;
	models: AvailableModel[];
	skippedCount: number;
	message: string;
}> {
	const key = settings.apiKey.trim();
	if (!key) {
		return {
			ok: false,
			models: settings.cachedModels,
			skippedCount: 0,
			message: 'ابتدا کلید Gemini API را وارد کن.',
		};
	}

	let modelsPool = settings.cachedModels;
	if (modelsPool.length === 0) {
		onProgress?.('در حال دریافت لیست مدل‌های متنی...');
		const fetched = await fetchAvailableModels(key);
		if (fetched.ok) {
			modelsPool = fetched.models;
		}
	}

	// ساخت لیست کاندیداها (در حالت Auto، اولویت‌بندی‌شده از بهترین به سبک‌تر)
	const candidates = getOrderedFallbackModels({
		...settings,
		cachedModels: modelsPool,
		// اگر در حالت Auto هستیم و می‌خواهیم از نو بهترین مدل را پیدا کنیم، کل لیست را می‌سنجیم
		lastWorkingModel:
			settings.model === 'auto' ? '' : settings.lastWorkingModel,
	}).slice(0, 16);

	let skippedCount = 0;

	for (let i = 0; i < candidates.length; i++) {
		const modelId = candidates[i];
		onProgress?.(`بررسی مدل ${i + 1}/${candidates.length}: ${modelId}...`);

		let result = await pingSingleModel(key, modelId, settings.thinkingLevel);

		// اگر فقط به خاطر پارامتر thinking خطای 400 داد، یک بار بدون thinking تست کن
		if (
			!result.ok &&
			result.thinkingUnsupported &&
			settings.thinkingLevel !== 'default'
		) {
			result = await pingSingleModel(key, modelId, 'default');
		}

		if (result.ok) {
			await saveLastWorkingModel(modelId);
			const skippedNote =
				skippedCount > 0
					? `\n(${skippedCount} مدل بدون سهمیه یا غیرقابل‌دسترس به‌طور خودکار رد شدند)`
					: '';
			return {
				ok: true,
				resolvedModel: modelId,
				models: modelsPool,
				skippedCount,
				message: `بهترین مدل فعال روی کلید شما پیدا و تنظیم شد:\n«${modelId}»${skippedNote}`,
			};
		}

		if (result.invalidKey) {
			return {
				ok: false,
				models: modelsPool,
				skippedCount,
				message: 'کلید API نامعتبر است (کد 401/400). لطفاً کلید را بررسی کن.',
			};
		}

		if (result.status === 0 && i === 0) {
			return {
				ok: false,
				models: modelsPool,
				skippedCount,
				message: `خطای شبکه در اتصال به گوگل (${result.rawError}). VPN گوشی را چک کن.`,
			};
		}

		// اگر Auto-Fallback خاموش است و کاربر مدل مشخصی انتخاب کرده، ادامه نده
		if (settings.model !== 'auto' && !settings.autoFallback) {
			if (result.quotaExceeded) {
				return {
					ok: false,
					models: modelsPool,
					skippedCount,
					message: `سهمیهٔ مدل «${modelId}» پر شده (کد 429). گزینهٔ Auto-Fallback را روشن کن یا مدل را روی Auto بگذار.`,
				};
			}
			return {
				ok: false,
				models: modelsPool,
				skippedCount,
				message: `مدل «${modelId}» در دسترس نیست (کد ${result.status}).`,
			};
		}

		skippedCount++;
	}

	return {
		ok: false,
		models: modelsPool,
		skippedCount,
		message:
			'سهمیهٔ تمام مدل‌های بررسی‌شده روی این کلید API پر شده است (کد 429). کمی بعد یا با یک کلید API دیگر تلاش کن.',
	};
}

export async function testServerConnection(
	serverUrl: string,
): Promise<{ ok: boolean; message: string }> {
	const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
	if (!cleanUrl) {
		return { ok: false, message: 'آدرس سرور خالی است.' };
	}

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 4500);

	try {
		const res = await fetch(`${cleanUrl}/health`, {
			method: 'GET',
			signal: controller.signal,
		});
		if (res.ok) {
			return { ok: true, message: 'سرور Wergêr آنلاین و در دسترس است.' };
		}
		return { ok: false, message: `سرور پاسخ خطا داد (کد ${res.status}).` };
	} catch {
		return {
			ok: false,
			message:
				'سرور در دسترس نیست. در حالت «خودکار»، اپ به‌طور خودکار از موتور محلی گوشی استفاده می‌کند.',
		};
	} finally {
		clearTimeout(timeout);
	}
}
