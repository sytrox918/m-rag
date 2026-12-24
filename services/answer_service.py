from rag.chain import rag_chain

class AnswerService:
    def answer_question(self, question: str, chat_history: list = None, document_id=None,
                        beyond_sources: bool = False, on_stage=None, on_token=None):
        return rag_chain.process(question, chat_history, document_id, beyond_sources=beyond_sources,
                                 on_stage=on_stage, on_token=on_token)

answer_service = AnswerService()
