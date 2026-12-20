from threading import RLock
from config.settings import settings

cpu_lock = RLock()


class EmbeddingService:
    _model = None

    def embed_text(self, text):
        return self.embed_batch([text])[0]

    def embed_batch(self, texts):
        if not texts:
            return []
        with cpu_lock:
            if self._model is None:
                import torch
                from sentence_transformers import SentenceTransformer
                torch.set_num_threads(4)
                model = SentenceTransformer(settings.EMBEDDING_MODEL, device="cpu",
                                            local_files_only=settings.LOCAL_FILES_ONLY)
                if model.get_embedding_dimension() != 384:
                    raise ValueError("Local index requires a 384-dimensional embedding model")
                self._model = model
            return self._model.encode(texts, normalize_embeddings=True, batch_size=8,
                                      show_progress_bar=False).tolist()


embedding_service = EmbeddingService()
