from types import SimpleNamespace
from uuid import uuid4

from app import retrieval


class FakeQuery:
    def __init__(self, client, table_name: str):
        self.client = client
        self.table_name = table_name
        self.filters: dict[str, str] = {}
        self.ids: list[str] | None = None

    def select(self, _columns: str):
        return self

    def eq(self, column: str, value: str):
        self.filters[column] = value
        return self

    def in_(self, column: str, values: list[str]):
        assert column == "id"
        self.ids = values
        return self

    def execute(self):
        self.client.metadata_queries.append((self.table_name, dict(self.filters)))
        rows = self.client.rows[self.table_name]
        matches = [
            row
            for row in rows
            if all(str(row.get(key)) == value for key, value in self.filters.items())
            and (self.ids is None or str(row["id"]) in self.ids)
        ]
        return SimpleNamespace(data=matches)


class FakeSupabase:
    def __init__(self, vector_rows: list[dict], keyword_rows: list[dict]):
        self.vector_rows = vector_rows
        self.keyword_rows = keyword_rows
        self.rows: dict[str, list[dict]] = {"sources": [], "topics": []}
        self.rpc_calls: list[tuple[str, dict]] = []
        self.metadata_queries: list[tuple[str, dict[str, str]]] = []

    def rpc(self, function_name: str, parameters: dict):
        self.rpc_calls.append((function_name, parameters))
        rows = (
            self.vector_rows
            if function_name == "match_chunks"
            else self.keyword_rows
        )
        return SimpleNamespace(execute=lambda: SimpleNamespace(data=rows))

    def table(self, table_name: str):
        return FakeQuery(self, table_name)


def test_exact_term_keyword_result_ranks_above_weak_vector_match(monkeypatch) -> None:
    user_id = uuid4()
    subject_id = uuid4()
    wrong_chunk_id = uuid4()
    exact_chunk_id = uuid4()
    source_id = uuid4()
    topic_id = uuid4()
    supabase = FakeSupabase(
        vector_rows=[
            {
                "id": str(wrong_chunk_id),
                "source_id": str(source_id),
                "page_number": 1,
                "chunk_text": "A general normalization note.",
                "topic_id": str(topic_id),
                "similarity": 0.16,
            },
            {
                "id": str(exact_chunk_id),
                "source_id": str(source_id),
                "page_number": 2,
                "chunk_text": "3NF removes transitive dependencies.",
                "topic_id": str(topic_id),
                "similarity": 0.05,
            },
        ],
        keyword_rows=[
            {
                "id": str(exact_chunk_id),
                "source_id": str(source_id),
                "page_number": 2,
                "chunk_text": "3NF removes transitive dependencies.",
                "topic_id": str(topic_id),
                "rank": 0.8,
            }
        ],
    )
    supabase.rows["sources"] = [
        {"id": str(source_id), "user_id": str(user_id), "file_name": "db-notes.pdf"}
    ]
    supabase.rows["topics"] = [
        {
            "id": str(topic_id),
            "user_id": str(user_id),
            "subject_id": str(subject_id),
            "name": "Database normalization",
        }
    ]
    monkeypatch.setattr(retrieval, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(retrieval, "embed_texts", lambda _texts: [[0.0] * 768])

    chunks, best_similarity = retrieval.retrieve(
        user_id,
        subject_id,
        "3NF",
        source_ids=[source_id],
        k=2,
    )

    assert chunks[0] == {
        "id": str(exact_chunk_id),
        "source_id": str(source_id),
        "file_name": "db-notes.pdf",
        "page_number": 2,
        "topic_name": "Database normalization",
        "text": "3NF removes transitive dependencies.",
    }
    assert best_similarity == 0.16
    assert [name for name, _ in supabase.rpc_calls] == [
        "match_chunks",
        "match_chunks_fts",
    ]
    assert all(
        parameters["p_user_id"] == str(user_id)
        and parameters["p_subject_id"] == str(subject_id)
        and parameters["p_source_ids"] == [str(source_id)]
        for _, parameters in supabase.rpc_calls
    )
    assert all(
        filters.get("user_id") == str(user_id)
        for _, filters in supabase.metadata_queries
    )


def test_empty_search_returns_zero_best_similarity(monkeypatch) -> None:
    supabase = FakeSupabase(vector_rows=[], keyword_rows=[])
    monkeypatch.setattr(retrieval, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(retrieval, "embed_texts", lambda _texts: [[0.0] * 768])

    chunks, best_similarity = retrieval.retrieve(uuid4(), uuid4(), "unmatched term")

    assert chunks == []
    assert best_similarity == 0
    assert supabase.metadata_queries == []


def test_vector_only_skips_keyword_rpc(monkeypatch) -> None:
    user_id = uuid4()
    subject_id = uuid4()
    source_id = uuid4()
    chunk_id = uuid4()
    supabase = FakeSupabase(
        vector_rows=[{
            "id": str(chunk_id),
            "source_id": str(source_id),
            "page_number": 2,
            "chunk_text": "The note content.",
            "topic_id": None,
            "similarity": 0.8,
        }],
        keyword_rows=[],
    )
    supabase.rows["sources"] = [
        {"id": str(source_id), "user_id": str(user_id), "file_name": "notes.pdf"}
    ]
    monkeypatch.setattr(retrieval, "get_supabase_client", lambda: supabase)
    monkeypatch.setattr(retrieval, "embed_texts", lambda _texts: [[0.0] * 768])

    chunks, _ = retrieval.retrieve(
        user_id,
        subject_id,
        "note content",
        vector_only=True,
    )

    assert [name for name, _ in supabase.rpc_calls] == ["match_chunks"]
    assert chunks[0]["id"] == str(chunk_id)
