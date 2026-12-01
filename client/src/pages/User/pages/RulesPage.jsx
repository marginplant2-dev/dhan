import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LANGS, T } from './rules-i18n';
import './rules-page.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

/**
 * Trading Rules, read from the admin's own published challenges.
 *
 * Rendered twice: inside the app at /app/rules, and on the public site at
 * /trading-rules (`site` prop), where the prerenderer bakes the live numbers
 * into the HTML.
 *
 * Every figure comes from /api/prop/challenges, the same payload the plan cards
 * and the engine read, so this page can't drift from what is enforced:
 *   - A rule the challenge leaves unset is not printed. A "—" would invent a
 *     limit, so the row is left out.
 *   - Nothing the API doesn't carry is stated as a number. The two static
 *     facts (3:15 PM square-off, half-fee reset) are cited in rules-i18n.js.
 *
 * Picking an account size turns every percentage into rupees, because "4%" is
 * not what a trader watches: "₹4,000" is.
 */

const STEP_TO_TAB = { 0: 'Instant Funding', 1: '1-Step', 2: '2-Step' };
// Same order as the pricing table: the cheapest route first.
const TAB_ORDER = ['2-Step', '1-Step', 'Instant Funding'];

const t = (key, lang, ...args) => {
  const e = T[key];
  if (!e) return '';
  const v = e[lang] ?? e.en;
  return typeof v === 'function' ? v(...args) : v;
};

const isSet = (v) => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
const pct = (v) => `${Number(v)}%`;
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
/** A percentage of the chosen account size, in rupees. */
const amt = (p, size) => inr((Number(p) / 100) * Number(size));
const sizeLabel = (n) => {
  const v = Number(n);
  if (v >= 10000000) return `₹${v / 10000000} Cr`;
  if (v >= 100000) return `₹${v / 100000} Lakh`;
  return inr(v);
};

/** The "at a glance" table: label / value pairs, unset rules left out. */
function keyRules(c, size, lang) {
  const r = c?.rules || {};
  const f = c?.fundedSettings || {};
  const out = [];
  const add = (k, v) => out.push({ label: t(k, lang), value: v });

  if (isSet(r.profitTargetPhase1Percent)) {
    add(c.stepsCount === 2 ? 'r_target1' : 'r_target',
      `${pct(r.profitTargetPhase1Percent)} = ${amt(r.profitTargetPhase1Percent, size)}`);
  }
  if (isSet(r.profitTargetPhase2Percent)) {
    add('r_target2', `${pct(r.profitTargetPhase2Percent)} = ${amt(r.profitTargetPhase2Percent, size)}`);
  }
  if (isSet(r.profitTargetInstantPercent)) {
    add('r_target', `${pct(r.profitTargetInstantPercent)} = ${amt(r.profitTargetInstantPercent, size)}`);
  }
  if (isSet(r.maxDailyDrawdownPercent)) {
    add('r_daily', `${pct(r.maxDailyDrawdownPercent)} = ${amt(r.maxDailyDrawdownPercent, size)}`);
  }
  if (isSet(r.maxOverallDrawdownPercent)) {
    add('r_overall', `${pct(r.maxOverallDrawdownPercent)} = ${amt(r.maxOverallDrawdownPercent, size)}`);
  }
  if (isSet(r.tradingDaysRequired)) add('r_days', t('days', lang, r.tradingDaysRequired));
  if (isSet(r.minTradesRequired)) add('r_trades', String(r.minTradesRequired));
  if (isSet(r.maxOneDayProfitPercentOfTarget)) add('r_bestDay', pct(r.maxOneDayProfitPercentOfTarget));
  if (isSet(r.consistencyRulePercent)) add('r_consistency', pct(r.consistencyRulePercent));
  if (isSet(r.challengeExpiryDays)) add('r_expiry', t('daysCal', lang, r.challengeExpiryDays));
  if (isSet(f.profitSplitPercent)) add('r_split', pct(f.profitSplitPercent));
  return out;
}

/** How you may trade, as opposed to what you must hit. */
function tradingRules(c, lang) {
  const r = c?.rules || {};
  const out = [];
  const add = (k, v) => out.push({ label: t(k, lang), value: v });
  if (isSet(r.maxLeverage)) add('r_leverage', `${r.maxLeverage}×`);
  if (isSet(r.minLotSize) && isSet(r.maxLotSize)) add('r_lots', `${r.minLotSize} – ${r.maxLotSize}`);
  if (isSet(r.maxTradesPerDay)) add('r_maxPerDay', String(r.maxTradesPerDay));
  if (r.allowWeekendHolding !== undefined) add('r_weekend', t(r.allowWeekendHolding ? 'yes' : 'no', lang));
  if (r.allowNewsTrading !== undefined) add('r_news', t(r.allowNewsTrading ? 'yes' : 'no', lang));
  if (r.stopLossMandatory !== undefined) add('r_sl', t(r.stopLossMandatory ? 'required' : 'optional', lang));
  if (r.takeProfitMandatory !== undefined) add('r_tp', t(r.takeProfitMandatory ? 'required' : 'optional', lang));
  return out;
}

export default function RulesPage({ site = false }) {
  const navigate = useNavigate();
  const [challenges, setChallenges] = useState([]);
  const [tab, setTab] = useState(null);
  const [lang, setLang] = useState('en');
  const [sizeIdx, setSizeIdx] = useState(null);
  const [state, setState] = useState('loading');

  useEffect(() => {
    fetch(`${API_URL}/api/prop/challenges`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.success && Array.isArray(d.challenges)) {
          setChallenges(d.challenges);
          setState(d.challenges.length ? 'ready' : 'empty');
        } else setState('empty');
      })
      .catch(() => setState('empty'));
  }, []);

  const byTab = useMemo(() => {
    const out = {};
    for (const c of challenges) {
      const name = STEP_TO_TAB[c.stepsCount];
      if (name && !out[name]) out[name] = c;
    }
    return out;
  }, [challenges]);

  const available = TAB_ORDER.filter((x) => byTab[x]);
  const active = tab && byTab[tab] ? tab : available[0];
  const current = active ? byTab[active] : null;
  const tiers = current?.tiers || [];

  // Re-pin the size when the programme changes: tier lists differ in length.
  const idx = sizeIdx !== null && tiers[sizeIdx] ? sizeIdx : (tiers.length ? Math.min(2, tiers.length - 1) : 0);
  const size = tiers[idx]?.fundSize || current?.fundSize || 0;

  const r = current?.rules || {};
  const f = current?.fundedSettings || {};
  const kr = current ? keyRules(current, size, lang) : [];
  const tr = current ? tradingRules(current, lang) : [];

  const floor = isSet(r.maxOverallDrawdownPercent)
    ? inr(Number(size) - (Number(r.maxOverallDrawdownPercent) / 100) * Number(size))
    : null;

  const sections = [
    isSet(r.maxDailyDrawdownPercent) && { id: 'three', label: t('s_three', lang) },
    kr.length && { id: 'key', label: t('s_key', lang) },
    (isSet(r.maxDailyDrawdownPercent) || isSet(r.maxOverallDrawdownPercent)) && { id: 'limits', label: t('s_limits', lang) },
    { id: 'obj', label: t('s_obj', lang) },
    { id: 'pass', label: t('s_pass', lang) },
    isSet(f.profitSplitPercent) && { id: 'rewards', label: t('s_rewards', lang) },
    { id: 'other', label: t('s_other', lang) },
    { id: 'faq', label: t('s_faq', lang) },
  ].filter(Boolean);

  const rootClass = site ? 'rp-root rp-site' : 'page-content rp-root';

  if (state === 'loading' || state === 'empty' || !current) {
    return (
      <div className={rootClass}>
        <h1 className="rp-title">{t('title', lang)}</h1>
        <p className="rp-muted">{t(state === 'loading' ? 'loading' : 'empty', lang)}</p>
      </div>
    );
  }

  return (
    <div className={rootClass}>
      <div className="rp-head">
        <div>
          <h1 className="rp-title">{t('title', lang)}</h1>
          <p className="rp-sub">{t('sub', lang)}</p>
        </div>
        <div className="rp-head-right">
          <span className="rp-stamp">{active} · {LANGS.find((l) => l.id === lang)?.label} · {sizeLabel(size)}</span>
          {/* The browser's own print-to-PDF: a correct, searchable file, with
              a print stylesheet smaller than any PDF library. */}
          <button type="button" className="rp-pdf" onClick={() => window.print()}>
            {t('download', lang)}
          </button>
        </div>
      </div>

      <div className="rp-pickers">
        <div className="rp-picker">
          <span className="rp-picker__label">{t('program', lang)}</span>
          <div className="rp-seg">
            {available.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={name === active}
                className={`rp-seg__b${name === active ? ' is-on' : ''}`}
                onClick={() => { setTab(name); setSizeIdx(null); }}
              >{name}</button>
            ))}
          </div>
        </div>

        <div className="rp-picker">
          <span className="rp-picker__label">{t('language', lang)}</span>
          <div className="rp-seg">
            {LANGS.map((l) => (
              <button
                key={l.id}
                type="button"
                lang={l.id}
                aria-pressed={l.id === lang}
                className={`rp-seg__b${l.id === lang ? ' is-on' : ''}`}
                onClick={() => setLang(l.id)}
              >{l.label}</button>
            ))}
          </div>
        </div>

        {tiers.length > 1 && (
          <div className="rp-picker">
            <span className="rp-picker__label">{t('size', lang)}</span>
            <div className="rp-seg">
              {tiers.map((tier, i) => (
                <button
                  key={tier._id || i}
                  type="button"
                  aria-pressed={i === idx}
                  className={`rp-seg__b${i === idx ? ' is-on' : ''}`}
                  onClick={() => setSizeIdx(i)}
                >{sizeLabel(tier.fundSize)}</button>
              ))}
            </div>
          </div>
        )}
      </div>

      <nav className="rp-toc" aria-label={t('onThisPage', lang)}>
        <span className="rp-toc__h">{t('onThisPage', lang)}</span>
        <div className="rp-toc__list">
          {sections.map((s) => (
            <a key={s.id} href={`#rp-${s.id}`} className="rp-toc__a">{s.label}</a>
          ))}
        </div>
      </nav>

      <div lang={lang}>
        <p className="rp-basis">{t('basis', lang, sizeLabel(size))}</p>

        {isSet(r.maxDailyDrawdownPercent) && (
          <section id="rp-three" className="rp-sec">
            <h2 className="rp-h2">{t('s_three', lang)}</h2>

            <div className="rp-rule">
              <h3 className="rp-h3">{t('dailyLoss', lang)}</h3>
              <p className="rp-body">
                <strong className="rp-red">
                  {t('dailyBody', lang, pct(r.maxDailyDrawdownPercent), amt(r.maxDailyDrawdownPercent, size))}
                </strong>
              </p>
            </div>

            {isSet(r.maxOverallDrawdownPercent) && (
              <div className="rp-rule">
                <h3 className="rp-h3">{t('totalLoss', lang)}</h3>
                <p className="rp-body">
                  <strong className="rp-red">
                    {t('totalBody', lang, pct(r.maxOverallDrawdownPercent), amt(r.maxOverallDrawdownPercent, size), floor)}
                  </strong>
                </p>
              </div>
            )}

            {isSet(r.challengeExpiryDays) && (
              <div className="rp-rule">
                <h3 className="rp-h3">{t('deadline', lang)}</h3>
                <p className="rp-body">{t('deadlineBody', lang, r.challengeExpiryDays)}</p>
              </div>
            )}
          </section>
        )}

        {kr.length > 0 && (
          <section id="rp-key" className="rp-sec">
            <h2 className="rp-h2">{t('s_key', lang)}</h2>
            <table className="rp-table">
              <tbody>
                {kr.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    <td className="rp-table__v">{row.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {(isSet(r.maxDailyDrawdownPercent) || isSet(r.maxOverallDrawdownPercent)) && (
          <section id="rp-limits" className="rp-sec">
            <h2 className="rp-h2">{t('s_limits', lang)}</h2>

            {isSet(r.maxDailyDrawdownPercent) && (
              <>
                <h3 className="rp-h3">{t('dailyLoss', lang)}</h3>
                <p className="rp-body">{t('dailyNote', lang, amt(r.maxDailyDrawdownPercent, size))}</p>
              </>
            )}

            {isSet(r.maxOverallDrawdownPercent) && (
              <>
                <h3 className="rp-h3">{t('totalLoss', lang)}</h3>
                <p className="rp-body">{t('totalNote', lang, floor)}</p>
              </>
            )}

            <div className="rp-callout">
              <strong>{t('critical', lang)}</strong>
              <p>{t('breachNote', lang)}</p>
            </div>
          </section>
        )}

        <section id="rp-obj" className="rp-sec">
          <h2 className="rp-h2">{t('s_obj', lang)}</h2>
          <p className="rp-body">{t('objBody', lang)}</p>
        </section>

        <section id="rp-pass" className="rp-sec">
          <h2 className="rp-h2">{t('s_pass', lang)}</h2>
          <p className="rp-body">{t('passBody', lang)}</p>
        </section>

        {isSet(f.profitSplitPercent) && (
          <section id="rp-rewards" className="rp-sec">
            <h2 className="rp-h2">{t('s_rewards', lang)}</h2>
            <p className="rp-body">
              {t('rewardsBody', lang, pct(f.profitSplitPercent),
                t('days', lang, f.withdrawalFrequencyDays || 14))}
            </p>
          </section>
        )}

        <section id="rp-other" className="rp-sec">
          <h2 className="rp-h2">{t('s_other', lang)}</h2>
          {tr.length > 0 && (
            <table className="rp-table">
              <tbody>
                {tr.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    <td className="rp-table__v">{row.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="rp-body rp-gap">{t('intraday', lang)}</p>
          <p className="rp-body rp-gap">{t('otherBody', lang)}</p>
        </section>

        <section id="rp-faq" className="rp-sec">
          <h2 className="rp-h2">{t('s_faq', lang)}</h2>
          {[['q1', 'a1'], ['q2', 'a2'], ['q3', 'a3']].map(([q, a]) => (
            <div key={q} className="rp-rule">
              <h3 className="rp-h3">{t(q, lang)}</h3>
              <p className="rp-body">{t(a, lang)}</p>
            </div>
          ))}
        </section>
      </div>

      <div className="rp-cta">
        {/* Logged-out visitors on the public page sign up first; /register
            already sends a signed-in user on to /app/challenges. */}
        <button type="button" className="rp-cta__b" onClick={() => navigate(site ? '/register' : '/app/challenges')}>
          {t('buy', lang)}
        </button>
      </div>
    </div>
  );
}
