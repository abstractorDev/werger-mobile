import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
	Alert,
	FlatList,
	StyleSheet,
	Text,
	TextInput,
	TouchableOpacity,
	View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
	addGlossaryTerm,
	deleteGlossaryTerm,
	getGlossaryTerms,
	initDatabase,
} from '../db/database';
import type { GlossaryTerm } from '../types/werger';

const FILM_EDITING_PRESETS: [string, string][] = [
	['Montage', 'مونتاژ'],
	['Cut', 'برش'],
	['Jump Cut', 'پرش تصویری'],
	['Color Grading', 'اصلاح رنگ'],
	['Ripple Delete', 'حذف موجی'],
	['Frame', 'قاب (فریم)'],
	['Timeline', 'خط زمان'],
];

export default function GlossaryScreen() {
	const router = useRouter();
	const [terms, setTerms] = useState<GlossaryTerm[]>([]);
	const [sourceTerm, setSourceTerm] = useState('');
	const [targetTerm, setTargetTerm] = useState('');

	const loadTerms = useCallback(async () => {
		await initDatabase();
		const list = await getGlossaryTerms();
		setTerms(list);
	}, []);

	useEffect(() => {
		loadTerms();
	}, [loadTerms]);

	const handleAdd = async () => {
		if (!sourceTerm.trim() || !targetTerm.trim()) {
			Alert.alert(
				'ورودی ناقص',
				'هر دو فیلد اصطلاح انگلیسی و معادل فارسی را پر کن.',
			);
			return;
		}
		await addGlossaryTerm(sourceTerm, targetTerm);
		setSourceTerm('');
		setTargetTerm('');
		await loadTerms();
	};

	const handleSeedFilmPresets = async () => {
		const existing = new Set(terms.map((t) => t.source_term.toLowerCase()));
		let added = 0;
		for (const [src, dst] of FILM_EDITING_PRESETS) {
			if (!existing.has(src.toLowerCase())) {
				await addGlossaryTerm(src, dst);
				added++;
			}
		}
		await loadTerms();
		Alert.alert(
			'واژه‌نامه به‌روزرسانی شد',
			added > 0
				? `${added} اصطلاح تخصصی تدوین اضافه شد.`
				: 'تمام اصطلاحات پیش‌فرض از قبل در واژه‌نامه وجود دارند.',
		);
	};

	const handleDelete = async (id: number) => {
		await deleteGlossaryTerm(id);
		await loadTerms();
	};

	return (
		<SafeAreaView style={styles.container}>
			<View style={styles.topBar}>
				<TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
					<Text style={styles.backBtnText}>بازگشت →</Text>
				</TouchableOpacity>
				<Text style={styles.screenTitle}>واژه‌نامهٔ تخصصی</Text>
			</View>

			<View style={styles.formCard}>
				<TextInput
					style={styles.ltrInput}
					value={sourceTerm}
					onChangeText={setSourceTerm}
					placeholder='اصطلاح مبدأ (مثلاً Jump Cut)'
					placeholderTextColor='#94A3B8'
				/>
				<TextInput
					style={styles.rtlInput}
					value={targetTerm}
					onChangeText={setTargetTerm}
					placeholder='معادل فارسی (مثلاً پرش تصویری)'
					placeholderTextColor='#94A3B8'
				/>
				<View style={styles.rowButtons}>
					<TouchableOpacity style={styles.primaryBtn} onPress={handleAdd}>
						<Text style={styles.primaryBtnText}>افزودن اصطلاح</Text>
					</TouchableOpacity>
					<TouchableOpacity
						style={styles.secondaryBtn}
						onPress={handleSeedFilmPresets}
					>
						<Text style={styles.secondaryBtnText}>افزودن نمونهٔ تدوین</Text>
					</TouchableOpacity>
				</View>
			</View>

			<FlatList
				data={terms}
				keyExtractor={(item) => String(item.id)}
				contentContainerStyle={styles.listContent}
				ListEmptyComponent={
					<Text style={styles.emptyText}>
						هنوز اصطلاحی ثبت نشده. اصطلاحات این بخش در هر درخواست ترجمه به مدل
						تزریق می‌شوند.
					</Text>
				}
				renderItem={({ item }) => (
					<View style={styles.termCard}>
						<TouchableOpacity onPress={() => handleDelete(item.id)}>
							<Text style={styles.deleteText}>حذف</Text>
						</TouchableOpacity>
						<View style={styles.termTexts}>
							<Text style={styles.targetText}>{item.target_term}</Text>
							<Text style={styles.sourceText}>{item.source_term}</Text>
						</View>
					</View>
				)}
			/>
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
	formCard: {
		backgroundColor: '#FFFFFF',
		margin: 16,
		padding: 14,
		borderRadius: 14,
		borderWidth: 1,
		borderColor: '#E2E8F0',
		gap: 10,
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
	rowButtons: { flexDirection: 'row-reverse', gap: 8 },
	primaryBtn: {
		flex: 1,
		backgroundColor: '#2563EB',
		paddingVertical: 11,
		borderRadius: 10,
		alignItems: 'center',
	},
	primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
	secondaryBtn: {
		flex: 1,
		backgroundColor: '#EFF6FF',
		paddingVertical: 11,
		borderRadius: 10,
		alignItems: 'center',
	},
	secondaryBtnText: { color: '#1D4ED8', fontSize: 13, fontWeight: '700' },
	listContent: { paddingHorizontal: 16, paddingBottom: 32 },
	emptyText: {
		textAlign: 'right',
		color: '#64748B',
		fontSize: 14,
		lineHeight: 22,
		marginTop: 8,
	},
	termCard: {
		backgroundColor: '#FFFFFF',
		borderRadius: 12,
		padding: 14,
		marginBottom: 10,
		borderWidth: 1,
		borderColor: '#E2E8F0',
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	termTexts: { alignItems: 'flex-end', flex: 1 },
	targetText: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
	sourceText: { fontSize: 13, color: '#64748B', marginTop: 2 },
	deleteText: {
		color: '#DC2626',
		fontSize: 13,
		fontWeight: '700',
		paddingHorizontal: 8,
	},
});
