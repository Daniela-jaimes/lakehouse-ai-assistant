from collections import deque
from datetime import datetime, timezone
import traceback

RECENT_ERRORS: deque[dict] = deque(maxlen=50)


def record_error(source: str, error: Exception | str, context: str = '') -> dict:
    """Store an error in memory and print it immediately to the server console."""
    tb = (
        ''.join(traceback.format_exception(type(error), error, error.__traceback__))
        if isinstance(error, Exception) and error.__traceback__
        else ''
    )
    entry = {
        'timestamp': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'source': source,
        'context': context[:200],
        'error': str(error),
    }
    RECENT_ERRORS.append(entry)
    print(f"\n[ERROR] {entry['timestamp']} | {source} | {entry['context']}\n  {entry['error']}", flush=True)
    if tb:
        print(tb, flush=True)
    return entry


def dump_errors_to_console() -> list[dict]:
    """Print all buffered errors to the server console and return them."""
    items = list(RECENT_ERRORS)
    if not items:
        print('\n[ERRORS] No hay errores registrados.', flush=True)
        return items
    print(f'\n[ERRORS] {len(items)} error(es) reciente(s):', flush=True)
    for i, item in enumerate(items, 1):
        print(
            f"  {i}. [{item['timestamp']}] ({item['source']}) {item['context']} -> {item['error']}",
            flush=True,
        )
    return items
