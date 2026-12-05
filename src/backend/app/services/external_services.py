from .ai.gemini import GeminiService
from .storage.backblaze import BackblazeStorageBackend


class ExternalServices:
    """This class contains all external services that are implemented in each repository"""

    def __init__(self):
        self.gemini = GeminiService()
        self.backblaze = BackblazeStorageBackend()
