import * as SQLite from 'expo-sqlite';
import type { Book, Chunk, ChunkStatus, GlossaryTerm } from '../types/werger';

const DB_NAME = 'werger.db';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDb(): Promise<SQLite.SQLiteDatabase> {
	if (!dbPromise) {
		dbPromise = SQLite.openDatabaseAsync(DB_NAME);
	}
	return dbPromise;
}

export async function initDatabase(): Promise<void> {
	const db = await getDb();

	await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      file_name TEXT NOT NULL,
      source_lang TEXT NOT NULL DEFAULT 'en',
      target_lang TEXT NOT NULL DEFAULT 'fa',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER NOT NULL,
      chunk_index INTEGER NOT NULL,
      source_text TEXT NOT NULL,
      translated_text TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT,
      FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chunks_book_order
      ON chunks (book_id, chunk_index);

    CREATE TABLE IF NOT EXISTS glossary (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER,
      source_term TEXT NOT NULL,
      target_term TEXT NOT NULL,
      FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

  `);
}

export async function createBookWithChunks(
	title: string,
	fileName: string,
	chunksText: string[],
): Promise<number> {
	const db = await getDb();
	let newBookId = 0;

	await db.withTransactionAsync(async () => {
		const result = await db.runAsync(
			'INSERT INTO books (title, file_name) VALUES (?, ?)',
			[title, fileName],
		);
		newBookId = result.lastInsertRowId;

		for (let i = 0; i < chunksText.length; i++) {
			await db.runAsync(
				`INSERT INTO chunks (book_id, chunk_index, source_text, status)
         VALUES (?, ?, ?, 'pending')`,
				[newBookId, i, chunksText[i]],
			);
		}
	});

	return newBookId;
}

export async function getBooks(): Promise<Book[]> {
	const db = await getDb();
	return db.getAllAsync<Book>(`
    SELECT
      b.id,
      b.title,
      b.file_name,
      b.source_lang,
      b.target_lang,
      b.created_at,
      COUNT(c.id) AS total_chunks,
      COALESCE(SUM(CASE WHEN c.status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_chunks,
      COALESCE(SUM(CASE WHEN c.status = 'error' THEN 1 ELSE 0 END), 0) AS error_chunks
    FROM books b
    LEFT JOIN chunks c ON c.book_id = b.id
    GROUP BY b.id
    ORDER BY b.id DESC
  `);
}

export async function deleteBook(bookId: number): Promise<void> {
	const db = await getDb();
	await db.runAsync('DELETE FROM books WHERE id = ?', [bookId]);
}

export async function getPendingChunks(
	bookId: number,
	limit = 15,
): Promise<Chunk[]> {
	const db = await getDb();
	return db.getAllAsync<Chunk>(
		`SELECT * FROM chunks
     WHERE book_id = ? AND status = 'pending'
     ORDER BY chunk_index ASC
     LIMIT ?`,
		[bookId, limit],
	);
}

export async function getBookChunks(bookId: number): Promise<Chunk[]> {
	const db = await getDb();
	return db.getAllAsync<Chunk>(
		'SELECT * FROM chunks WHERE book_id = ? ORDER BY chunk_index ASC',
		[bookId],
	);
}

export async function updateChunkResult(
	chunkId: number,
	translatedText: string | null,
	status: ChunkStatus,
	errorMessage: string | null = null,
): Promise<void> {
	const db = await getDb();
	await db.runAsync(
		`UPDATE chunks
     SET translated_text = ?, status = ?, error_message = ?
     WHERE id = ?`,
		[translatedText, status, errorMessage, chunkId],
	);
}

export async function resetErrorChunks(bookId: number): Promise<void> {
	const db = await getDb();
	await db.runAsync(
		`UPDATE chunks
     SET status = 'pending', error_message = NULL
     WHERE book_id = ? AND status IN ('error', 'processing')`,
		[bookId],
	);
}

export async function getGlossaryTerms(
	bookId?: number,
): Promise<GlossaryTerm[]> {
	const db = await getDb();
	if (bookId !== undefined) {
		return db.getAllAsync<GlossaryTerm>(
			'SELECT * FROM glossary WHERE book_id IS NULL OR book_id = ? ORDER BY id DESC',
			[bookId],
		);
	}
	return db.getAllAsync<GlossaryTerm>(
		'SELECT * FROM glossary ORDER BY id DESC',
	);
}

export async function addGlossaryTerm(
	sourceTerm: string,
	targetTerm: string,
	bookId: number | null = null,
): Promise<void> {
	const db = await getDb();
	await db.runAsync(
		'INSERT INTO glossary (book_id, source_term, target_term) VALUES (?, ?, ?)',
		[bookId, sourceTerm.trim(), targetTerm.trim()],
	);
}

export async function deleteGlossaryTerm(termId: number): Promise<void> {
	const db = await getDb();
	await db.runAsync('DELETE FROM glossary WHERE id = ?', [termId]);
}

export async function getBookById(bookId: number): Promise<Book | null> {
	const db = await getDb();
	const row = await db.getFirstAsync<Book>(
		`
    SELECT
      b.id,
      b.title,
      b.file_name,
      b.source_lang,
      b.target_lang,
      b.created_at,
      COUNT(c.id) AS total_chunks,
      COALESCE(SUM(CASE WHEN c.status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_chunks,
      COALESCE(SUM(CASE WHEN c.status = 'error' THEN 1 ELSE 0 END), 0) AS error_chunks
    FROM books b
    LEFT JOIN chunks c ON c.book_id = b.id
    WHERE b.id = ?
    GROUP BY b.id
    `,
		[bookId],
	);
	return row ?? null;
}

export async function getAllSettingsMap(): Promise<Record<string, string>> {
	const db = await getDb();
	const rows = await db.getAllAsync<{ key: string; value: string }>(
		'SELECT key, value FROM app_settings',
	);
	const map: Record<string, string> = {};
	for (const row of rows) {
		map[row.key] = row.value;
	}
	return map;
}

export async function saveSettingsMap(
	entries: Record<string, string>,
): Promise<void> {
	const db = await getDb();
	await db.withTransactionAsync(async () => {
		for (const [key, value] of Object.entries(entries)) {
			await db.runAsync(
				`INSERT INTO app_settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
				[key, value],
			);
		}
	});
}

export async function getPreviousCompletedChunk(
	bookId: number,
	beforeIndex: number,
): Promise<Chunk | null> {
	const db = await getDb();
	const row = await db.getFirstAsync<Chunk>(
		`SELECT * FROM chunks
     WHERE book_id = ? AND chunk_index < ? AND status = 'completed' AND translated_text IS NOT NULL
     ORDER BY chunk_index DESC
     LIMIT 1`,
		[bookId, beforeIndex],
	);
	return row ?? null;
}

export async function markChunksStatus(
	chunkIds: number[],
	status: ChunkStatus,
	errorMessage: string | null = null,
): Promise<void> {
	if (chunkIds.length === 0) return;
	const db = await getDb();
	await db.withTransactionAsync(async () => {
		for (const id of chunkIds) {
			await db.runAsync(
				'UPDATE chunks SET status = ?, error_message = ? WHERE id = ?',
				[status, errorMessage, id],
			);
		}
	});
}

export async function saveBatchTranslations(
	results: { id: number; translatedText: string }[],
): Promise<void> {
	if (results.length === 0) return;
	const db = await getDb();
	await db.withTransactionAsync(async () => {
		for (const item of results) {
			await db.runAsync(
				`UPDATE chunks
         SET translated_text = ?, status = 'completed', error_message = NULL
         WHERE id = ?`,
				[item.translatedText.trim(), item.id],
			);
		}
	});
}
