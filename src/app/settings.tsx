import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
	ActivityIndicator,
	Alert,
	ScrollView,
	StyleSheet,
	Switch,
	Text,
	TextInput,
	TouchableOpacity,
	View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
	DEFAULT_SETTINGS,
	fetchAvailableModels,
	loadSettings,
	probeBestWorkingModel,
	resolveEffectiveModel,
	saveSettings,
	testServerConnection,
	type AppSettings,
} from '../services/settingsService';
import type { ThinkingLevel, TranslationMode } from '../types/werger';

const MODE_OPTIONS: { value: TranslationMode; label: string; desc: string }[] =
	[
		{
			value: 'auto',
			label: 'خودکار (هیبریدی)',
			desc: 'در صورت آنلاین بودن سرور از سرور، وگرنه مستقیم از گوشی',
		},
		{
			value: 'local',
			label: 'فقط محلی (Local)',
			desc: 'اتصال مستقیم از گوشی به Gemini API بدون نیاز به سرور',
		},
		{
			value: 'server',
			label: 'فقط سرور (Server)',
			desc: 'ارسال کل پردازش به سرور شخصی Wergêr',
		},
	];

const THINKING_OPTIONS: {
	value: ThinkingLevel;
	title: string;
	tag: string;
	desc: string;
}[] = [
	{
		value: 'default',
		title: 'پیش‌فرض مدل',
		tag: 'Auto',
		desc: 'رفتار استاندارد خود مدل؛ سازگار با همهٔ مدل‌ها',
	},
	{
		value: 'low',
		title: 'سطح ۱: سبک',
		tag: 'Low',
		desc: 'سریع و کم‌مصرف؛ مناسب ترجمهٔ روان کتاب‌های عمومی',
	},
	{
		value: 'medium',
		title: 'سطح ۲: متعادل',
		tag: 'Medium',
		desc: 'تعادل سرعت و دقت؛ پیشنهاد اصلی برای متون تخصصی',
	},
	{
		value: 'high',
		title: 'سطح ۳: عمیق',
		tag: 'High',
		desc: 'بیشترین استدلال؛ مناسب متون پیچیده، فلسفی و ادبی',
	},
];

const BATCH_PRESETS = [5, 10, 15, 25];

function formatTokenLimit(tokens: number): string {
	if (!tokens) return '';
	if (tokens >= 1_000_000)
		return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
	if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`;
	return String(tokens);
}

export default function SettingsScreen() {
	const router = useRouter();
	const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
	const [batchInput, setBatchInput] = useState('15');
	const [modelSearch, setModelSearch] = useState('');
	const [showAllModels, setShowAllModels] = useState(false);
	const [showManualModel, setShowManualModel] = useState(false);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [fetchingModels, setFetchingModels] = useState(false);
	const [probingModel, setProbingModel] = useState(false);
	const [probeStatus, setProbeStatus] = useState('');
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

	const effectiveModelId = useMemo(
		() =>
			resolveEffectiveModel(
				settings.model,
				settings.cachedModels,
				settings.lastWorkingModel,
			),
		[settings.model, settings.cachedModels, settings.lastWorkingModel],
	);

	const selectedModelMeta = useMemo(
		() => settings.cachedModels.find((m) => m.id === effectiveModelId),
		[settings.cachedModels, effectiveModelId],
	);

	const filteredModels = useMemo(() => {
		const q = modelSearch.trim().toLowerCase();
		if (!q) return settings.cachedModels;
		return settings.cachedModels.filter(
			(m) =>
				m.id.toLowerCase().includes(q) ||
				m.displayName.toLowerCase().includes(q),
		);
	}, [settings.cachedModels, modelSearch]);

	const visibleModels = showAllModels
		? filteredModels
		: filteredModels.slice(0, 6);

	const handleSave = async () => {
		setSaving(true);
		try {
			const parsedBatch = parseInt(batchInput, 10);
			const safeBatch = Math.min(
				50,
				Math.max(1, Number.isFinite(parsedBatch) ? parsedBatch : 15),
			);
			const updated: AppSettings = {
				...settings,
				batchSize: safeBatch,
			};
			await saveSettings(updated);
			setSettings(updated);
			setBatchInput(String(safeBatch));
			Alert.alert('ذخیره شد', 'تنظیمات جدید با موفقیت ذخیره شد.');
		} catch (err: any) {
			Alert.alert('خطا در ذخیره', err?.message || String(err));
		} finally {
			setSaving(false);
		}
	};

	const handleFetchModels = async () => {
		setFetchingModels(true);
		const result = await fetchAvailableModels(settings.apiKey);
		setFetchingModels(false);

		if (result.ok) {
			setSettings((prev) => ({
				...prev,
				cachedModels: result.models,
			}));
			Alert.alert('لیست مدل‌ها پاک‌سازی و به‌روز شد', result.message);
		} else {
			Alert.alert('خطا در دریافت مدل‌ها', result.message);
		}
	};

	const handleAutoProbe = async () => {
		setProbingModel(true);
		setProbeStatus('شروع بررسی خودکار مدل‌های دارای سهمیه...');

		const result = await probeBestWorkingModel(settings, (statusText) => {
			setProbeStatus(statusText);
		});

		setProbingModel(false);
		setProbeStatus('');

		if (result.ok && result.resolvedModel) {
			const nextSettings: AppSettings = {
				...settings,
				cachedModels: result.models,
				lastWorkingModel: result.resolvedModel,
			};
			setSettings(nextSettings);
			await saveSettings(nextSettings);
			Alert.alert('اتصال موفق', result.message);
		} else {
			setSettings((prev) => ({ ...prev, cachedModels: result.models }));
			Alert.alert('نتیجهٔ بررسی', result.message);
		}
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
				<View style={styles.topBarTitleWrap}>
					<Text style={styles.screenTitle}>تنظیمات موتور ترجمه</Text>
					<Text style={styles.screenSubtitle}>
						مدل فعال: {effectiveModelId}
					</Text>
				</View>
			</View>

			<ScrollView contentContainerStyle={styles.scrollContent}>
				{/* ۱. کلید API */}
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
								{showKey ? 'مخفی کردن' : 'نمایش کلید'}
							</Text>
						</TouchableOpacity>
						<TouchableOpacity
							style={[
								styles.outlinePrimaryBtn,
								probingModel && { opacity: 0.7 },
							]}
							onPress={handleAutoProbe}
							disabled={probingModel}
						>
							<Text style={styles.outlinePrimaryText}>
								{probingModel ? 'در حال یافتن مدل...' : 'تست و یافتن مدل فعال'}
							</Text>
						</TouchableOpacity>
					</View>

					{probeStatus ? (
						<View style={styles.probeBanner}>
							<ActivityIndicator size='small' color='#1D4ED8' />
							<Text style={styles.probeBannerText}>{probeStatus}</Text>
						</View>
					) : null}
				</View>

				{/* ۲. انتخاب زنده و هوشمند مدل + Auto-Fallback */}
				<View style={styles.section}>
					<View style={styles.sectionHeaderRow}>
						<TouchableOpacity
							style={[styles.refreshBtn, fetchingModels && { opacity: 0.6 }]}
							onPress={handleFetchModels}
							disabled={fetchingModels}
						>
							{fetchingModels ? (
								<ActivityIndicator size='small' color='#FFFFFF' />
							) : (
								<Text style={styles.refreshBtnText}>بروزرسانی مدل‌ها ↻</Text>
							)}
						</TouchableOpacity>
						<Text style={styles.sectionTitleInline}>انتخاب مدل متنی</Text>
					</View>

					{/* کارت حالت Auto */}
					<TouchableOpacity
						style={[
							styles.modelCard,
							settings.model === 'auto' && styles.modelCardActive,
						]}
						onPress={() => setSettings((s) => ({ ...s, model: 'auto' }))}
					>
						<View style={styles.modelCardTop}>
							<View style={styles.badgesRow}>
								<View style={styles.badgeAuto}>
									<Text style={styles.badgeAutoText}>AUTO</Text>
								</View>
								{settings.lastWorkingModel ? (
									<View style={styles.badgeVerified}>
										<Text style={styles.badgeVerifiedText}>تاییدشده</Text>
									</View>
								) : null}
							</View>
							<Text
								style={[
									styles.modelName,
									settings.model === 'auto' && styles.modelNameActive,
								]}
							>
								{settings.model === 'auto' ? '● ' : '○ '}انتخاب خودکار بهترین
								مدل
							</Text>
						</View>
						<Text style={styles.modelMetaText}>
							مدل فعال فعلی: {effectiveModelId}
						</Text>
					</TouchableOpacity>

					{/* سوییچ تغییر خودکار مدل در صورت اتمام سهمیه */}
					<View style={styles.switchRow}>
						<Switch
							value={settings.autoFallback}
							onValueChange={(val) =>
								setSettings((s) => ({ ...s, autoFallback: val }))
							}
							trackColor={{ false: '#CBD5E1', true: '#93C5FD' }}
							thumbColor={settings.autoFallback ? '#2563EB' : '#F8FAFC'}
						/>
						<View style={styles.switchTextWrap}>
							<Text style={styles.switchTitle}>
								تغییر خودکار مدل هنگام اتمام سهمیه (Auto-Fallback)
							</Text>
							<Text style={styles.switchDesc}>
								اگر مدلی خطای 429 بدهد، موتور بدون توقف به مدل بعدیِ دارای سهمیه
								سوییچ می‌کند.
							</Text>
						</View>
					</View>

					{/* لیست مدل‌های پاک‌سازی‌شده */}
					{settings.cachedModels.length === 0 ? (
						<View style={styles.hintBox}>
							<Text style={styles.hintText}>
								روی «بروزرسانی مدل‌ها ↻» یا «تست و یافتن مدل فعال» بزن تا فقط
								مدل‌های متنی مناسب ترجمه لود و بررسی شوند.
							</Text>
						</View>
					) : (
						<>
							{settings.cachedModels.length > 6 && (
								<TextInput
									style={[styles.ltrInput, { marginBottom: 10 }]}
									value={modelSearch}
									onChangeText={setModelSearch}
									placeholder='جستجو در مدل‌های متنی (مثلاً 3.8, 3.6, flash, gemma)...'
									placeholderTextColor='#94A3B8'
									autoCapitalize='none'
									autoCorrect={false}
								/>
							)}

							{visibleModels.map((item) => {
								const selected = settings.model === item.id;
								const isVerified = settings.lastWorkingModel === item.id;
								const inLimit = formatTokenLimit(item.inputTokenLimit);
								const outLimit = formatTokenLimit(item.outputTokenLimit);

								return (
									<TouchableOpacity
										key={item.id}
										style={[
											styles.modelCard,
											selected && styles.modelCardActive,
										]}
										onPress={() =>
											setSettings((s) => ({ ...s, model: item.id }))
										}
									>
										<View style={styles.modelCardTop}>
											<View style={styles.badgesRow}>
												{isVerified && (
													<View style={styles.badgeVerified}>
														<Text style={styles.badgeVerifiedText}>فعال</Text>
													</View>
												)}
												{item.supportsThinking && (
													<View style={styles.badgeThinking}>
														<Text style={styles.badgeThinkingText}>
															Thinking
														</Text>
													</View>
												)}
												{inLimit ? (
													<View style={styles.badgeNeutral}>
														<Text style={styles.badgeNeutralText}>
															{inLimit} / {outLimit}
														</Text>
													</View>
												) : null}
											</View>
											<Text
												style={[
													styles.modelName,
													selected && styles.modelNameActive,
												]}
												numberOfLines={1}
											>
												{selected ? '● ' : '○ '}
												{item.displayName}
											</Text>
										</View>
										<Text style={styles.modelIdText}>{item.id}</Text>
									</TouchableOpacity>
								);
							})}

							{filteredModels.length > 6 && (
								<TouchableOpacity
									style={styles.toggleMoreBtn}
									onPress={() => setShowAllModels((v) => !v)}
								>
									<Text style={styles.toggleMoreText}>
										{showAllModels
											? 'نمایش کمتر ▲'
											: `نمایش همهٔ مدل‌های متنی (${filteredModels.length}) ▼`}
									</Text>
								</TouchableOpacity>
							)}
						</>
					)}

					<TouchableOpacity
						style={styles.manualToggle}
						onPress={() => setShowManualModel((v) => !v)}
					>
						<Text style={styles.manualToggleText}>
							{showManualModel
								? 'بستن ورود دستی شناسه مدل'
								: 'ورود دستی شناسهٔ مدل دلخواه ✎'}
						</Text>
					</TouchableOpacity>

					{showManualModel && (
						<TextInput
							style={[styles.ltrInput, { marginTop: 8 }]}
							value={settings.model}
							onChangeText={(text) =>
								setSettings((s) => ({ ...s, model: text }))
							}
							placeholder='مثلاً gemini-3.6-flash'
							placeholderTextColor='#94A3B8'
							autoCapitalize='none'
							autoCorrect={false}
						/>
					)}
				</View>

				{/* ۳. سطوح ۳گانه تفکر */}
				<View style={styles.section}>
					<Text style={styles.sectionTitle}>
						سطح تفکر و استدلال (Thinking Level)
					</Text>
					<View style={styles.thinkingGrid}>
						{THINKING_OPTIONS.map((opt) => {
							const active = settings.thinkingLevel === opt.value;
							return (
								<TouchableOpacity
									key={opt.value}
									style={[
										styles.thinkingCard,
										active && styles.thinkingCardActive,
									]}
									onPress={() =>
										setSettings((s) => ({ ...s, thinkingLevel: opt.value }))
									}
								>
									<View style={styles.thinkingTopRow}>
										<Text
											style={[
												styles.thinkingTag,
												active && styles.thinkingTagActive,
											]}
										>
											{opt.tag}
										</Text>
										<Text
											style={[
												styles.thinkingTitle,
												active && styles.thinkingTitleActive,
											]}
										>
											{opt.title}
										</Text>
									</View>
									<Text style={styles.thinkingDesc}>{opt.desc}</Text>
								</TouchableOpacity>
							);
						})}
					</View>

					{selectedModelMeta &&
						!selectedModelMeta.supportsThinking &&
						settings.thinkingLevel !== 'default' && (
							<View style={styles.warningBox}>
								<Text style={styles.warningText}>
									توجه: مدل «{selectedModelMeta.id}» از Thinking پشتیبانی
									نمی‌کند؛ موتور در این حالت به‌صورت خودکار بدون Thinking
									درخواست می‌زند.
								</Text>
							</View>
						)}
				</View>

				{/* ۴. اندازه دسته */}
				<View style={styles.section}>
					<Text style={styles.sectionTitle}>
						اندازهٔ دسته در هر درخواست (Batch Size)
					</Text>
					<View style={styles.chipRow}>
						{BATCH_PRESETS.map((num) => {
							const active = parseInt(batchInput, 10) === num;
							return (
								<TouchableOpacity
									key={num}
									style={[styles.chip, active && styles.chipActive]}
									onPress={() => {
										setBatchInput(String(num));
										setSettings((s) => ({ ...s, batchSize: num }));
									}}
								>
									<Text
										style={[styles.chipText, active && styles.chipTextActive]}
									>
										{num} چانک
									</Text>
								</TouchableOpacity>
							);
						})}
					</View>
					<TextInput
						style={styles.ltrInput}
						value={batchInput}
						onChangeText={setBatchInput}
						keyboardType='number-pad'
						placeholder='15'
						placeholderTextColor='#94A3B8'
					/>
				</View>

				{/* ۵. معماری هیبریدی */}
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

					{settings.mode !== 'local' && (
						<View style={{ marginTop: 10 }}>
							<Text style={styles.fieldLabel}>آدرس سرور اختیاری Wergêr</Text>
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
									{testingServer
										? 'در حال بررسی...'
										: 'تست سلامت سرور (/health)'}
								</Text>
							</TouchableOpacity>
						</View>
					)}
				</View>

				{/* ۶. لحن مترجم */}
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
		paddingVertical: 12,
		borderBottomWidth: 1,
		borderBottomColor: '#E2E8F0',
		backgroundColor: '#FFFFFF',
	},
	topBarTitleWrap: { alignItems: 'flex-end' },
	screenTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
	screenSubtitle: {
		fontSize: 12,
		color: '#2563EB',
		marginTop: 2,
		fontWeight: '600',
	},
	backBtn: { paddingVertical: 6, paddingHorizontal: 8 },
	backBtnText: { fontSize: 14, fontWeight: '700', color: '#2563EB' },
	scrollContent: { padding: 16, paddingBottom: 42, gap: 14 },
	section: {
		backgroundColor: '#FFFFFF',
		borderRadius: 16,
		padding: 16,
		borderWidth: 1,
		borderColor: '#E2E8F0',
	},
	sectionHeaderRow: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		marginBottom: 12,
	},
	sectionTitle: {
		fontSize: 15,
		fontWeight: '800',
		color: '#0F172A',
		textAlign: 'right',
		marginBottom: 12,
	},
	sectionTitleInline: {
		fontSize: 15,
		fontWeight: '800',
		color: '#0F172A',
		textAlign: 'right',
	},
	refreshBtn: {
		backgroundColor: '#0F172A',
		paddingHorizontal: 12,
		paddingVertical: 7,
		borderRadius: 9,
		minWidth: 112,
		alignItems: 'center',
	},
	refreshBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
	probeBanner: {
		flexDirection: 'row-reverse',
		alignItems: 'center',
		gap: 8,
		marginTop: 10,
		backgroundColor: '#EFF6FF',
		borderRadius: 10,
		paddingHorizontal: 12,
		paddingVertical: 9,
	},
	probeBannerText: {
		flex: 1,
		fontSize: 12,
		color: '#1D4ED8',
		fontWeight: '600',
		textAlign: 'right',
	},
	switchRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
		backgroundColor: '#F8FAFC',
		borderRadius: 12,
		padding: 12,
		marginBottom: 12,
		borderWidth: 1,
		borderColor: '#E2E8F0',
	},
	switchTextWrap: { flex: 1, alignItems: 'flex-end' },
	switchTitle: {
		fontSize: 13,
		fontWeight: '700',
		color: '#0F172A',
		textAlign: 'right',
	},
	switchDesc: {
		fontSize: 11,
		color: '#64748B',
		textAlign: 'right',
		marginTop: 3,
		lineHeight: 17,
	},
	fieldLabel: {
		fontSize: 13,
		color: '#475569',
		textAlign: 'right',
		marginBottom: 6,
	},
	modelCard: {
		borderWidth: 1,
		borderColor: '#E2E8F0',
		borderRadius: 12,
		padding: 12,
		marginBottom: 8,
		backgroundColor: '#F8FAFC',
	},
	modelCardActive: {
		borderColor: '#2563EB',
		backgroundColor: '#EFF6FF',
	},
	modelCardTop: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		gap: 8,
	},
	badgesRow: { flexDirection: 'row', gap: 5, alignItems: 'center' },
	badgeAuto: {
		backgroundColor: '#1D4ED8',
		paddingHorizontal: 8,
		paddingVertical: 3,
		borderRadius: 6,
	},
	badgeAutoText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
	badgeVerified: {
		backgroundColor: '#DCFCE7',
		paddingHorizontal: 7,
		paddingVertical: 3,
		borderRadius: 6,
	},
	badgeVerifiedText: { color: '#15803D', fontSize: 10, fontWeight: '800' },
	badgeThinking: {
		backgroundColor: '#EDE9FE',
		paddingHorizontal: 7,
		paddingVertical: 3,
		borderRadius: 6,
	},
	badgeThinkingText: { color: '#6D28D9', fontSize: 10, fontWeight: '800' },
	badgeNeutral: {
		backgroundColor: '#E2E8F0',
		paddingHorizontal: 7,
		paddingVertical: 3,
		borderRadius: 6,
	},
	badgeNeutralText: { color: '#334155', fontSize: 10, fontWeight: '700' },
	modelName: {
		flex: 1,
		fontSize: 13,
		fontWeight: '700',
		color: '#1E293B',
		textAlign: 'right',
	},
	modelNameActive: { color: '#1D4ED8' },
	modelIdText: {
		fontSize: 11,
		color: '#64748B',
		marginTop: 4,
		textAlign: 'left',
	},
	modelMetaText: {
		fontSize: 12,
		color: '#475569',
		marginTop: 4,
		textAlign: 'right',
	},
	hintBox: {
		backgroundColor: '#F1F5F9',
		borderRadius: 10,
		padding: 12,
		marginBottom: 8,
	},
	hintText: {
		fontSize: 12,
		color: '#475569',
		textAlign: 'right',
		lineHeight: 20,
	},
	warningBox: {
		backgroundColor: '#FEF3C7',
		borderRadius: 10,
		padding: 10,
		marginTop: 10,
		borderWidth: 1,
		borderColor: '#FDE68A',
	},
	warningText: {
		fontSize: 12,
		color: '#92400E',
		textAlign: 'right',
		lineHeight: 19,
	},
	toggleMoreBtn: {
		paddingVertical: 8,
		alignItems: 'center',
	},
	toggleMoreText: { fontSize: 13, fontWeight: '700', color: '#2563EB' },
	manualToggle: {
		marginTop: 6,
		alignSelf: 'flex-end',
	},
	manualToggleText: { fontSize: 12, fontWeight: '600', color: '#64748B' },
	thinkingGrid: { gap: 8 },
	thinkingCard: {
		borderWidth: 1,
		borderColor: '#E2E8F0',
		borderRadius: 12,
		padding: 12,
		backgroundColor: '#F8FAFC',
	},
	thinkingCardActive: {
		borderColor: '#6D28D9',
		backgroundColor: '#F5F3FF',
	},
	thinkingTopRow: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	thinkingTag: {
		fontSize: 11,
		fontWeight: '800',
		color: '#475569',
		backgroundColor: '#E2E8F0',
		paddingHorizontal: 8,
		paddingVertical: 2,
		borderRadius: 999,
	},
	thinkingTagActive: {
		color: '#FFFFFF',
		backgroundColor: '#6D28D9',
	},
	thinkingTitle: {
		fontSize: 14,
		fontWeight: '700',
		color: '#1E293B',
		textAlign: 'right',
	},
	thinkingTitleActive: { color: '#5B21B6' },
	thinkingDesc: {
		fontSize: 12,
		color: '#64748B',
		textAlign: 'right',
		marginTop: 4,
	},
	modeCard: {
		borderWidth: 1,
		borderColor: '#E2E8F0',
		borderRadius: 12,
		padding: 12,
		marginBottom: 8,
		backgroundColor: '#F8FAFC',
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
	secondaryBtnText: { fontSize: 13, fontWeight: '700', color: '#334155' },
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
		flexDirection: 'row-reverse',
		flexWrap: 'wrap',
		gap: 8,
		marginBottom: 10,
	},
	chip: {
		paddingHorizontal: 12,
		paddingVertical: 7,
		borderRadius: 999,
		backgroundColor: '#F1F5F9',
		borderWidth: 1,
		borderColor: '#CBD5E1',
	},
	chipActive: {
		backgroundColor: '#2563EB',
		borderColor: '#2563EB',
	},
	chipText: { fontSize: 12, color: '#334155', fontWeight: '700' },
	chipTextActive: { color: '#FFFFFF' },
	saveButton: {
		backgroundColor: '#2563EB',
		paddingVertical: 15,
		borderRadius: 14,
		alignItems: 'center',
	},
	saveButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
