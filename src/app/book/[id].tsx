import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	ActivityIndicator,
	Alert,
	FlatList,
	StyleSheet,
	Text,
	TouchableOpacity,
	View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
	getBookById,
	getBookChunks,
	initDatabase,
	resetErrorChunks,
} from '../../db/database';
import { exportTranslatedBook } from '../../services/exportService';
import { runBookTranslation } from '../../services/translationEngine';
import type { Book, Chunk } from '../../types/werger';

type ActiveTab = 'console' | 'reader';
type ReaderTheme = 'light' | 'sepia' | 'dark';

const READER_THEMES: Record<
	ReaderTheme,
	{ bg: string; card: string; text: string; sub: string; border: string }
> = {
	light: {
		bg: '#F8FAFC',
		card: '#FFFFFF',
		text: '#0F172A',
		sub: '#475569',
		border: '#E2E8F0',
	},
	sepia: {
		bg: '#F6F0E2',
		card: '#FBF7EE',
		text: '#3D2E1E',
		sub: '#735C44',
		border: '#E6DAC3',
	},
	dark: {
		bg: '#0F172A',
		card: '#1E293B',
		text: '#F1F5F9',
		sub: '#94A3B8',
		border: '#334155',
	},
};

export default function BookDetailScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const bookId = Number(id);

	const [book, setBook] = useState<Book | null>(null);
	const [chunks, setChunks] = useState<Chunk[]>([]);
	const [loading, setLoading] = useState(true);
	const [activeTab, setActiveTab] = useState<ActiveTab>('console');

	// وضعیت موتور ترجمه
	const [isTranslating, setIsTranslating] = useState(false);
	const [activeModel, setActiveModel] = useState<string>('');
	const [activeEngine, setActiveEngine] = useState<'local' | 'server'>('local');
	const [logs, setLogs] = useState<string[]>([]);
	const abortControllerRef = useRef<AbortController | null>(null);

	// تنظیمات کتاب‌خوان
	const [readerTheme, setReaderTheme] = useState<ReaderTheme>('light');
	const [fontSize, setFontSize] = useState(16);
	const [bilingual, setBilingual] = useState(false);
	const [exporting, setExporting] = useState(false);

	const appendLog = useCallback((msg: string) => {
		const time = new Date().toLocaleTimeString('en-GB', {
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
		});
		setLogs((prev) => [`[${time}] ${msg}`, ...prev].slice(0, 40));
	}, []);

	const refreshData = useCallback(async () => {
		if (!Number.isFinite(bookId)) return;
		await initDatabase();
		const [b, c] = await Promise.all([
			getBookById(bookId),
			getBookChunks(bookId),
		]);
		setBook(b);
		setChunks(c);
	}, [bookId]);

	useEffect(() => {
		(async () => {
			try {
				await refreshData();
			} finally {
				setLoading(false);
			}
		})();

		return () => {
			abortControllerRef.current?.abort();
			try {
				deactivateKeepAwake('werger-translation');
			} catch {
				// نادیده گرفتن
			}
		};
	}, [refreshData]);

	const completedChunks = useMemo(
		() => chunks.filter((c) => c.status === 'completed' && c.translated_text),
		[chunks],
	);

	const progress =
		book && book.total_chunks > 0
			? Math.round((book.completed_chunks / book.total_chunks) * 100)
			: 0;

	const startTranslation = async (maxBatches?: number) => {
		if (isTranslating || !book) return;

		const controller = new AbortController();
		abortControllerRef.current = controller;
		setIsTranslating(true);
		appendLog(
			maxBatches === 1
				? 'شروع ترجمهٔ آزمایشی ۱ دسته...'
				: 'شروع ترجمهٔ خودکار کتاب...',
		);

		try {
			await activateKeepAwakeAsync('werger-translation');
		} catch {
			// روی وب یا دستگاه‌های بدون پشتیبانی نادیده گرفته می‌شود
		}

		try {
			const result = await runBookTranslation({
				bookId: book.id,
				maxBatches,
				signal: controller.signal,
				callbacks: {
					onLog: appendLog,
					onModelChange: (modelId, engine) => {
						setActiveModel(modelId);
						setActiveEngine(engine);
					},
					onBatchSaved: async () => {
						await refreshData();
					},
				},
			});

			await refreshData();
			if (!result.stoppedByUser && result.totalTranslated > 0) {
				appendLog(
					`پایان این اجرا: ${result.totalTranslated} چانک جدید ترجمه شد.`,
				);
			}
		} catch (err: any) {
			const errMsg = err?.message || String(err);
			appendLog(`خطا: ${errMsg}`);
			Alert.alert('توقف ترجمه', errMsg);
			await refreshData();
		} finally {
			abortControllerRef.current = null;
			setIsTranslating(false);
			try {
				deactivateKeepAwake('werger-translation');
			} catch {
				// نادیده گرفتن
			}
		}
	};

	const handleStop = () => {
		appendLog('در حال توقف ایمن فرآیند...');
		abortControllerRef.current?.abort();
	};

	const handleResetErrors = async () => {
		if (!book) return;
		await resetErrorChunks(book.id);
		await refreshData();
		appendLog('چانک‌های خطادار دوباره به صف pending برگشتند.');
	};

	const handleExport = async (format: 'md' | 'html') => {
		if (!book) return;
		setExporting(true);
		try {
			await exportTranslatedBook(book, chunks, format);
		} catch (err: any) {
			Alert.alert('خطای خروجی', err?.message || String(err));
		} finally {
			setExporting(false);
		}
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

	if (!book) {
		return (
			<SafeAreaView style={styles.container}>
				<View style={styles.topBar}>
					<TouchableOpacity onPress={() => router.back()}>
						<Text style={styles.backBtnText}>بازگشت →</Text>
					</TouchableOpacity>
					<Text style={styles.topTitle}>کتاب یافت نشد</Text>
				</View>
			</SafeAreaView>
		);
	}

	const theme = READER_THEMES[readerTheme];

	return (
		<SafeAreaView
			style={[
				styles.container,
				activeTab === 'reader' && { backgroundColor: theme.bg },
			]}
		>
			{/* نوار بالا */}
			<View
				style={[
					styles.topBar,
					activeTab === 'reader' && {
						backgroundColor: theme.card,
						borderBottomColor: theme.border,
					},
				]}
			>
				<TouchableOpacity
					onPress={() => {
						if (isTranslating) {
							Alert.alert(
								'ترجمه در حال اجراست',
								'ابتدا دکمهٔ توقف را بزن تا چانک‌ها ایمن ذخیره شوند.',
							);
							return;
						}
						router.back();
					}}
					style={styles.backBtn}
				>
					<Text style={styles.backBtnText}>بازگشت →</Text>
				</TouchableOpacity>

				<View style={styles.topTitleWrap}>
					<Text
						style={[
							styles.topTitle,
							activeTab === 'reader' && { color: theme.text },
						]}
						numberOfLines={1}
					>
						{book.title}
					</Text>
					<Text
						style={[
							styles.topSubtitle,
							activeTab === 'reader' && { color: theme.sub },
						]}
					>
						{book.completed_chunks} از {book.total_chunks} قطعه ({progress}%)
					</Text>
				</View>
			</View>

			{/* سوییچ بین کنسول ترجمه و کتاب‌خوان */}
			<View
				style={[
					styles.tabBar,
					activeTab === 'reader' && {
						backgroundColor: theme.card,
						borderBottomColor: theme.border,
					},
				]}
			>
				<TouchableOpacity
					style={[styles.tabBtn, activeTab === 'reader' && styles.tabBtnActive]}
					onPress={() => setActiveTab('reader')}
				>
					<Text
						style={[
							styles.tabBtnText,
							activeTab === 'reader' && styles.tabBtnTextActive,
						]}
					>
						کتاب‌خوان فارسی ({completedChunks.length})
					</Text>
				</TouchableOpacity>
				<TouchableOpacity
					style={[
						styles.tabBtn,
						activeTab === 'console' && styles.tabBtnActive,
					]}
					onPress={() => setActiveTab('console')}
				>
					<Text
						style={[
							styles.tabBtnText,
							activeTab === 'console' && styles.tabBtnTextActive,
						]}
					>
						کنسول ترجمه
					</Text>
				</TouchableOpacity>
			</View>

			{activeTab === 'console' ? (
				<FlatList
					data={chunks}
					keyExtractor={(item) => String(item.id)}
					initialNumToRender={12}
					windowSize={7}
					contentContainerStyle={styles.consoleList}
					ListHeaderComponent={
						<View style={{ gap: 12, marginBottom: 14 }}>
							{/* کارت وضعیت و پیشرفت */}
							<View style={styles.card}>
								<View style={styles.statsRow}>
									<View style={styles.statBox}>
										<Text style={styles.statNumber}>{book.total_chunks}</Text>
										<Text style={styles.statLabel}>کل قطعات</Text>
									</View>
									<View style={styles.statBox}>
										<Text style={[styles.statNumber, { color: '#16A34A' }]}>
											{book.completed_chunks}
										</Text>
										<Text style={styles.statLabel}>ترجمه‌شده</Text>
									</View>
									<View style={styles.statBox}>
										<Text style={[styles.statNumber, { color: '#D97706' }]}>
											{Math.max(0, book.total_chunks - book.completed_chunks)}
										</Text>
										<Text style={styles.statLabel}>باقیمانده</Text>
									</View>
								</View>

								<View style={styles.progressTrack}>
									<View
										style={[styles.progressFill, { width: `${progress}%` }]}
									/>
								</View>

								{activeModel ? (
									<Text style={styles.activeModelBadge}>
										موتور فعال: {activeEngine === 'server' ? 'سرور' : 'محلی'} •{' '}
										{activeModel}
									</Text>
								) : null}

								{/* دکمه‌های کنترل ترجمه */}
								{isTranslating ? (
									<TouchableOpacity style={styles.stopBtn} onPress={handleStop}>
										<ActivityIndicator color='#FFFFFF' size='small' />
										<Text style={styles.actionBtnText}>توقف ایمن ترجمه</Text>
									</TouchableOpacity>
								) : (
									<View style={styles.actionRow}>
										<TouchableOpacity
											style={[
												styles.secondaryActionBtn,
												progress === 100 && { opacity: 0.5 },
											]}
											onPress={() => startTranslation(1)}
											disabled={progress === 100}
										>
											<Text style={styles.secondaryActionText}>
												ترجمهٔ ۱ دسته
											</Text>
										</TouchableOpacity>

										<TouchableOpacity
											style={[
												styles.primaryActionBtn,
												progress === 100 && { opacity: 0.5 },
											]}
											onPress={() => startTranslation(undefined)}
											disabled={progress === 100}
										>
											<Text style={styles.actionBtnText}>
												{book.completed_chunks > 0
													? 'ادامهٔ ترجمهٔ خودکار'
													: 'شروع ترجمهٔ خودکار'}
											</Text>
										</TouchableOpacity>
									</View>
								)}

								{book.error_chunks > 0 && !isTranslating && (
									<TouchableOpacity
										style={styles.resetBtn}
										onPress={handleResetErrors}
									>
										<Text style={styles.resetBtnText}>
											بازنشانی {book.error_chunks} قطعهٔ خطادار به صف انتظار
										</Text>
									</TouchableOpacity>
								)}
							</View>

							{/* پنجره لاگ زنده */}
							{logs.length > 0 && (
								<View style={styles.logBox}>
									<Text style={styles.logTitle}>
										گزارش زندهٔ موتور (Live Log)
									</Text>
									{logs.slice(0, 6).map((line, idx) => (
										<Text key={idx} style={styles.logLine}>
											{line}
										</Text>
									))}
								</View>
							)}

							<Text style={styles.sectionHeader}>
								فهرست قطعات کتاب در SQLite ({chunks.length})
							</Text>
						</View>
					}
					renderItem={({ item }) => {
						const statusMeta =
							item.status === 'completed'
								? { label: 'تکمیل', bg: '#DCFCE7', color: '#15803D' }
								: item.status === 'processing'
									? { label: 'در حال پردازش', bg: '#DBEAFE', color: '#1D4ED8' }
									: item.status === 'error'
										? { label: 'خطا', bg: '#FEE2E2', color: '#DC2626' }
										: { label: 'در انتظار', bg: '#F1F5F9', color: '#475569' };

						return (
							<View style={styles.chunkCard}>
								<View style={styles.chunkHeader}>
									<View
										style={[
											styles.statusPill,
											{ backgroundColor: statusMeta.bg },
										]}
									>
										<Text
											style={[
												styles.statusPillText,
												{ color: statusMeta.color },
											]}
										>
											{statusMeta.label}
										</Text>
									</View>
									<Text style={styles.chunkNumber}>
										قطعه #{item.chunk_index + 1}
									</Text>
								</View>

								<Text style={styles.chunkSource} numberOfLines={2}>
									{item.source_text}
								</Text>

								{item.translated_text ? (
									<Text style={styles.chunkTranslated} numberOfLines={3}>
										{item.translated_text}
									</Text>
								) : null}
							</View>
						);
					}}
				/>
			) : (
				/* تب کتاب‌خوان فارسی RTL */
				<View style={{ flex: 1 }}>
					{/* نوار ابزار کتاب‌خوان */}
					<View
						style={[
							styles.readerToolbar,
							{ backgroundColor: theme.card, borderBottomColor: theme.border },
						]}
					>
						<View style={styles.toolbarGroup}>
							<TouchableOpacity
								style={[styles.toolChip, { borderColor: theme.border }]}
								onPress={() => setFontSize((f) => Math.max(13, f - 1))}
							>
								<Text style={[styles.toolChipText, { color: theme.text }]}>
									A-
								</Text>
							</TouchableOpacity>
							<TouchableOpacity
								style={[styles.toolChip, { borderColor: theme.border }]}
								onPress={() => setFontSize((f) => Math.min(24, f + 1))}
							>
								<Text style={[styles.toolChipText, { color: theme.text }]}>
									A+
								</Text>
							</TouchableOpacity>
							<TouchableOpacity
								style={[
									styles.toolChip,
									{ borderColor: theme.border },
									bilingual && styles.toolChipActive,
								]}
								onPress={() => setBilingual((b) => !b)}
							>
								<Text
									style={[
										styles.toolChipText,
										{ color: bilingual ? '#FFFFFF' : theme.text },
									]}
								>
									دوزبانه
								</Text>
							</TouchableOpacity>
						</View>

						<View style={styles.toolbarGroup}>
							{(['light', 'sepia', 'dark'] as ReaderTheme[]).map((t) => (
								<TouchableOpacity
									key={t}
									style={[
										styles.themeDot,
										{ backgroundColor: READER_THEMES[t].bg },
										readerTheme === t && styles.themeDotActive,
									]}
									onPress={() => setReaderTheme(t)}
								/>
							))}
						</View>
					</View>

					{/* نوار خروجی گرفتن */}
					<View
						style={[
							styles.exportBar,
							{ backgroundColor: theme.bg, borderBottomColor: theme.border },
						]}
					>
						<TouchableOpacity
							style={[styles.exportBtn, exporting && { opacity: 0.6 }]}
							onPress={() => handleExport('html')}
							disabled={exporting || completedChunks.length === 0}
						>
							<Text style={styles.exportBtnText}>
								خروجی کتاب HTML (راست‌چین)
							</Text>
						</TouchableOpacity>
						<TouchableOpacity
							style={[styles.exportBtnSecondary, exporting && { opacity: 0.6 }]}
							onPress={() => handleExport('md')}
							disabled={exporting || completedChunks.length === 0}
						>
							<Text style={styles.exportBtnSecondaryText}>خروجی Markdown</Text>
						</TouchableOpacity>
					</View>

					<FlatList
						data={completedChunks}
						keyExtractor={(item) => String(item.id)}
						initialNumToRender={12}
						windowSize={7}
						contentContainerStyle={styles.readerContent}
						ListEmptyComponent={
							<View
								style={[
									styles.emptyReader,
									{ backgroundColor: theme.card, borderColor: theme.border },
								]}
							>
								<Text style={[styles.emptyReaderText, { color: theme.sub }]}>
									هنوز قطعه‌ای ترجمه نشده است. به تب «کنسول ترجمه» برگرد و دکمهٔ
									«ترجمهٔ ۱ دسته» یا «شروع ترجمهٔ خودکار» را بزن تا متن فارسی
									اینجا ظاهر شود.
								</Text>
							</View>
						}
						renderItem={({ item }) => {
							const txt = (item.translated_text ?? '').trim();
							const isHeading = txt.startsWith('#');
							const cleanDisplay = txt.replace(/^#{1,6}\s+/, '');

							return (
								<View style={styles.readerBlock}>
									{bilingual && (
										<Text
											style={[
												styles.bilingualSource,
												{ color: theme.sub, borderColor: theme.border },
											]}
										>
											{item.source_text}
										</Text>
									)}
									<Text
										style={[
											styles.readerParagraph,
											{
												color: theme.text,
												fontSize: isHeading ? fontSize + 4 : fontSize,
												lineHeight: Math.round(
													(isHeading ? fontSize + 4 : fontSize) * 1.85,
												),
												fontWeight: isHeading ? '800' : '400',
											},
										]}
									>
										{cleanDisplay}
									</Text>
								</View>
							);
						}}
					/>
				</View>
			)}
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
	backBtn: { paddingVertical: 6, paddingLeft: 8 },
	backBtnText: { fontSize: 14, fontWeight: '700', color: '#2563EB' },
	topTitleWrap: { flex: 1, alignItems: 'flex-end', marginLeft: 12 },
	topTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
	topSubtitle: { fontSize: 12, color: '#64748B', marginTop: 2 },
	tabBar: {
		flexDirection: 'row',
		backgroundColor: '#FFFFFF',
		padding: 8,
		gap: 8,
		borderBottomWidth: 1,
		borderBottomColor: '#E2E8F0',
	},
	tabBtn: {
		flex: 1,
		paddingVertical: 10,
		borderRadius: 10,
		alignItems: 'center',
		backgroundColor: '#F1F5F9',
	},
	tabBtnActive: { backgroundColor: '#2563EB' },
	tabBtnText: { fontSize: 13, fontWeight: '700', color: '#334155' },
	tabBtnTextActive: { color: '#FFFFFF' },
	consoleList: { padding: 16, paddingBottom: 40 },
	card: {
		backgroundColor: '#FFFFFF',
		borderRadius: 16,
		padding: 16,
		borderWidth: 1,
		borderColor: '#E2E8F0',
	},
	statsRow: {
		flexDirection: 'row-reverse',
		justifyContent: 'space-around',
		marginBottom: 14,
	},
	statBox: { alignItems: 'center' },
	statNumber: { fontSize: 20, fontWeight: '800', color: '#0F172A' },
	statLabel: { fontSize: 12, color: '#64748B', marginTop: 2 },
	progressTrack: {
		height: 8,
		backgroundColor: '#E2E8F0',
		borderRadius: 999,
		overflow: 'hidden',
	},
	progressFill: { height: '100%', backgroundColor: '#2563EB' },
	activeModelBadge: {
		marginTop: 10,
		fontSize: 12,
		fontWeight: '700',
		color: '#1D4ED8',
		textAlign: 'center',
		backgroundColor: '#EFF6FF',
		paddingVertical: 6,
		borderRadius: 8,
	},
	actionRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
	primaryActionBtn: {
		flex: 1.4,
		backgroundColor: '#2563EB',
		paddingVertical: 13,
		borderRadius: 12,
		alignItems: 'center',
	},
	secondaryActionBtn: {
		flex: 1,
		backgroundColor: '#EFF6FF',
		borderWidth: 1,
		borderColor: '#BFDBFE',
		paddingVertical: 13,
		borderRadius: 12,
		alignItems: 'center',
	},
	secondaryActionText: { color: '#1D4ED8', fontSize: 13, fontWeight: '800' },
	stopBtn: {
		marginTop: 14,
		backgroundColor: '#DC2626',
		paddingVertical: 13,
		borderRadius: 12,
		flexDirection: 'row-reverse',
		justifyContent: 'center',
		alignItems: 'center',
		gap: 8,
	},
	actionBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
	resetBtn: {
		marginTop: 10,
		paddingVertical: 9,
		borderRadius: 10,
		backgroundColor: '#FEF2F2',
		alignItems: 'center',
	},
	resetBtnText: { color: '#DC2626', fontSize: 12, fontWeight: '700' },
	logBox: {
		backgroundColor: '#0F172A',
		borderRadius: 14,
		padding: 14,
		gap: 5,
	},
	logTitle: {
		color: '#93C5FD',
		fontSize: 12,
		fontWeight: '800',
		textAlign: 'right',
		marginBottom: 4,
	},
	logLine: {
		color: '#E2E8F0',
		fontSize: 11,
		lineHeight: 18,
		textAlign: 'right',
	},
	sectionHeader: {
		fontSize: 14,
		fontWeight: '800',
		color: '#334155',
		textAlign: 'right',
		marginTop: 4,
	},
	chunkCard: {
		backgroundColor: '#FFFFFF',
		borderRadius: 12,
		padding: 13,
		marginBottom: 10,
		borderWidth: 1,
		borderColor: '#E2E8F0',
		gap: 6,
	},
	chunkHeader: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	chunkNumber: { fontSize: 12, fontWeight: '800', color: '#334155' },
	statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
	statusPillText: { fontSize: 11, fontWeight: '700' },
	chunkSource: {
		fontSize: 12,
		color: '#64748B',
		textAlign: 'left',
		lineHeight: 18,
	},
	chunkTranslated: {
		fontSize: 13,
		color: '#0F172A',
		textAlign: 'right',
		lineHeight: 21,
		borderTopWidth: 1,
		borderTopColor: '#F1F5F9',
		paddingTop: 6,
	},
	readerToolbar: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		paddingHorizontal: 14,
		paddingVertical: 10,
		borderBottomWidth: 1,
	},
	toolbarGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	toolChip: {
		borderWidth: 1,
		borderRadius: 8,
		paddingHorizontal: 10,
		paddingVertical: 5,
	},
	toolChipActive: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
	toolChipText: { fontSize: 12, fontWeight: '700' },
	themeDot: {
		width: 24,
		height: 24,
		borderRadius: 12,
		borderWidth: 1.5,
		borderColor: '#94A3B8',
	},
	themeDotActive: { borderColor: '#2563EB', borderWidth: 3 },
	exportBar: {
		flexDirection: 'row-reverse',
		gap: 8,
		paddingHorizontal: 14,
		paddingVertical: 10,
		borderBottomWidth: 1,
	},
	exportBtn: {
		flex: 1,
		backgroundColor: '#2563EB',
		paddingVertical: 9,
		borderRadius: 10,
		alignItems: 'center',
	},
	exportBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
	exportBtnSecondary: {
		flex: 1,
		backgroundColor: '#EFF6FF',
		borderWidth: 1,
		borderColor: '#BFDBFE',
		paddingVertical: 9,
		borderRadius: 10,
		alignItems: 'center',
	},
	exportBtnSecondaryText: { color: '#1D4ED8', fontSize: 12, fontWeight: '700' },
	readerContent: { padding: 18, paddingBottom: 60 },
	emptyReader: {
		padding: 24,
		borderRadius: 14,
		borderWidth: 1,
	},
	emptyReaderText: { fontSize: 14, lineHeight: 24, textAlign: 'right' },
	readerBlock: { marginBottom: 18 },
	bilingualSource: {
		fontSize: 12,
		lineHeight: 19,
		textAlign: 'left',
		borderLeftWidth: 2,
		paddingLeft: 10,
		marginBottom: 8,
	},
	readerParagraph: {
		textAlign: 'right',
	},
});
