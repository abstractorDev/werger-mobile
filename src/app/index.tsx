import * as DocumentPicker from 'expo-document-picker';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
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
	createBookWithChunks,
	deleteBook,
	getBooks,
	initDatabase,
} from '../db/database';
import { extractBookFromAsset } from '../services/epubExtractor';
import type { Book } from '../types/werger';

export default function LibraryScreen() {
	const [books, setBooks] = useState<Book[]>([]);
	const [loading, setLoading] = useState(true);
	const [importing, setImporting] = useState(false);
	const router = useRouter();

	const loadBooks = useCallback(async () => {
		const list = await getBooks();
		setBooks(list);
	}, []);

	useEffect(() => {
		(async () => {
			try {
				await initDatabase();
				await loadBooks();
			} catch (err) {
				Alert.alert('خطای دیتابیس', String(err));
			} finally {
				setLoading(false);
			}
		})();
	}, [loadBooks]);

	useFocusEffect(
		useCallback(() => {
			if (!loading) {
				loadBooks();
			}
		}, [loading, loadBooks]),
	);

	const handleImportBook = async () => {
		try {
			const result = await DocumentPicker.getDocumentAsync({
				type: ['application/epub+zip', 'text/plain', 'text/markdown', '*/*'],
				copyToCacheDirectory: true,
				multiple: false,
			});

			if (result.canceled || !result.assets?.[0]) {
				return;
			}

			const asset = result.assets[0];
			setImporting(true);

			const extracted = await extractBookFromAsset(asset);
			await createBookWithChunks(
				extracted.title,
				extracted.fileName,
				extracted.chunks,
			);
			await loadBooks();

			Alert.alert(
				'کتاب اضافه شد',
				`«${extracted.title}» با موفقیت استخراج شد.\nتعداد چانک‌های آمادهٔ ترجمه: ${extracted.chunks.length}`,
			);
		} catch (err: any) {
			Alert.alert('خطا در ایمپورت کتاب', err?.message || String(err));
		} finally {
			setImporting(false);
		}
	};

	const handleDelete = (book: Book) => {
		Alert.alert('حذف کتاب', `آیا «${book.title}» و تمام چانک‌هایش حذف شوند؟`, [
			{ text: 'انصراف', style: 'cancel' },
			{
				text: 'حذف',
				style: 'destructive',
				onPress: async () => {
					await deleteBook(book.id);
					await loadBooks();
				},
			},
		]);
	};

	return (
		<SafeAreaView style={styles.container}>
			{/* <View style={styles.header}>
				<Text style={styles.brand}>Wergêr</Text>
				<Text style={styles.subtitle}>کتابخانهٔ هوشمند ترجمه کتاب</Text>
			</View> */}
			<View style={styles.headerRow}>
				<View style={styles.navButtons}>
					<TouchableOpacity
						style={styles.navChip}
						onPress={() => router.push('/settings')}
					>
						<Text style={styles.navChipText}>تنظیمات</Text>
					</TouchableOpacity>
					<TouchableOpacity
						style={styles.navChip}
						onPress={() => router.push('/glossary')}
					>
						<Text style={styles.navChipText}>واژه‌نامه</Text>
					</TouchableOpacity>
				</View>
				<View style={styles.headerTitleBox}>
					<Text style={styles.brand}>Wergêr</Text>
					<Text style={styles.subtitle}>کتابخانهٔ هوشمند ترجمه کتاب</Text>
				</View>
			</View>

			<TouchableOpacity
				style={[
					styles.primaryButton,
					importing && styles.primaryButtonDisabled,
				]}
				onPress={handleImportBook}
				disabled={importing}
			>
				{importing ? (
					<View style={styles.loadingRow}>
						<ActivityIndicator color='#FFFFFF' size='small' />
						<Text style={styles.primaryButtonText}>
							در حال استخراج و چانک‌بندی کتاب...
						</Text>
					</View>
				) : (
					<Text style={styles.primaryButtonText}>
						+ افزودن کتاب (EPUB / TXT / MD)
					</Text>
				)}
			</TouchableOpacity>

			{loading ? (
				<ActivityIndicator
					size='large'
					color='#2563EB'
					style={{ marginTop: 40 }}
				/>
			) : (
				<FlatList
					data={books}
					keyExtractor={(item) => String(item.id)}
					contentContainerStyle={styles.listContent}
					ListEmptyComponent={
						<View style={styles.emptyBox}>
							<Text style={styles.emptyText}>
								هنوز کتابی اضافه نشده است. دکمهٔ بالا را بزن و یک فایل EPUB، TXT
								یا Markdown از حافظهٔ گوشی انتخاب کن.
							</Text>
						</View>
					}
					renderItem={({ item }) => {
						const progress =
							item.total_chunks > 0
								? Math.round((item.completed_chunks / item.total_chunks) * 100)
								: 0;

						return (
							<TouchableOpacity
								activeOpacity={0.85}
								style={styles.card}
								onPress={() => router.push(`/book/${item.id}`)}
							>
								<View style={styles.cardHeader}>
									<Text style={styles.bookTitle}>{item.title}</Text>
									<Text style={styles.badge}>{progress}%</Text>
								</View>

								<Text style={styles.metaText}>
									چانک‌ها: {item.completed_chunks} از {item.total_chunks}{' '}
									ترجمه‌شده
								</Text>
								<Text style={styles.metaText} numberOfLines={1}>
									فایل: {item.file_name}
								</Text>

								<View style={styles.progressTrack}>
									<View
										style={[styles.progressFill, { width: `${progress}%` }]}
									/>
								</View>

								<View style={styles.cardFooter}>
									<TouchableOpacity
										style={styles.deleteButton}
										onPress={() => handleDelete(item)}
									>
										<Text style={styles.deleteText}>حذف</Text>
									</TouchableOpacity>
									<Text style={styles.openBookHint}>ترجمه و مطالعه ←</Text>
								</View>
							</TouchableOpacity>
						);
					}}
				/>
			)}
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: '#F8FAFC',
		paddingHorizontal: 16,
	},
	header: {
		paddingVertical: 16,
		alignItems: 'flex-end',
	},
	brand: {
		fontSize: 28,
		fontWeight: '800',
		color: '#0F172A',
	},
	subtitle: {
		fontSize: 14,
		color: '#475569',
		marginTop: 4,
	},
	primaryButton: {
		backgroundColor: '#2563EB',
		paddingVertical: 14,
		borderRadius: 12,
		alignItems: 'center',
		marginBottom: 16,
	},
	primaryButtonDisabled: {
		opacity: 0.7,
	},
	loadingRow: {
		flexDirection: 'row-reverse',
		alignItems: 'center',
		gap: 10,
	},
	primaryButtonText: {
		color: '#FFFFFF',
		fontSize: 15,
		fontWeight: '700',
	},
	listContent: {
		paddingBottom: 24,
	},
	emptyBox: {
		backgroundColor: '#FFFFFF',
		padding: 24,
		borderRadius: 12,
		borderWidth: 1,
		borderColor: '#E2E8F0',
		marginTop: 12,
	},
	emptyText: {
		textAlign: 'right',
		color: '#64748B',
		fontSize: 14,
		lineHeight: 22,
	},
	card: {
		backgroundColor: '#FFFFFF',
		borderRadius: 14,
		padding: 16,
		marginBottom: 12,
		borderWidth: 1,
		borderColor: '#E2E8F0',
	},
	cardHeader: {
		flexDirection: 'row-reverse',
		justifyContent: 'space-between',
		alignItems: 'center',
		marginBottom: 8,
	},
	bookTitle: {
		fontSize: 16,
		fontWeight: '700',
		color: '#0F172A',
		flex: 1,
		textAlign: 'right',
		marginLeft: 8,
	},
	badge: {
		backgroundColor: '#DBEAFE',
		color: '#1D4ED8',
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 999,
		fontSize: 12,
		fontWeight: '700',
	},
	metaText: {
		fontSize: 13,
		color: '#475569',
		textAlign: 'right',
		marginTop: 2,
	},
	progressTrack: {
		height: 6,
		backgroundColor: '#E2E8F0',
		borderRadius: 999,
		overflow: 'hidden',
		marginTop: 12,
	},
	progressFill: {
		height: '100%',
		backgroundColor: '#2563EB',
	},
	deleteButton: {
		alignSelf: 'flex-start',
		marginTop: 12,
	},
	deleteText: {
		color: '#DC2626',
		fontSize: 13,
		fontWeight: '600',
	},

	headerRow: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		paddingVertical: 16,
	},
	headerTitleBox: {
		alignItems: 'flex-end',
	},
	navButtons: {
		flexDirection: 'row',
		gap: 8,
	},
	navChip: {
		backgroundColor: '#FFFFFF',
		borderWidth: 1,
		borderColor: '#CBD5E1',
		paddingHorizontal: 12,
		paddingVertical: 8,
		borderRadius: 10,
	},
	navChipText: {
		fontSize: 13,
		fontWeight: '700',
		color: '#0F172A',
	},
	cardFooter: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		marginTop: 12,
	},
	openBookHint: {
		color: '#2563EB',
		fontSize: 13,
		fontWeight: '700',
	},
});
