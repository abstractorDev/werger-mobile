import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
	ActivityIndicator,
	Alert,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	TouchableOpacity,
	View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
	DEFAULT_SETTINGS,
	loadSettings,
	saveSettings,
	testGeminiConnection,
	testServerConnection,
	type AppSettings,
} from '../services/settingsService';
import type { TranslationMode } from '../types/werger';

const MODEL_PRESETS = [
	'gemini-2.5-flash',
	'gemini-3.6-flash',
	'gemini-2.0-flash',
];

const MODE_OPTIONS: { value: TranslationMode; label: string; desc: string }[] =
	[
		{
			value: 'auto',
			label: 'خودکار (هیبریدی)',
			desc: 'اولویت با سرور، در نبود سرور اجرای محلی',
		},
		{
			value: 'local',
			label: 'فقط محلی',
			desc: 'اتصال مستقیم از گوشی به Gemini API',
		},
		{
			value: 'server',
			label: 'فقط سرور',
			desc: 'ارسال درخواست به سرور شخصی Wergêr',
		},
	];

export default function SettingsScreen() {
	const router = useRouter();
	const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
	const [batchInput, setBatchInput] = useState('15');
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [testingApi, setTestingApi] = useState(false);
	const [testingServer, setTestingServer] = useState(false);
	const [showKey, setShowKey] = useState(false);

	useEffect(() => {
		(async () => {
			try {
				const loaded = await loadSettings();
				setSettings(loaded);
				setBatchInput(String(loaded.batchSize));
			} finally {
				setLoading(false);
			}
		})();
	}, []);

	const handleSave = async () => {
		setSaving(true);
		try {
			const parsedBatch = parseInt(batchInput, 10);
			const updated: AppSettings = {
				...settings,
				batchSize: Number.isFinite(parsedBatch) ? parsedBatch : 15,
			};
			await saveSettings(updated);
			setSettings(updated);
			setBatchInput(String(Math.min(50, Math.max(1, updated.batchSize))));
			Alert.alert(
				'ذخیره شد',
				'تنظیمات با موفقیت در حافظهٔ امن و SQLite ذخیره شد.',
			);
		} catch (err: any) {
			Alert.alert('خطا در ذخیره', err?.message || String(err));
		} finally {
			setSaving(false);
		}
	};

	const handleTestApi = async () => {
		setTestingApi(true);
		const result = await testGeminiConnection(settings.apiKey, settings.model);
		setTestingApi(false);
		Alert.alert(result.ok ? 'اتصال موفق' : 'خطای اتصال', result.message);
	};

	const handleTestServer = async () => {
		setTestingServer(true);
		const result = await testServerConnection(settings.serverUrl);
		setTestingServer(false);
		Alert.alert(result.ok ? 'سرور آنلاین' : 'سرور آفلاین', result.message);
	};

	if (loading) {
		return (
			<SafeAreaView style={styles.container}>
				<ActivityIndicator
					size='large'
					color='#2563EB'
					style={{ marginTop: 48 }}
				/>
			</SafeAreaView>
		);
	}

	return (
		<SafeAreaView style={styles.container}>
			<View style={styles.topBar}>
				<TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
					<Text style={styles.backBtnText}>بازگشت →</Text>
				</TouchableOpacity>
				<Text style={styles.screenTitle}>تنظیمات موتور ترجمه</Text>
			</View>

			<ScrollView contentContainerStyle={styles.scrollContent}>
				<View style={styles.section}>
					<Text style={styles.sectionTitle}>حالت اجرا (معماری هیبریدی)</Text>
					{MODE_OPTIONS.map((opt) => {
						const active = settings.mode === opt.value;
						return (
							<TouchableOpacity
								key={opt.value}
								style={[styles.modeCard, active && styles.modeCardActive]}
								onPress={() => setSettings((s) => ({ ...s, mode: opt.value }))}
							>
								<Text
									style={[styles.modeLabel, active && styles.modeLabelActive]}
								>
									{active ? '● ' : '○ '}
									{opt.label}
								</Text>
								<Text style={styles.modeDesc}>{opt.desc}</Text>
							</TouchableOpacity>
						);
					})}
				</View>

				<View style={styles.section}>
					<Text style={styles.sectionTitle}>
						کلید Gemini API (ذخیرهٔ رمزنگاری‌شده)
					</Text>
					<TextInput
						style={styles.ltrInput}
						value={settings.apiKey}
						onChangeText={(text) =>
							setSettings((s) => ({ ...s, apiKey: text }))
						}
						placeholder='AIzaSy...'
						placeholderTextColor='#94A3B8'
						secureTextEntry={!showKey}
						autoCapitalize='none'
						autoCorrect={false}
					/>
					<View style={styles.rowButtons}>
						<TouchableOpacity
							style={styles.secondaryBtn}
							onPress={() => setShowKey((v) => !v)}
						>
							<Text style={styles.secondaryBtnText}>
								{showKey ? 'مخفی کردن کلید' : 'نمایش کلید'}
							</Text>
						</TouchableOpacity>
						<TouchableOpacity
							style={styles.outlinePrimaryBtn}
							onPress={handleTestApi}
							disabled={testingApi}
						>
							<Text style={styles.outlinePrimaryText}>
								{testingApi ? 'در حال تست...' : 'تست اتصال Gemini'}
							</Text>
						</TouchableOpacity>
					</View>
				</View>

				<View style={styles.section}>
					<Text style={styles.sectionTitle}>
						مدل و اندازهٔ دسته (Batch Size)
					</Text>
					<View style={styles.chipRow}>
						{MODEL_PRESETS.map((preset) => {
							const selected = settings.model === preset;
							return (
								<TouchableOpacity
									key={preset}
									style={[styles.chip, selected && styles.chipActive]}
									onPress={() => setSettings((s) => ({ ...s, model: preset }))}
								>
									<Text
										style={[styles.chipText, selected && styles.chipTextActive]}
									>
										{preset}
									</Text>
								</TouchableOpacity>
							);
						})}
					</View>
					<TextInput
						style={styles.ltrInput}
						value={settings.model}
						onChangeText={(text) => setSettings((s) => ({ ...s, model: text }))}
						placeholder='نام مدل دلخواه'
						placeholderTextColor='#94A3B8'
						autoCapitalize='none'
						autoCorrect={false}
					/>

					<Text style={styles.fieldLabel}>
						تعداد چانک در هر درخواست (پیشنهاد: ۱۰ تا ۲۰)
					</Text>
					<TextInput
						style={styles.ltrInput}
						value={batchInput}
						onChangeText={setBatchInput}
						keyboardType='number-pad'
						placeholder='15'
						placeholderTextColor='#94A3B8'
					/>
				</View>

				<View style={styles.section}>
					<Text style={styles.sectionTitle}>
						آدرس سرور اختیاری (برای حالت سرور/هیبریدی)
					</Text>
					<TextInput
						style={styles.ltrInput}
						value={settings.serverUrl}
						onChangeText={(text) =>
							setSettings((s) => ({ ...s, serverUrl: text }))
						}
						placeholder='http://192.168.1.10:3000'
						placeholderTextColor='#94A3B8'
						autoCapitalize='none'
						autoCorrect={false}
					/>
					<TouchableOpacity
						style={styles.secondaryBtn}
						onPress={handleTestServer}
						disabled={testingServer}
					>
						<Text style={styles.secondaryBtnText}>
							{testingServer ? 'در حال بررسی...' : 'تست سلامت سرور (/health)'}
						</Text>
					</TouchableOpacity>
				</View>

				<View style={styles.section}>
					<Text style={styles.sectionTitle}>
						لحن و دستورالعمل مترجم (System Persona)
					</Text>
					<TextInput
						style={[styles.rtlInput, styles.multilineInput]}
						value={settings.systemPersona}
						onChangeText={(text) =>
							setSettings((s) => ({ ...s, systemPersona: text }))
						}
						multiline
						textAlignVertical='top'
					/>
				</View>

				<TouchableOpacity
					style={[styles.saveButton, saving && { opacity: 0.7 }]}
					onPress={handleSave}
					disabled={saving}
				>
					<Text style={styles.saveButtonText}>
						{saving ? 'در حال ذخیره...' : 'ذخیرهٔ تنظیمات'}
					</Text>
				</TouchableOpacity>
			</ScrollView>
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1, backgroundColor: '#F8FAFC' },
	topBar: {
		flexDirection: 'row-reverse',
		justifyContent: 'space-between',
		alignItems: 'center',
		paddingHorizontal: 16,
		paddingVertical: 14,
		borderBottomWidth: 1,
		borderBottomColor: '#E2E8F0',
		backgroundColor: '#FFFFFF',
	},
	screenTitle: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
	backBtn: { paddingVertical: 4, paddingHorizontal: 8 },
	backBtnText: { fontSize: 14, fontWeight: '700', color: '#2563EB' },
	scrollContent: { padding: 16, paddingBottom: 40, gap: 16 },
	section: {
		backgroundColor: '#FFFFFF',
		borderRadius: 14,
		padding: 16,
		borderWidth: 1,
		borderColor: '#E2E8F0',
	},
	sectionTitle: {
		fontSize: 15,
		fontWeight: '700',
		color: '#0F172A',
		textAlign: 'right',
		marginBottom: 12,
	},
	fieldLabel: {
		fontSize: 13,
		color: '#475569',
		textAlign: 'right',
		marginTop: 12,
		marginBottom: 6,
	},
	modeCard: {
		borderWidth: 1,
		borderColor: '#E2E8F0',
		borderRadius: 10,
		padding: 12,
		marginBottom: 8,
	},
	modeCardActive: {
		borderColor: '#2563EB',
		backgroundColor: '#EFF6FF',
	},
	modeLabel: {
		fontSize: 14,
		fontWeight: '700',
		color: '#334155',
		textAlign: 'right',
	},
	modeLabelActive: { color: '#1D4ED8' },
	modeDesc: {
		fontSize: 12,
		color: '#64748B',
		textAlign: 'right',
		marginTop: 4,
	},
	ltrInput: {
		borderWidth: 1,
		borderColor: '#CBD5E1',
		borderRadius: 10,
		paddingHorizontal: 12,
		paddingVertical: 10,
		fontSize: 14,
		color: '#0F172A',
		backgroundColor: '#F8FAFC',
		textAlign: 'left',
	},
	rtlInput: {
		borderWidth: 1,
		borderColor: '#CBD5E1',
		borderRadius: 10,
		paddingHorizontal: 12,
		paddingVertical: 10,
		fontSize: 14,
		color: '#0F172A',
		backgroundColor: '#F8FAFC',
		textAlign: 'right',
	},
	multilineInput: { minHeight: 90 },
	rowButtons: {
		flexDirection: 'row-reverse',
		gap: 8,
		marginTop: 10,
	},
	secondaryBtn: {
		flex: 1,
		backgroundColor: '#F1F5F9',
		paddingVertical: 10,
		borderRadius: 10,
		alignItems: 'center',
		marginTop: 8,
	},
	secondaryBtnText: { fontSize: 13, fontWeight: '600', color: '#334155' },
	outlinePrimaryBtn: {
		flex: 1,
		borderWidth: 1,
		borderColor: '#2563EB',
		paddingVertical: 10,
		borderRadius: 10,
		alignItems: 'center',
		marginTop: 8,
	},
	outlinePrimaryText: { fontSize: 13, fontWeight: '700', color: '#2563EB' },
	chipRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
		marginBottom: 10,
	},
	chip: {
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 999,
		backgroundColor: '#F1F5F9',
		borderWidth: 1,
		borderColor: '#CBD5E1',
	},
	chipActive: {
		backgroundColor: '#2563EB',
		borderColor: '#2563EB',
	},
	chipText: { fontSize: 12, color: '#334155', fontWeight: '600' },
	chipTextActive: { color: '#FFFFFF' },
	saveButton: {
		backgroundColor: '#2563EB',
		paddingVertical: 15,
		borderRadius: 12,
		alignItems: 'center',
	},
	saveButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
