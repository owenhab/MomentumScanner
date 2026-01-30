# Small Cap Momentum Scanner

Real-time streaming scanner for small cap momentum stocks with a modular architecture.

## Scanners

### Momentum Scanner
Finds stocks with:
- Gap ≥20% from previous close
- Relative volume ≥5x average
- Float ≤10M shares
- Price $0.50 - $15.00

### Rapid Mover Scanner
Finds stocks moving ≥7% in 2 minutes (ignores gap/volume):

## Database Commands

| Command | Time | Frequency |
|---------|------|-----------|
| `python build_float_database.py` | 30-60 min | Weekly |
| `python build_float_database.py refresh` | ~30 sec | Daily |

## Scanner Criteria

Edit `core/config.py` to change:

```python
# Price filters
MIN_PRICE = 0.50
MAX_PRICE = 15.00
MAX_FLOAT = 10_000_000

# Momentum scanner
MIN_GAP_PERCENT = 20.0
MIN_RELATIVE_VOLUME = 5.0

# Rapid mover scanner
MIN_2MIN_CHANGE = 10.0
```

## Color Legend (Terminal)

| Indicator | Time on List |
|-----------|--------------|
| 🔥 | < 1 minute |
| 🔴 | 1-3 minutes |
| 🟠 | 3-5 minutes |
| 🟡 | 5-10 minutes |
| ⚪ | 10-20 minutes |
| 🔵 | 20-30 minutes |
| ❄️ | > 30 minutes |

## API Keys

- **Tradier** (required): https://dash.tradier.com/settings/api
- **Finnhub** (optional): https://finnhub.io/register
