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
import type { Book } from '../types/werger';

export default function LibraryScreen() {
	const [books, setBooks] = useState<Book[]>([]);
	const [loading, setLoading] = useState(true);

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

	const handleAddSampleBook = async () => {
		try {
			const sampleChunks = [
				'Why do cuts work? That is the central question of film editing.',
				'Walter Murch argues that emotion sits at the top of the Rule of Six.',
				'A blink in real life often marks the boundary of a thought, just like a cut in cinema.',
			];
			await createBookWithChunks(
				'In the Blink of an Eye (Sample)',
				'in-the-blink-sample.epub',
				sampleChunks,
			);
			await loadBooks();
		} catch (err) {
			Alert.alert('خطا در ذخیرهٔ کتاب', String(err));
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
			<View style={styles.header}>
				<Text style={styles.brand}>Wergêr</Text>
				<Text style={styles.subtitle}>کتابخانهٔ هوشمند ترجمه کتاب</Text>
			</View>

			<TouchableOpacity
				style={styles.primaryButton}
				onPress={handleAddSampleBook}
			>
				<Text style={styles.primaryButtonText}>
					+ افزودن کتاب تستی (تست SQLite)
				</Text>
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
								هنوز کتابی در دیتابیس نیست. دکمهٔ بالا را بزن تا SQLite را تست
								کنیم.
							</Text>
						</View>
					}
					renderItem={({ item }) => {
						const progress =
							item.total_chunks > 0
								? Math.round((item.completed_chunks / item.total_chunks) * 100)
								: 0;

						return (
							<View style={styles.card}>
								<View style={styles.cardHeader}>
									<Text style={styles.bookTitle}>{item.title}</Text>
									<Text style={styles.badge}>{progress}%</Text>
								</View>

								<Text style={styles.metaText}>
									چانک‌ها: {item.completed_chunks} از {item.total_chunks}{' '}
									ترجمه‌شده
								</Text>
								<Text style={styles.metaText}>فایل: {item.file_name}</Text>

								<View style={styles.progressTrack}>
									<View
										style={[styles.progressFill, { width: `${progress}%` }]}
									/>
								</View>

								<TouchableOpacity
									style={styles.deleteButton}
									onPress={() => handleDelete(item)}
								>
									<Text style={styles.deleteText}>حذف از دیتابیس</Text>
								</TouchableOpacity>
							</View>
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
});
