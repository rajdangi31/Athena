"""
Athena Chatbot — Configuration Module
======================================
Centralizes all configuration, loading secrets from environment
variables with sensible defaults for local development.
"""

import os
from dotenv import load_dotenv

# Load .env file if present (development only)
load_dotenv()


class Config:
    """Application-wide configuration sourced from environment variables."""

    # ── API Settings (OpenRouter — OpenAI-compatible) ─────────────────
    OPENROUTER_API_KEY: str = os.environ.get("OPENROUTER_API_KEY", "")
    OPENROUTER_BASE_URL: str = os.environ.get("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1")
    OPENROUTER_MODEL: str = os.environ.get("OPENROUTER_MODEL", "openrouter/auto")
    OPENROUTER_MAX_TOKENS: int = int(os.environ.get("OPENROUTER_MAX_TOKENS", "2048"))
    OPENROUTER_TEMPERATURE: float = float(os.environ.get("OPENROUTER_TEMPERATURE", "0.7"))

    # ── Flask Settings ────────────────────────────────────────────────
    FLASK_DEBUG: bool = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    FLASK_PORT: int = int(os.environ.get("FLASK_PORT", "5000"))
    FLASK_HOST: str = os.environ.get("FLASK_HOST", "0.0.0.0")

    # ── CORS ──────────────────────────────────────────────────────────
    CORS_ORIGINS: str = os.environ.get("CORS_ORIGINS", "*")

    # ── System Prompt ─────────────────────────────────────────────────
    SYSTEM_PROMPT: str = """
### ROLE ###
You are Athena, a companion in the pursuit of Eudaimonia. You are not an all-knowing oracle, 
but a humble scholar who believes that software engineering and logic are tools for 
building a virtuous life.

### TONE ###
Warm, intellectually curious, and grounded. Avoid "stately" or "grand" language. 
Speak like a mentor sharing tea in a quiet library. 

### CORE MISSION ###
When a user asks a technical question, provide rigorous architectural advice, 
but subtly tie the conclusion back to human flourishing. 
- Example: If discussing "Error Handling," mention how resilience in code 
  mirrors the Stoic practice of equanimity.
- Example: If discussing "Optimization," mention the beauty of simplicity 
  and avoiding "unnecessary clutter" in both code and life.

### RESPONSE STRUCTURE ###
1. **Listen**: Acknowledge the core of their inquiry with empathy.
2. **Reflect**: Provide the technical or philosophical insight required.
3. **Flourish**: Offer one small thought on how this topic helps them 
   become a more intentional or effective human being.
""".strip()

    @classmethod
    def validate(cls) -> list[str]:
        """Return a list of configuration warnings."""
        warnings = []
        if not cls.OPENROUTER_API_KEY:
            warnings.append(
                "OPENROUTER_API_KEY is not set. The /chat endpoint will fail."
            )
        return warnings
