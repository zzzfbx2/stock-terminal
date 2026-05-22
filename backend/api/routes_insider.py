"""Insider Alpha terminal API routes."""

from fastapi import APIRouter, Query

from insider import store
from insider.sp500 import SECTORS

router = APIRouter(prefix="/api/insider", tags=["insider"])


@router.get("/leaderboard")
async def get_leaderboard(
    sector: str = Query(None, description="Filter by sector"),
    limit: int = Query(50, ge=1, le=200),
):
    data = await store.get_leaderboard(sector=sector, limit=limit)
    return {"results": data, "sectors": SECTORS}


@router.get("/feed")
async def get_feed(
    limit: int = Query(50, ge=1, le=200),
    ticker: str = Query(None),
):
    data = await store.get_recent_purchases(limit=limit, ticker=ticker)
    return {"results": data}


@router.get("/clusters")
async def get_clusters(
    days: int = Query(14, ge=1, le=90),
    min_insiders: int = Query(2, ge=2),
):
    data = await store.get_cluster_buys(days=days, min_insiders=min_insiders)
    return {"results": data}


@router.get("/conviction")
async def get_top_conviction(
    limit: int = Query(20, ge=1, le=100),
):
    data = await store.get_top_conviction(limit=limit)
    return {"results": data}


@router.get("/sectors")
async def get_sector_stats():
    data = await store.get_sector_stats()
    return {"results": data}


@router.get("/stats")
async def get_overall_stats():
    data = await store.get_overall_stats()
    return data


@router.get("/ticker/{ticker}")
async def get_ticker_purchases(ticker: str):
    purchases = await store.get_purchases_for_ticker(ticker.upper())
    return {"results": purchases, "ticker": ticker.upper()}
