import psutil

from config.settings import settings
from services.embedding_service import cpu_lock


class RerankerService:
    def __init__(self):
        self._model = None

    @property
    def model(self):
        if self._model is None:
            from sentence_transformers import CrossEncoder
            self._model = CrossEncoder(settings.RERANKER_MODEL, device="cpu",
                                       local_files_only=settings.LOCAL_FILES_ONLY)
        return self._model

    def rerank(self, query, documents, top_k=5):
        if not documents:
            return []
        with cpu_lock:
            # The cached BGE weights alone occupy about 1.1 GB. Preserve fusion
            # order under memory pressure instead of swapping during ingestion.
            if self._model is None and (psutil.virtual_memory().available // 2**20
                                        < settings.RERANK_MIN_AVAILABLE_MB):
                return [{"index": i, "score": None} for i in range(min(top_k, len(documents)))]
            import torch
            pairs = [[query[:600], doc[:1400]] for doc in documents]
            scores = self.model.predict(pairs, activation_fn=torch.nn.Identity(),
                                        batch_size=2, show_progress_bar=False)
        ranked = [{"index": i, "score": float(s)} for i, s in enumerate(scores)]
        return sorted(ranked, key=lambda item: item["score"], reverse=True)[:top_k]


reranker_service = RerankerService()
