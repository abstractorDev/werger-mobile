export type ChunkStatus = 'pending' | 'processing' | 'completed' | 'error';

export type TranslationMode = 'auto' | 'local' | 'server';

export type ThinkingLevel = 'default' | 'low' | 'medium' | 'high';

export interface AvailableModel {
	id: string;
	displayName: string;
	description: string;
	inputTokenLimit: number;
	outputTokenLimit: number;
	supportsThinking: boolean;
}

export interface Book {
	id: number;
	title: string;
	file_name: string;
	source_lang: string;
	target_lang: string;
	created_at: string;
	total_chunks: number;
	completed_chunks: number;
	error_chunks: number;
}

export interface Chunk {
	id: number;
	book_id: number;
	chunk_index: number;
	source_text: string;
	translated_text: string | null;
	status: ChunkStatus;
	error_message: string | null;
}

export interface GlossaryTerm {
	id: number;
	book_id: number | null;
	source_term: string;
	target_term: string;
}
