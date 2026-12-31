# env_files.py
#
# Description: Loads the ETL's settings files. Every entry script calls
#              load_env() before it imports a domain, because the domain modules
#              call load_dotenv() themselves and the first value loaded wins.

from pathlib import Path

from dotenv import load_dotenv

_REPO_ROOT = Path(__file__).resolve().parents[2]


def load_env() -> None:
    """Read .env.local at the repo root, then .env. A variable already set is kept."""
    load_dotenv(_REPO_ROOT / '.env.local')
    load_dotenv()
