"""Cooperative cancellation for long scientific computations.

A worker binds its cancel event for the duration of a run; diagnostics call :func:`check_cancelled`
at safe points (between Monte Carlo draws, folds, features, classes). ``OperationCancelled`` derives
from ``BaseException`` on purpose: the diagnostics wrap their work in ``except Exception`` to record
"not evaluated" reasons, and a cancellation must never be swallowed and reported as a diagnostic result.
"""
from __future__ import annotations

import contextvars
import threading
from contextlib import contextmanager
from typing import Iterator, Optional


class OperationCancelled(BaseException):
    """Raised at a safe point after cancellation was requested."""


_current: contextvars.ContextVar[Optional[threading.Event]] = contextvars.ContextVar("smellscope_cancel", default=None)


@contextmanager
def cancel_scope(event: threading.Event) -> Iterator[None]:
    token = _current.set(event)
    try:
        yield
    finally:
        _current.reset(token)


def check_cancelled() -> None:
    event = _current.get()
    if event is not None and event.is_set():
        raise OperationCancelled()
