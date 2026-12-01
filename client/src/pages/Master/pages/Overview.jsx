import { useOutletContext } from 'react-router-dom';
import { formatINR } from '../../../utils/formatCurrency';
import { useApi } from '../masterApi';
import { CopyLink } from '../parts';

export default function Overview() {
  const { profile } = useOutletContext();
  const { data, error, loading } = useApi('/stats');
  const stats = data?.stats;

  const cards = stats && [
    { label: 'Traders', value: Number(stats.users || 0).toLocaleString('en-IN') },
    { label: 'Challenges bought', value: Number(stats.challengesBought || 0).toLocaleString('en-IN') },
    { label: 'Total earned', value: formatINR(stats.totalEarned) },
    { label: 'Earned this month', value: formatINR(stats.earnedThisMonth) },
  ];

  return (
    <>
      <section className="mp-card">
        <h2 className="mp-h2">Your sign-up link</h2>
        <p className="mp-muted mp-note">
          Anyone who signs up through this link joins you. You earn {profile.challengeSharePercent ?? 0}% of
          every challenge they buy.
          {profile.masterName && <> Your Master is {profile.masterName}.</>}
        </p>
        <CopyLink link={profile.referralLink} label="Your sign-up link" />
      </section>

      {error && <p className="mp-error" role="alert">{error}</p>}
      {loading && <p className="mp-muted">Loading…</p>}

      {cards && (
        <div className="mp-stats">
          {cards.map((c) => (
            <div key={c.label} className="mp-card mp-stat">
              <div className="mp-stat-label">{c.label}</div>
              <div className="mp-stat-value">{c.value}</div>
            </div>
          ))}
        </div>
      )}

      {stats && !stats.users && (
        <p className="mp-empty">No traders yet. Share your link to get started.</p>
      )}
    </>
  );
}
