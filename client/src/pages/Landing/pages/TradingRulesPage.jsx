import { Link } from 'react-router-dom';
import LandingShell from '../components/LandingShell';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import WhatsAppFloat from '../components/WhatsAppFloat';
// Imported directly, not through the User pages barrel, so the public page
// doesn't pull every app screen into its chunk.
import RulesPage from '../../User/pages/RulesPage';

const linkCls = 'text-[color:var(--pf-brand)] font-semibold hover:underline';

/** Public /trading-rules: the in-app rules document, wrapped in the site chrome. */
export default function TradingRulesPage() {
  return (
    <LandingShell>
      <Navbar />

      <section className="pt-28 pb-16 md:pt-40 md:pb-24 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto">
          <RulesPage site />

          <div className="rp-noprint mt-6 rounded-2xl border border-[color:var(--pf-border)] bg-[color:var(--pf-card)] p-6 sm:p-8">
            <h2 className="text-lg sm:text-xl font-bold text-[color:var(--pf-text)] mb-3">
              The same rules the platform enforces
            </h2>
            <p className="text-sm sm:text-base text-[color:var(--pf-muted)] leading-relaxed">
              Every number on this page is read from the live programme settings, so it matches what the
              trading engine checks on your account, tick by tick. To see what each account size costs, go
              to the <Link to="/pricing" className={linkCls}>fee table</Link>. To compare the three routes side
              by side, see the <Link to="/challenges" className={linkCls}>challenges</Link>. For a walk through
              a stage from sign-up to payout, read <Link to="/how-it-works" className={linkCls}>how it works</Link>.
              Anything else is probably in the <Link to="/faqs" className={linkCls}>FAQs</Link>.
            </p>
          </div>
        </div>
      </section>

      <Footer />
      <WhatsAppFloat />
    </LandingShell>
  );
}
