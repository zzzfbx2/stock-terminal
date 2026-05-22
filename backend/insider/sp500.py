"""S&P 500 tickers grouped by GICS sector."""

SP500_SECTORS: dict[str, list[str]] = {
    "Energy": [
        "XOM", "CVX", "COP", "EOG", "SLB", "MPC", "PXD", "PSX", "VLO", "OXY",
        "HES", "HAL", "DVN", "FANG", "BKR", "KMI", "WMB", "OKE", "CTRA", "EQT",
        "TRGP", "MRO", "APA",
    ],
    "Communication Services": [
        "META", "GOOGL", "GOOG", "NFLX", "DIS", "CMCSA", "T", "VZ", "TMUS",
        "CHTR", "EA", "TTWO", "WBD", "PARA", "OMC", "IPG", "LYV", "MTCH",
        "FOXA", "FOX", "NWS", "NWSA",
    ],
    "Consumer Discretionary": [
        "AMZN", "TSLA", "HD", "MCD", "NKE", "LOW", "SBUX", "TJX", "BKNG",
        "ABNB", "CMG", "ORLY", "MAR", "AZO", "ROST", "HLT", "DHI", "GM",
        "F", "LEN", "PHM", "GPC", "EBAY", "ETSY", "DKNG", "WYNN", "MGM",
        "CCL", "RCL", "NCLH", "LVS", "DRI", "YUM", "POOL",
    ],
    "Consumer Staples": [
        "PG", "KO", "PEP", "COST", "WMT", "PM", "MO", "CL", "MDLZ",
        "EL", "KMB", "GIS", "KHC", "SYY", "HSY", "STZ", "ADM", "MKC",
        "K", "CPB", "SJM", "CAG", "HRL", "TSN", "BG", "TAP", "CLX",
        "CHD", "WBA", "KR",
    ],
    "Financials": [
        "BRK.B", "JPM", "V", "MA", "BAC", "WFC", "GS", "MS", "SPGI",
        "BLK", "SCHW", "C", "AXP", "CB", "MMC", "PGR", "AON", "ICE",
        "CME", "MCO", "MET", "AIG", "PRU", "TRV", "AFL", "ALL", "AJG",
        "MSCI", "FIS", "COIN", "HOOD", "USB", "PNC", "TFC", "BK", "STT",
        "COF", "DFS", "FI", "SYF", "FITB", "HBAN", "CFG", "RF", "KEY",
    ],
    "Health Care": [
        "UNH", "JNJ", "LLY", "PFE", "ABBV", "MRK", "TMO", "ABT", "DHR",
        "BMY", "AMGN", "MDT", "ISRG", "ELV", "GILD", "CI", "CVS", "SYK",
        "VRTX", "REGN", "BDX", "ZTS", "BSX", "HUM", "DXCM", "IDXX",
        "IQV", "A", "MRNA", "EW", "BAX", "BIIB", "ILMN", "MTD",
        "WAT", "HOLX", "ALGN", "MOH", "CNC",
    ],
    "Industrials": [
        "GE", "CAT", "HON", "UNP", "UPS", "RTX", "BA", "DE", "LMT",
        "MMM", "ADP", "GD", "NOC", "CSX", "ITW", "NSC", "WM", "EMR",
        "FDX", "ETN", "PH", "TDG", "CARR", "CTAS", "PCAR", "ROK",
        "FAST", "OTIS", "AME", "LHX", "VRSK", "IR", "DOV", "TXT",
        "SWK", "GWW", "CPRT", "RSG", "WAB", "XYL", "HWM",
    ],
    "Information Technology": [
        "AAPL", "MSFT", "NVDA", "AVGO", "AMD", "CRM", "ADBE", "ORCL",
        "CSCO", "ACN", "INTC", "IBM", "TXN", "QCOM", "INTU", "AMAT",
        "NOW", "MU", "LRCX", "ADI", "SNPS", "CDNS", "KLAC", "MCHP",
        "NXPI", "FTNT", "PANW", "ANSS", "KEYS", "ON", "MPWR", "HPQ",
        "HPE", "WDC", "STX", "CTSH", "IT", "FSLR", "ENPH", "GLW",
        "ZBRA", "TRMB", "JNPR", "SWKS", "QRVO",
    ],
    "Materials": [
        "LIN", "APD", "SHW", "ECL", "FCX", "NUE", "NEM", "VMC",
        "MLM", "DOW", "DD", "PPG", "CE", "ALB", "EMN", "FMC",
        "CF", "MOS", "IFF", "CTVA", "PKG", "IP", "WRK", "SEE",
        "AVY", "BALL",
    ],
    "Real Estate": [
        "PLD", "AMT", "CCI", "EQIX", "PSA", "SPG", "O", "WELL",
        "DLR", "VICI", "SBAC", "AVB", "EQR", "ARE", "MAA", "UDR",
        "VTR", "ESS", "PEAK", "BXP", "REG", "KIM", "FRT", "CPT",
        "HST", "IRM",
    ],
    "Utilities": [
        "NEE", "DUK", "SO", "D", "AEP", "SRE", "EXC", "XEL",
        "ED", "WEC", "ES", "AWK", "AEE", "DTE", "PPL", "FE",
        "CMS", "CNP", "CEG", "EIX", "ETR", "EVRG", "ATO", "NI",
        "PNW", "LNT", "NRG", "VST",
    ],
}

# Flat list for quick lookups
SP500_TICKERS: set[str] = set()
TICKER_TO_SECTOR: dict[str, str] = {}

for _sector, _tickers in SP500_SECTORS.items():
    for _t in _tickers:
        SP500_TICKERS.add(_t)
        TICKER_TO_SECTOR[_t] = _sector

SECTORS = list(SP500_SECTORS.keys())

# Priority tickers to fetch first (popular stocks with known insider activity)
PRIORITY_TICKERS = [
    "AAPL", "MSFT", "GOOGL", "AMZN", "TSLA", "NVDA", "META", "JPM",
    "OXY", "COIN", "ET", "XOM", "CVX", "COP", "EOG", "DVN", "FANG",
    "LLY", "JNJ", "PFE", "BAC", "GS", "WFC", "HD", "DIS", "NFLX",
    "CAT", "BA", "LMT", "GM", "F", "INTC", "AMD", "CRM", "ORCL",
    "KO", "PEP", "WMT", "COST", "MCD", "SBUX", "NKE", "SPG",
    "LUV", "VST", "MPC", "PSX", "VLO", "KMI", "WMB", "OKE",
]
