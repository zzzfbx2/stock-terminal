'use client';
import { useState, useEffect } from 'react';
import { api, type NewsItem } from '@/lib/api';
import GlowCard from '@/components/ui/GlowCard';

interface NewsPanelProps {
  ticker?: string;
}

export default function NewsPanel({ ticker }: NewsPanelProps) {
  const [news, setNews] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchNews = async () => {
      try {
        const data = await api.getNews(ticker);
        setNews(Array.isArray(data) ? data : []);
      } catch (e) {
        console.error('News error:', e);
      } finally {
        setLoading(false);
      }
    };
    fetchNews();
    const interval = setInterval(fetchNews, 60_000);
    return () => clearInterval(interval);
  }, [ticker]);

  const timeAgo = (utc: string) => {
    const diff = Date.now() - new Date(utc).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h`;
    return `${Math.floor(hours / 24)}d`;
  };

  return (
    <GlowCard className="h-full overflow-hidden" noPadding>
      <div className="px-3 py-2 border-b border-[var(--border-dim)]">
        <h3 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
          {ticker ? `${ticker} News` : 'Market News'}
        </h3>
      </div>
      <div className="overflow-y-auto h-[calc(100%-36px)]">
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <div className="w-4 h-4 border-2 border-[#4d7cff] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : news.length === 0 ? (
          <div className="text-center py-8 text-xs text-[var(--text-muted)]">No news available</div>
        ) : (
          news.slice(0, 15).map((item, i) => (
            <a
              key={item.id || i}
              href={item.article_url}
              target="_blank"
              rel="noopener noreferrer"
              className="block px-3 py-2.5 border-b border-[#1e1e2e10] hover:bg-[var(--hover-overlay)] transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-[var(--text-primary)] leading-snug line-clamp-2">{item.title}</p>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-[10px] text-[var(--text-muted)]">{item.publisher}</span>
                    <span className="text-[10px] text-[var(--text-muted)]">{timeAgo(item.published_utc)}</span>
                    {item.tickers?.slice(0, 3).map((t) => (
                      <span key={t} className="text-[10px] font-mono text-[#4d7cff]">${t}</span>
                    ))}
                  </div>
                </div>
              </div>
            </a>
          ))
        )}
      </div>
    </GlowCard>
  );
}
