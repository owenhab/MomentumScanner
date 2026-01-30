"""
Terminal colors and heat indicators for dashboard display.
"""


class Colors:
    """ANSI color codes for terminal output."""
    
    # Time-based gradient (hot to cold)
    HOT_RED = "\033[91m"       # < 1 min (bright red)
    RED = "\033[31m"           # 1-3 min
    ORANGE = "\033[33m"        # 3-5 min (yellow/orange)
    YELLOW = "\033[93m"        # 5-10 min
    WHITE = "\033[97m"         # 10-20 min
    LIGHT_BLUE = "\033[96m"    # 20-30 min
    BLUE = "\033[94m"          # 30-60 min
    COLD_BLUE = "\033[34m"     # > 60 min (dark blue)
    
    # Status colors
    GREEN = "\033[92m"
    GRAY = "\033[90m"
    
    # Formatting
    BOLD = "\033[1m"
    RESET = "\033[0m"
    
    @staticmethod
    def get_time_color(seconds_on_list: int) -> str:
        """Get color based on how long stock has been on the list."""
        if seconds_on_list < 60:
            return Colors.HOT_RED
        elif seconds_on_list < 180:
            return Colors.RED
        elif seconds_on_list < 300:
            return Colors.ORANGE
        elif seconds_on_list < 600:
            return Colors.YELLOW
        elif seconds_on_list < 1200:
            return Colors.WHITE
        elif seconds_on_list < 1800:
            return Colors.LIGHT_BLUE
        elif seconds_on_list < 3600:
            return Colors.BLUE
        else:
            return Colors.COLD_BLUE
    
    @staticmethod
    def get_heat_indicator(seconds_on_list: int) -> str:
        """Get emoji indicator for how hot/cold a stock is."""
        if seconds_on_list < 60:
            return "🔥"
        elif seconds_on_list < 180:
            return "🔴"
        elif seconds_on_list < 300:
            return "🟠"
        elif seconds_on_list < 600:
            return "🟡"
        elif seconds_on_list < 1200:
            return "⚪"
        elif seconds_on_list < 1800:
            return "🔵"
        else:
            return "❄️"


def format_time_on_list(seconds: int) -> str:
    """Format seconds as human-readable time string."""
    if seconds < 60:
        return f"{seconds}s"
    elif seconds < 3600:
        return f"{seconds // 60}m"
    else:
        return f"{seconds // 3600}h{(seconds % 3600) // 60}m"


def format_float(float_shares: int) -> str:
    """Format float shares as human-readable string."""
    if float_shares >= 1_000_000:
        return f"{float_shares / 1_000_000:.1f}M"
    else:
        return f"{float_shares / 1_000:.0f}K"
