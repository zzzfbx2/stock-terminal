"""SEC EDGAR Form 4 fetcher and parser."""

import asyncio
import logging
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime

import httpx

logger = logging.getLogger("insider.edgar")

SEC_BASE = "https://data.sec.gov"
SEC_ARCHIVES = "https://www.sec.gov/Archives/edgar/data"
SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json"
HEADERS = {
    "User-Agent": "StockTerminal research@stockterminal.dev",
    "Accept-Encoding": "gzip, deflate",
}
# SEC rate limit: 10 req/sec — we conservatively stay at 5/sec
MAX_CONCURRENT = 3
REQ_GAP = 0.25  # 250ms between requests


@dataclass
class Form4Transaction:
    """A single insider purchase from a Form 4 filing."""
    ticker: str
    company_name: str
    cik: str
    insider_name: str
    insider_title: str
    filing_date: str
    transaction_date: str
    shares: float
    price_per_share: float
    total_value: float
    filing_url: str
    sector: str = ""


def _strip_xslt_prefix(doc: str) -> str:
    """Strip XSLT rendering prefix from primary document path.

    SEC uses prefixes like 'xslF345X05/' to trigger server-side XSLT
    rendering. Stripping it gives us the raw XML document.
    """
    if "/" in doc:
        parts = doc.split("/")
        if parts[0].startswith("xsl"):
            return "/".join(parts[1:])
    return doc


class EdgarClient:
    """Async client for SEC EDGAR API."""

    def __init__(self):
        self._http = httpx.AsyncClient(
            headers=HEADERS,
            timeout=30.0,
            follow_redirects=True,
        )
        self._cik_map: dict[str, str] = {}  # ticker -> padded CIK
        self._semaphore = asyncio.Semaphore(MAX_CONCURRENT)
        self._lock = asyncio.Lock()
        self._last_request = 0.0

    async def _throttled_get(self, url: str) -> httpx.Response | None:
        """Rate-limited GET request with retry."""
        async with self._semaphore:
            async with self._lock:
                now = asyncio.get_event_loop().time()
                wait = self._last_request + REQ_GAP - now
                if wait > 0:
                    await asyncio.sleep(wait)
                self._last_request = asyncio.get_event_loop().time()

            for attempt in range(3):
                try:
                    resp = await self._http.get(url)
                    if resp.status_code == 200:
                        return resp
                    if resp.status_code == 429:
                        wait_time = 10 * (attempt + 1)
                        logger.warning("Rate limited, waiting %ds...", wait_time)
                        await asyncio.sleep(wait_time)
                        continue
                    logger.warning("HTTP %d for %s", resp.status_code, url)
                    return None
                except Exception as e:
                    logger.error("Request failed for %s: %s", url, e)
                    if attempt < 2:
                        await asyncio.sleep(2)
            return None

    async def load_cik_map(self) -> dict[str, str]:
        """Fetch ticker -> CIK mapping from SEC."""
        if self._cik_map:
            return self._cik_map

        resp = await self._throttled_get(SEC_TICKERS_URL)
        if not resp:
            logger.error("Failed to fetch CIK map from SEC")
            return {}

        data = resp.json()
        for _key, entry in data.items():
            ticker = entry.get("ticker", "").upper()
            cik = str(entry.get("cik_str", ""))
            if ticker and cik:
                self._cik_map[ticker] = cik.zfill(10)

        logger.info("Loaded %d ticker-CIK mappings", len(self._cik_map))
        return self._cik_map

    def get_cik(self, ticker: str) -> str | None:
        """Get padded CIK for a ticker."""
        return self._cik_map.get(ticker.upper())

    async def fetch_form4_filings(
        self, ticker: str, cik: str, lookback_years: int = 5
    ) -> list[dict]:
        """Fetch Form 4 filing metadata for a company."""
        url = f"{SEC_BASE}/submissions/CIK{cik}.json"
        resp = await self._throttled_get(url)
        if not resp:
            return []

        data = resp.json()
        company_name = data.get("name", ticker)
        recent = data.get("filings", {}).get("recent", {})

        forms = recent.get("form", [])
        filing_dates = recent.get("filingDate", [])
        accessions = recent.get("accessionNumber", [])
        primary_docs = recent.get("primaryDocument", [])

        cutoff = datetime.now().year - lookback_years
        filings = []

        for i, form in enumerate(forms):
            if form not in ("4", "4/A"):
                continue
            fdate = filing_dates[i] if i < len(filing_dates) else ""
            if fdate and int(fdate[:4]) < cutoff:
                continue

            acc = accessions[i] if i < len(accessions) else ""
            doc = primary_docs[i] if i < len(primary_docs) else ""
            acc_clean = acc.replace("-", "")
            # Strip XSLT prefix to get raw XML
            raw_doc = _strip_xslt_prefix(doc)
            filing_url = f"{SEC_ARCHIVES}/{cik.lstrip('0')}/{acc_clean}/{raw_doc}"

            filings.append({
                "ticker": ticker,
                "company_name": company_name,
                "cik": cik,
                "filing_date": fdate,
                "filing_url": filing_url,
                "accession": acc,
            })

        # Also fetch older filings from additional files
        extra_files = data.get("filings", {}).get("files", [])
        for ef in extra_files:
            fname = ef.get("name", "")
            filing_from = ef.get("filingFrom", "")
            if filing_from and int(filing_from[:4]) < cutoff:
                continue
            extra_url = f"{SEC_BASE}/submissions/{fname}"
            extra_resp = await self._throttled_get(extra_url)
            if not extra_resp:
                continue
            edata = extra_resp.json()
            eforms = edata.get("form", [])
            edates = edata.get("filingDate", [])
            eaccs = edata.get("accessionNumber", [])
            edocs = edata.get("primaryDocument", [])

            for j, eform in enumerate(eforms):
                if eform not in ("4", "4/A"):
                    continue
                efdate = edates[j] if j < len(edates) else ""
                if efdate and int(efdate[:4]) < cutoff:
                    continue
                eacc = eaccs[j] if j < len(eaccs) else ""
                edoc = edocs[j] if j < len(edocs) else ""
                eacc_clean = eacc.replace("-", "")
                raw_edoc = _strip_xslt_prefix(edoc)
                efurl = f"{SEC_ARCHIVES}/{cik.lstrip('0')}/{eacc_clean}/{raw_edoc}"
                filings.append({
                    "ticker": ticker,
                    "company_name": company_name,
                    "cik": cik,
                    "filing_date": efdate,
                    "filing_url": efurl,
                    "accession": eacc,
                })

        logger.info("%s: found %d Form 4 filings", ticker, len(filings))
        return filings

    async def parse_form4_xml(self, filing: dict) -> list[Form4Transaction]:
        """Fetch and parse a Form 4 XML for purchase transactions."""
        url = filing["filing_url"]
        resp = await self._throttled_get(url)
        if not resp:
            return []

        content = resp.text
        # Check if we got HTML instead of XML (rate limit page or XSLT)
        if content.strip().startswith("<!DOCTYPE") or content.strip().startswith("<html"):
            logger.debug("Got HTML instead of XML for %s", url)
            return []

        try:
            root = ET.fromstring(content)
        except ET.ParseError as e:
            logger.debug("XML parse error for %s: %s", url, e)
            return []

        # Extract issuer info
        issuer = root.find(".//issuer")
        ticker = filing["ticker"]
        if issuer is not None:
            sym = issuer.findtext("issuerTradingSymbol", "").strip().upper()
            if sym:
                ticker = sym

        # Extract reporting owner
        owner = root.find(".//reportingOwner")
        insider_name = ""
        insider_title = ""
        if owner is not None:
            owner_id = owner.find("reportingOwnerId")
            if owner_id is not None:
                insider_name = owner_id.findtext("rptOwnerName", "").strip()
            rel = owner.find("reportingOwnerRelationship")
            if rel is not None:
                insider_title = rel.findtext("officerTitle", "").strip()
                if not insider_title:
                    if rel.findtext("isDirector", "") == "1":
                        insider_title = "Director"
                    elif rel.findtext("isTenPercentOwner", "") == "1":
                        insider_title = "10% Owner"

        purchases: list[Form4Transaction] = []
        # Parse non-derivative transactions
        for txn in root.findall(".//nonDerivativeTransaction"):
            coding = txn.find("transactionCoding")
            if coding is None:
                continue

            code = coding.findtext("transactionCode", "")
            if code != "P":  # Only purchases
                continue

            amounts = txn.find("transactionAmounts")
            if amounts is None:
                continue

            acquired = amounts.findtext(
                "transactionAcquiredDisposedCode/value", "A"
            )
            if acquired != "A":
                continue

            shares_text = amounts.findtext("transactionShares/value", "0")
            price_text = amounts.findtext("transactionPricePerShare/value", "0")

            try:
                shares = float(shares_text) if shares_text else 0
                price = float(price_text) if price_text else 0
            except (ValueError, TypeError):
                continue

            if shares <= 0 or price <= 0:
                continue

            txn_date_el = txn.find("transactionDate")
            txn_date = ""
            if txn_date_el is not None:
                txn_date = txn_date_el.findtext("value", filing["filing_date"])

            purchases.append(Form4Transaction(
                ticker=ticker,
                company_name=filing["company_name"],
                cik=filing["cik"],
                insider_name=insider_name,
                insider_title=insider_title,
                filing_date=filing["filing_date"],
                transaction_date=txn_date or filing["filing_date"],
                shares=shares,
                price_per_share=price,
                total_value=round(shares * price, 2),
                filing_url=filing["filing_url"],
            ))

        return purchases

    async def close(self):
        await self._http.aclose()


# Singleton
edgar_client = EdgarClient()
