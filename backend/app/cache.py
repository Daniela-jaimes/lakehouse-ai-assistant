from collections import OrderedDict
import copy
import re
import threading
import time
import unicodedata


def normalize_question(question: str) -> str:
    """Normalize accents, case, punctuation and extra whitespace for consistent cache hits."""
    decomposed = unicodedata.normalize('NFKD', question.lower())
    without_accents = ''.join(ch for ch in decomposed if not unicodedata.combining(ch))
    alnum = re.sub(r'[^a-z0-9\s]', ' ', without_accents)
    return ' '.join(alnum.split())


def replay_events(events: list[dict], *, question_text: str | None = None, elapsed_ms: int = 1) -> list[dict]:
    """Return a cloned event list marked as cached: True for instant NDJSON replay."""
    replayed = copy.deepcopy(events)
    for event in replayed:
        etype = event.get('type')
        data = event.get('data')
        if etype == 'question' and isinstance(data, dict):
            if question_text is not None:
                data['text'] = question_text
            data['cached'] = True
        elif etype == 'metrics' and isinstance(data, dict):
            data['cached'] = True
            data['elapsed_ms'] = elapsed_ms
    return replayed


class EventCache:
    """Bounded LRU cache storing NDJSON event sequences by normalized question."""

    def __init__(self, maxsize: int = 200, ttl_seconds: float | None = 3600.0):
        self.maxsize = maxsize
        self.ttl_seconds = ttl_seconds
        self._store: OrderedDict[str, tuple[float, list[dict]]] = OrderedDict()
        self._lock = threading.Lock()

    def __len__(self) -> int:
        with self._lock:
            return len(self._store)

    def get(self, question: str) -> list[dict] | None:
        key = normalize_question(question)
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            saved_at, events = entry
            if self.ttl_seconds is not None and (time.monotonic() - saved_at) > self.ttl_seconds:
                del self._store[key]
                return None
            self._store.move_to_end(key)
            return copy.deepcopy(events)

    def set(self, question: str, events: list[dict]) -> None:
        # Never cache failed runs or empty streams.
        if not events or any(e.get('type') == 'error' for e in events):
            return
        key = normalize_question(question)
        with self._lock:
            self._store[key] = (time.monotonic(), copy.deepcopy(events))
            self._store.move_to_end(key)
            while len(self._store) > self.maxsize:
                self._store.popitem(last=False)

    def invalidate(self, question: str | None = None) -> int:
        with self._lock:
            if question is None:
                count = len(self._store)
                self._store.clear()
                return count
            key = normalize_question(question)
            return 1 if self._store.pop(key, None) is not None else 0


response_cache = EventCache(maxsize=200, ttl_seconds=3600.0)
