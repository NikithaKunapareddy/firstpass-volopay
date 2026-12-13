import re
from decimal import Decimal, ROUND_HALF_UP

GSTIN_REGEX = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")
TWO_PLACES = Decimal("0.01")
FOUR_PLACES = Decimal("0.0001")


def normalize_identifier(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"\s+", "", value.strip().upper())


def normalize_text(value: str | None) -> str:
    if not value:
        return ""
    return " ".join(value.strip().lower().split())


def money(value: Decimal | int | float | str) -> Decimal:
    return Decimal(str(value)).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def qty_dec(value: Decimal | int | float | str) -> Decimal:
    return Decimal(str(value)).quantize(FOUR_PLACES, rounding=ROUND_HALF_UP)


def is_valid_gstin(gstin: str | None) -> bool:
    if not gstin:
        return False
    return bool(GSTIN_REGEX.match(gstin.strip().upper()))


def format_inr(amount: Decimal, currency: str = "INR") -> str:
    return f"{currency} {money(amount):,.2f}"
