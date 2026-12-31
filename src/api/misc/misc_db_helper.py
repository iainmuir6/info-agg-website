# misc_db_helper.py
#
# Description: Sync the miscellaneous cards (weather, holidays, Wikipedia,
# countries, word of the day, useless facts) into info_agg.misc_content.
#
# Every feed lands in one table as a JSONB payload keyed by (kind, key) —
# see supabase/10_misc_content.sql for why. Each source degrades on its own:
# one dead upstream costs its card, not the domain.

from datetime import datetime, timedelta, timezone
from typing import Dict, List, Any, Optional
from supabase import create_client, Client
from supabase import ClientOptions
import sys
import os

from dotenv import load_dotenv
load_dotenv()

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

_PARENT = os.path.dirname(_HERE)
if _PARENT not in sys.path:
    sys.path.insert(0, _PARENT)
from etl_lib import chunked_upsert, et_today

try:
    from .weather import fetch_weather_timeline, get_weather_api_key
    from .holidays import fetch_upcoming_holidays, get_calendar_api_key
    from .wikipedia import fetch_on_this_day, fetch_random_wikipedia_summary
    from .countries import fetch_all_countries, fetch_country_by_code, get_countries_api_key
    from .words import fetch_merriam_webster_wotd
    from .facts import fetch_useless_fact
except ImportError:
    from weather import fetch_weather_timeline, get_weather_api_key
    from holidays import fetch_upcoming_holidays, get_calendar_api_key
    from wikipedia import fetch_on_this_day, fetch_random_wikipedia_summary
    from countries import fetch_all_countries, fetch_country_by_code, get_countries_api_key
    from words import fetch_merriam_webster_wotd
    from facts import fetch_useless_fact

# Weather is fetched per city over a FORECAST_DAYS window. Visual Crossing
# bills per day of data returned, so this is 4 cities x 5 days = 20 records a
# run, once a day. Widening either list widens that product.
WEATHER_LOCATIONS: List[str] = [
    "New York,NY",
    "Charlottesville,VA",
    "Chicago,IL",
    "Brora,Scotland",
    "Aspen,CO",
    "Bangkok,Thailand",
]

# The card renders 5 days; fetching more would be billed and never shown.
FORECAST_DAYS = 5

# The almanac card shows several of each per day rather than one.
WIKI_COUNT = 3
FACT_COUNT = 3
ONTHISDAY_COUNT = 8

# Population/area ranks need every country, which is 3 paginated requests.
# Against a 1,000-per-MONTH budget that is only worth spending occasionally —
# the ranks of 254 countries do not move on a daily timescale.
RANKS_KEY = 'ranks'
RANKS_MAX_AGE_DAYS = 30

HOLIDAY_COUNTRY = "US"

# Rotates daily so the card is not the same country forever. Deterministic on
# the date, so a re-run on the same day is idempotent.
COUNTRY_ROTATION: List[str] = [
    "JP", "IS", "NZ", "PT", "KE", "NO", "CL", "VN", "MA", "IE",
    "PE", "GR", "TH", "FI", "CR", "SI", "UY", "MN", "BT", "NA",
]


def get_supabase_client() -> Client:
    """Create and return a Supabase client."""
    supabase_url = os.getenv('NEXT_PUBLIC_SUPABASE_URL')
    supabase_key = os.getenv('SUPABASE_SERVICE_ROLE_KEY')

    if not supabase_url or not supabase_key:
        raise ValueError("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set")

    if ClientOptions is not None:
        return create_client(supabase_url, supabase_key, options=ClientOptions(schema='info_agg'))
    return create_client(supabase_url, supabase_key)


def _record(kind: str, key: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    return {
        'kind': kind,
        'key': key,
        'payload': payload,
        'fetched_at': datetime.now(timezone.utc).isoformat(),
    }


def upsert_misc(
    supabase: Client, records: List[Dict[str, Any]], errors: Optional[List[str]] = None
) -> int:
    """Upsert misc_content rows, keyed on (kind, key)."""
    if not records:
        return 0
    return chunked_upsert(
        supabase, 'misc_content', records, on_conflict='kind,key', errors=errors,
    )


def _weather_payload(raw: Dict[str, Any]) -> Dict[str, Any]:
    """Trim Visual Crossing's timeline to what the card renders."""
    current = raw.get('currentConditions') or {}
    days = raw.get('days') or []

    return {
        'resolved_address': raw.get('resolvedAddress'),
        'timezone': raw.get('timezone'),
        'latitude': raw.get('latitude'),
        'longitude': raw.get('longitude'),
        'current': {
            'temp': current.get('temp'),
            'feelslike': current.get('feelslike'),
            'humidity': current.get('humidity'),
            'windspeed': current.get('windspeed'),
            'conditions': current.get('conditions'),
            'icon': current.get('icon'),
            'sunrise': current.get('sunrise'),
            'sunset': current.get('sunset'),
        },
        'forecast': [
            {
                'date': d.get('datetime'),
                'tempmax': d.get('tempmax'),
                'tempmin': d.get('tempmin'),
                'conditions': d.get('conditions'),
                'icon': d.get('icon'),
                'precipprob': d.get('precipprob'),
            }
            for d in days[:FORECAST_DAYS]
        ],
    }


def _prune_extra_keys(supabase: Client, kind: str, keep: List[str]) -> None:
    """Delete rows of `kind` whose key is not in `keep`.

    The multi-row kinds are stored under index keys ('0', '1', ...). If the
    count shrinks — or a kind used to be a singleton at key '' — the leftovers
    would linger forever and the page would render stale extras.
    """
    try:
        q = supabase.table('misc_content').delete().eq('kind', kind)
        if keep:
            q = q.not_.in_('key', keep)
        q.execute()
    except Exception as e:
        print(f"Could not prune stale '{kind}' rows: {e}")


def _kind_is_current(supabase: Client, kind: str, now: datetime) -> bool:
    """True when rows of `kind` were already written today (UTC).

    Wikipedia and the useless facts pull a *random* item per call, so every run
    replaced yesterday's picks with new ones — the cards churned each time the
    ETL fired instead of being the day's selection. They are refreshed once a
    calendar day now, like the country. Any read failure returns False so the
    fetch still happens; a duplicate is cheaper than an empty card.
    """
    try:
        res = (
            supabase.table('misc_content')
            .select('fetched_at')
            .eq('kind', kind)
            .order('fetched_at', desc=True)
            .limit(1)
            .execute()
        )
        rows = res.data or []
        if not rows:
            return False
        fetched = datetime.fromisoformat(str(rows[0]['fetched_at']).replace('Z', '+00:00'))
        return fetched.astimezone(timezone.utc).date() == now.date()
    except Exception:
        return False


def _ensure_country_ranks(
    supabase: Client, stats: Dict[str, Any]
) -> Optional[Dict[str, Any]]:
    """Return {population: {cca2: rank}, area: {...}, total: int}, refreshing
    it at most every RANKS_MAX_AGE_DAYS.

    Ranking needs every country, which costs 3 paginated requests against a
    budget measured per MONTH. Population and area rankings do not move on a
    daily timescale, so this is cached and refreshed monthly — about 3
    requests a month rather than 90. When the refresh fails, the last stored
    ranks stay in use and the next run tries again.
    """
    stored: Optional[Dict[str, Any]] = None
    try:
        res = (
            supabase.table('misc_content')
            .select('payload, fetched_at')
            .eq('kind', 'country')
            .eq('key', RANKS_KEY)
            .limit(1)
            .execute()
        )
        rows = res.data or []
        if rows:
            fetched = datetime.fromisoformat(
                str(rows[0]['fetched_at']).replace('Z', '+00:00')
            )
            age = datetime.now(timezone.utc) - fetched.astimezone(timezone.utc)
            payload = rows[0].get('payload') or {}
            if payload.get('population'):
                if age.days < RANKS_MAX_AGE_DAYS:
                    return payload
                stored = payload
    except Exception as e:
        print(f"Could not read country ranks: {e}")

    everyone = fetch_all_countries()
    if not everyone and stored:
        stats['notes'].append('Country ranks not refreshed — last stored ranks kept')
        return stored
    if not everyone:
        stats['notes'].append('Country ranks unavailable — ranks omitted')
        return None

    def _rank_by(field: str) -> Dict[str, int]:
        ranked = sorted(
            (c for c in everyone if c.get(field) and c.get('cca2')),
            key=lambda c: c[field],
            reverse=True,
        )
        return {c['cca2']: i + 1 for i, c in enumerate(ranked)}

    payload = {
        'population': _rank_by('population'),
        'area': _rank_by('area_km2'),
        'total': len(everyone),
        'computed_at': datetime.now(timezone.utc).isoformat(),
    }
    try:
        upsert_misc(supabase, [_record('country', RANKS_KEY, payload)])
    except Exception as e:
        print(f"Could not store country ranks: {e}")
    return payload


def _country_is_current(supabase: Client, code: str, now: datetime) -> bool:
    """True when the stored country row is already today's rotation pick.

    Best-effort: any read failure returns False so the fetch still happens —
    a stale card is worse than one extra request against a monthly budget
    that a daily run uses 3% of.
    """
    try:
        res = (
            supabase.table('misc_content')
            .select('payload, fetched_at')
            .eq('kind', 'country')
            .eq('key', '')
            .limit(1)
            .execute()
        )
        rows = res.data or []
        if not rows:
            return False
        row = rows[0]
        if (row.get('payload') or {}).get('cca2') != code:
            return False
        fetched = datetime.fromisoformat(str(row['fetched_at']).replace('Z', '+00:00'))
        return fetched.astimezone(timezone.utc).date() == now.date()
    except Exception:
        return False


def sync_misc_data(supabase: Client) -> Dict[str, Any]:
    """
    Fetch and upsert all six misc feeds.

    Each source is wrapped independently: a missing key is a config gap
    (recorded as a note, not an error) and a dead upstream costs one card.
    """
    stats: Dict[str, Any] = {
        'weather_upserted': 0,
        'holidays_upserted': 0,
        'wikipedia_upserted': 0,
        'countries_upserted': 0,
        'words_upserted': 0,
        'facts_upserted': 0,
        'onthisday_upserted': 0,
        'errors': [],
        'notes': [],
    }
    records: List[Dict[str, Any]] = []

    # ── Weather ──────────────────────────────────────────────
    if not get_weather_api_key():
        stats['notes'].append('WEATHER_API_KEY not set — weather skipped')
    else:
        for location in WEATHER_LOCATIONS:
            try:
                today = et_today()
                raw = fetch_weather_timeline(
                    location,
                    start_date=today.isoformat(),
                    # Inclusive range, so N-1 gets N days back. Without an
                    # explicit end_date the API returns today alone and the
                    # forecast strip renders a single column.
                    end_date=(today + timedelta(days=FORECAST_DAYS - 1)).isoformat(),
                )
                if not raw:
                    stats['errors'].append(f'Weather fetch returned nothing for {location}')
                    continue
                records.append(_record('weather', location, _weather_payload(raw)))
                stats['weather_upserted'] += 1
            except Exception as e:
                stats['errors'].append(f'Error fetching weather for {location}: {e}')

    # ── Holidays ─────────────────────────────────────────────
    if not get_calendar_api_key():
        stats['notes'].append('CALENDAR_API_KEY not set — holidays skipped')
    else:
        try:
            upcoming = fetch_upcoming_holidays(HOLIDAY_COUNTRY, limit=8, today=et_today())
            if upcoming:
                records.append(_record('holiday', HOLIDAY_COUNTRY, {'holidays': upcoming}))
                stats['holidays_upserted'] = 1
            else:
                stats['errors'].append('Holidays fetch returned nothing')
        except Exception as e:
            stats['errors'].append(f'Error fetching holidays: {e}')

    # ── Wikipedia — several random articles per day ───────────
    now_utc = datetime.now(timezone.utc)
    wiki_keys: List[str] = []
    seen_titles: set = set()
    if _kind_is_current(supabase, 'wikipedia', now_utc):
        stats['notes'].append("Wikipedia already picked today — kept the day's articles")
    else:
        for _ in range(WIKI_COUNT):
            try:
                page = fetch_random_wikipedia_summary()
                # /page/random can repeat; a duplicate would render as two
                # identical cards, so skip it rather than storing it.
                if not page or page.get('title') in seen_titles:
                    continue
                seen_titles.add(page.get('title'))
                key = str(len(wiki_keys))
                records.append(_record('wikipedia', key, page))
                wiki_keys.append(key)
            except Exception as e:
                stats['errors'].append(f'Error fetching Wikipedia summary: {e}')
        stats['wikipedia_upserted'] = len(wiki_keys)
        if not wiki_keys:
            stats['errors'].append('Wikipedia fetch returned nothing')

    # ── Wikipedia — on this day ──────────────────────────────
    try:
        today = et_today()
        events = fetch_on_this_day(month=today.month, day=today.day, limit=ONTHISDAY_COUNT)
        if events:
            records.append(_record('onthisday', '', {'events': events}))
            stats['onthisday_upserted'] = 1
        else:
            stats['errors'].append('On This Day fetch returned nothing')
    except Exception as e:
        stats['errors'].append(f'Error fetching On This Day: {e}')

    # ── Country of the day ───────────────────────────────────
    #
    # REST Countries' free tier is 1,000 requests per MONTH, not per day, so
    # this is the one source here that cannot be re-fetched casually. The daily
    # run is ~30/month, but the daily workflow is also manually dispatchable
    # from /dashboard, and every re-run would spend another request for a card
    # that only changes once a day. So: skip if today's country is already
    # stored. Capped at 1 request/day no matter how often the run fires.
    if not get_countries_api_key():
        stats['notes'].append('COUNTRIES_API_KEY not set — country skipped')
    else:
        try:
            now = datetime.now(timezone.utc)
            code = COUNTRY_ROTATION[now.toordinal() % len(COUNTRY_ROTATION)]
            if _country_is_current(supabase, code, now):
                stats['notes'].append(
                    f'Country {code} already fetched today — skipped (1,000 req/month cap)'
                )
            else:
                country = fetch_country_by_code(code)
                if country:
                    ranks = _ensure_country_ranks(supabase, stats)
                    if ranks:
                        country['population_rank'] = (ranks.get('population') or {}).get(country['cca2'])
                        country['area_rank'] = (ranks.get('area') or {}).get(country['cca2'])
                        country['ranked_of'] = ranks.get('total')
                    # Single key: the card shows one country a day, so a new row
                    # per country would grow forever for no reader.
                    records.append(_record('country', '', country))
                    stats['countries_upserted'] = 1
                else:
                    stats['errors'].append(f'Country fetch returned nothing for {code}')
        except Exception as e:
            stats['errors'].append(f'Error fetching country: {e}')

    # ── Word of the day ──────────────────────────────────────
    try:
        words = fetch_merriam_webster_wotd(limit=1)
        if words:
            records.append(_record('word', '', words[0]))
            stats['words_upserted'] = 1
        else:
            stats['errors'].append('Word of the day fetch returned nothing')
    except Exception as e:
        stats['errors'].append(f'Error fetching word of the day: {e}')

    # ── Useless facts — several per day ──────────────────────
    fact_keys: List[str] = []
    seen_facts: set = set()
    if _kind_is_current(supabase, 'fact', now_utc):
        stats['notes'].append("Facts already picked today — kept the day's facts")
    else:
        for _ in range(FACT_COUNT):
            try:
                fact = fetch_useless_fact()
                if not fact or fact.get('text') in seen_facts:
                    continue
                seen_facts.add(fact.get('text'))
                key = str(len(fact_keys))
                records.append(_record('fact', key, fact))
                fact_keys.append(key)
            except Exception as e:
                stats['errors'].append(f'Error fetching useless fact: {e}')
        stats['facts_upserted'] = len(fact_keys)
        if not fact_keys:
            stats['errors'].append('Useless fact fetch returned nothing')

    if records:
        upsert_misc(supabase, records, errors=stats['errors'])
        if wiki_keys:
            _prune_extra_keys(supabase, 'wikipedia', wiki_keys)
        if fact_keys:
            _prune_extra_keys(supabase, 'fact', fact_keys)

    return stats


if __name__ == "__main__":
    print("=" * 60)
    print("Syncing misc data to database...")
    print("=" * 60)

    client = get_supabase_client()
    result = sync_misc_data(client)
    for k, v in result.items():
        print(f"  {k}: {v}")
