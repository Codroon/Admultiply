"""One way to ask a model for structured output, with a second model behind it.

Every question the pipeline asks comes through here, so what it costs is added
up in one place, and one model having a bad hour is not the end of a
customer's job: the next one in the list is asked the same thing.
"""

from __future__ import annotations

import base64
import json
import time
import urllib.error
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from net import ApiError, post_json

URL = "https://api.openai.com/v1/chat/completions"

# US dollars per token, in and out. Checked against OpenAI's pricing page in
# December 2026.
PRICES = {
    "gpt-6.2-sol": (2.00 / 1_000_000, 10.00 / 1_000_000),
    "gpt-6.1-terra": (1.00 / 1_000_000, 5.00 / 1_000_000),
    "gpt-6-luna": (0.10 / 1_000_000, 0.50 / 1_000_000),
}

# Named, never a provider's default: a default can change underneath us.
STRONG = ("gpt-6.2-sol", "gpt-6.1-terra")
LIGHT = ("gpt-6-luna", "gpt-6.1-terra")

MAX_ANSWER_TOKENS = 16_000


class AiError(RuntimeError):
    """No model gave a usable answer."""


@dataclass
class Spend:
    usd: float = 0.0
    tokens_in: int = 0
    tokens_out: int = 0
    calls: list[dict] = field(default_factory=list)

    def add(self, name: str, model: str, usage: dict, seconds: float) -> None:
        tin = int(usage.get("prompt_tokens") or 0)
        tout = int(usage.get("completion_tokens") or 0)
        per_in, per_out = PRICES.get(model, PRICES[STRONG[0]])
        cost = tin * per_in + tout * per_out
        self.usd += cost
        self.tokens_in += tin
        self.tokens_out += tout
        self.calls.append(
            {
                "name": name, "model": model, "in": tin, "out": tout,
                "usd": round(cost, 5), "seconds": round(seconds, 1),
            }
        )

    def listened(self, usd: float) -> None:
        """What it cost to play the cuts back, which is priced by the minute."""
        if usd:
            self.usd += usd
            self.calls.append({"name": "listening", "model": "whisper-1", "in": 0, "out": 0, "usd": round(usd, 5)})


def picture(path: Path) -> dict:
    data = base64.b64encode(path.read_bytes()).decode("ascii")
    return {
        "type": "image_url",
        "image_url": {"url": f"data:image/jpeg;base64,{data}", "detail": "high"},
    }


def ask(
    api_key: str,
    system: str,
    user: str | list[dict],
    schema: dict,
    *,
    name: str,
    spend: Spend,
    models: tuple[str, ...] = STRONG,
    effort: str = "medium",
) -> dict[str, Any]:
    """Ask, and get back a dict in the shape of `schema`."""
    problem = "nothing was asked"
    for model in models:
        started = time.perf_counter()
        try:
            answer = post_json(
                URL,
                {"Authorization": f"Bearer {api_key}"},
                {
                    "model": model,
                    "messages": [
                        {"role": "system", "content": system},
                        {"role": "user", "content": user},
                    ],
                    "response_format": {
                        "type": "json_schema",
                        "json_schema": {"name": name, "strict": True, "schema": schema},
                    },
                    "reasoning_effort": effort,
                    "max_completion_tokens": MAX_ANSWER_TOKENS,
                },
                # Answers take 5 to 30 seconds. One that has not come by now is
                # not coming, and the next model is a better bet than the same
                # one again.
                timeout=60,
                attempts=1 if model != models[-1] else 2,
            )
        except (ApiError, urllib.error.URLError, TimeoutError, OSError) as e:
            problem = f"{model}: {e}"
            continue

        spend.add(name, model, answer.get("usage") or {}, time.perf_counter() - started)
        choice = (answer.get("choices") or [{}])[0]
        message = choice.get("message") or {}
        try:
            data = json.loads(message.get("content") or "")
        except (TypeError, json.JSONDecodeError):
            # Declined, or ran out of room part way through an answer.
            problem = f"{model}: {message.get('refusal') or choice.get('finish_reason')}"
            continue
        if isinstance(data, dict):
            return data
        problem = f"{model}: the answer was not an object"
    raise AiError(f"No usable answer to {name!r}. Last problem: {problem}")
