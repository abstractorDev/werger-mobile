import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import {
	getAllSettingsMap,
	initDatabase,
	saveSettingsMap,
} from '../db/database';
import type { TranslationMode } from '../types/werger';

const SECURE_API_KEY_NAME = 'werger_gemini_api_key';

export interface AppSettings {
	apiKey: string;
	mode: TranslationMode;
	serverUrl: string;
	model: string;
	batchSize: number;
	systemPersona: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
	apiKey: '',
	mode: 'auto',
	serverUrl: '',
	model: 'gemini-2.5-flash',
	batchSize: 15,
	systemPersona:
		'تو یک مترجم ارشد و متخصص هستی. لحن ترجمه باید دقیق، آکادمیک، روان و وفادار به متن اصلی باشد.',
};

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
			// نادیده گرفتن در حالت مرورگر محدود
		}
		return;
	}

	if (trimmed) {
		await SecureStore.setItemAsync(key, trimmed);
	} else {
		await SecureStore.deleteItemAsync(key);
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

	const parsedBatch = parseInt(map.batchSize ?? '', 10);
	const batchSize =
		Number.isFinite(parsedBatch) && parsedBatch >= 1 && parsedBatch <= 50
			? parsedBatch
			: DEFAULT_SETTINGS.batchSize;

	return {
		apiKey,
		mode,
		serverUrl: map.serverUrl ?? DEFAULT_SETTINGS.serverUrl,
		model: map.model || DEFAULT_SETTINGS.model,
		batchSize,
		systemPersona: map.systemPersona || DEFAULT_SETTINGS.systemPersona,
	};
}

export async function saveSettings(settings: AppSettings): Promise<void> {
	await initDatabase();
	await writeSecret(SECURE_API_KEY_NAME, settings.apiKey);

	const safeBatch = Math.min(
		50,
		Math.max(1, Math.round(settings.batchSize) || 15),
	);

	await saveSettingsMap({
		mode: settings.mode,
		serverUrl: settings.serverUrl.trim().replace(/\/+$/, ''),
		model: settings.model.trim() || DEFAULT_SETTINGS.model,
		batchSize: String(safeBatch),
		systemPersona:
			settings.systemPersona.trim() || DEFAULT_SETTINGS.systemPersona,
	});
}

export async function testGeminiConnection(
	apiKey: string,
	model: string,
): Promise<{ ok: boolean; message: string }> {
	const key = apiKey.trim();
	const modelName = model.trim() || DEFAULT_SETTINGS.model;

	if (!key) {
		return { ok: false, message: 'ابتدا کلید Gemini API را وارد کن.' };
	}

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 12000);

	try {
		const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
			modelName,
		)}:generateContent?key=${encodeURIComponent(key)}`;

		const res = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			signal: controller.signal,
			body: JSON.stringify({
				contents: [{ role: 'user', parts: [{ text: 'Reply with OK only.' }] }],
			}),
		});

		if (!res.ok) {
			const errText = await res.text();
			if (res.status === 401 || res.status === 403) {
				return {
					ok: false,
					message: `کلید API نامعتبر یا مسدود است (کد ${res.status}).`,
				};
			}
			if (res.status === 404) {
				return {
					ok: false,
					message: `مدل «${modelName}» یافت نشد (کد 404). نام مدل را بررسی کن.`,
				};
			}
			if (res.status === 429) {
				return {
					ok: false,
					message: 'اتصال برقرار است اما سهمیهٔ این مدل پر شده (کد 429).',
				};
			}
			return {
				ok: false,
				message: `خطای سرور (${res.status}): ${errText.slice(0, 140)}`,
			};
		}

		return {
			ok: true,
			message: `اتصال به مدل ${modelName} با موفقیت تایید شد.`,
		};
	} catch (err: any) {
		if (err?.name === 'AbortError') {
			return {
				ok: false,
				message:
					'پاسخ از سرور گوگل بیش از حد طول کشید (Timeout). VPN را چک کن.',
			};
		}
		return { ok: false, message: `خطای شبکه: ${err?.message || String(err)}` };
	} finally {
		clearTimeout(timeout);
	}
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
