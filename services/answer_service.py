from rag.chain import rag_chain

class AnswerService:
    def answer_question(self, question: str, chat_history: list = None, document_id=None):
        return rag_chain.process(question, chat_history, document_id)

answer_service = AnswerService()
