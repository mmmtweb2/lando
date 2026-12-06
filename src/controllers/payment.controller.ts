import { Request, Response } from 'express';
import { supabase } from '../config/supabase';
import { logFunnelEvent } from '../services/funnel.service';
import { beginRedirect, getPayment, summitConfigured } from '../services/summit.service';
import { evaluateBinding, noteUnverifiable } from '../services/paymentBinding';
import { publishPageWithCredit } from './landing.controller';
import { CREDIT_PACKS, grantCreditsForPack } from './user.controller';
import { BUNDLES, BundleKey, RENEWAL_PRICE, SINGLE_PAGE_PRICE, isBundleKey, renewalPriceFor } from '../config/billing';
import { canPublishFromBalance, getAccountStatus, grantBundle, grantLegacyPlan, grantSinglePageCredit } from '../services/billing.service';
import { checkRenewEligibility, grantRenewal } from '../services/renewal.service';
import {
  CouponRow, checkCoupon, couponRefusal, hitsMinCharge, isSeoCouponPurpose, priceWithCoupon, recordRedemption, redeemCoupon, releaseRedemption, seoCouponPricing,
} from '../services/coupon.service';
import { getSeoPlan, isSellable } from '../config/seoCatalog';
import { seoSubscriptionEnabled, seoTestPrice } from '../config/seoPlan';
import { couponPurposeFor } from '../services/seoSubscription.service';
import { serverError } from '../utils/httpErrors';
import { reportFailure } from '../services/alerts';

// Where SUMIT sends the browser back (the backend return handler).
const API_URL = (process.env.PUBLIC_API_URL || 'http://localhost:3000').replace(/\/$/, '');
// Where we send the user after we finish handling the return (the client app).
const APP_URL = (process.env.PUBLIC_APP_URL || 'http://localhost:5173').replace(/\/$/, '');

interface PaymentRow {
  id: string;
  user_email: string;
  purpose: string;
  reference: string | null;
  amount: number;
  status: string;
  sumit_payment_id: string | null;
}

// ─── Start a payment → returns a SUMIT redirect URL ───────────────────────────
export async function startPayment(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }

  if (!summitConfigured()) {
    res.status(503).json({ error: 'הסליקה אינה מוגדרת עדיין. חסרים SUMIT_COMPANY_ID / SUMIT_API_KEY.' });
    return;
  }

  const { purpose, reference, couponCode, refundAck } = req.body as {
    purpose?: string; reference?: string; couponCode?: string; refundAck?: boolean;
  };

  // The refund/no-refund disclosure (RefundAck.tsx) must be checked before a
  // charge opens — never trust the client's disabled button alone; a direct
  // call to this endpoint could omit it entirely. Stamped onto the payments
  // row below as server-side proof for a chargeback dispute. 'renew' has no
  // RefundAck UI (it's a flat annual renewal, not a new purchase decision) so
  // it's excluded from this gate, same as it's excluded from the coupon UI.
  if (purpose !== 'renew' && refundAck !== true) {
    res.status(400).json({ error: 'יש לאשר את מדיניות הביטולים לפני התשלום.' });
    return;
  }

  let amount: number;
  let itemName: string;

  if (purpose === 'publish') {
    if (!reference) { res.status(400).json({ error: 'reference (page id) required' }); return; }
    const { data: page } = await supabase
      .from('landing_pages')
      .select('owner_email, status, business_name, parent_id')
      .eq('id', reference)
      .single();
    if (!page || (page as { owner_email?: string }).owner_email?.toLowerCase() !== email || (page as { parent_id?: string | null }).parent_id) {
      res.status(403).json({ error: 'אין לך הרשאה לפרסם דף זה.' });
      return;
    }
    if ((page as { status?: string }).status === 'published') {
      res.status(409).json({ error: 'הדף כבר מפורסם.' });
      return;
    }
    // A frozen page is an expired page, not an unpublished one. Selling a 250₪
    // publish for it would charge two and a half times the renewal price for the
    // same outcome — the customer is entitled to bring it back at their renewal
    // price instead (2026-09-14: this used to hardcode "99 ₪" regardless of the
    // account's lifetime-pages discount tier — fixed to quote the real price,
    // the same one renewalPriceFor() will actually charge).
    if ((page as { status?: string }).status === 'frozen') {
      const frozenAccountStatus = await getAccountStatus(email);
      const price = renewalPriceFor(frozenAccountStatus.pageCreditsTotal);
      res.status(409).json({
        needsRenewal: true,
        error: `הדף פג תוקף. כדי להחזירו לאוויר יש לחדש אותו — ${price} ₪ לשנה, ולא לשלם שוב על פרסום.`,
      });
      return;
    }
    // Never open a 250₪ charge for a page the customer's page-publish balance
    // already covers. The client's publish flow tries the free balance-publish
    // endpoint first, but that is a client-side courtesy — a direct call to this
    // endpoint (or a stale tab) could still start a real charge for a page the
    // user has already paid for via a bundle.
    try {
      const { covered } = await canPublishFromBalance(email);
      if (covered) {
        res.status(409).json({
          coveredByBalance: true,
          error: 'יש לך יתרת דפים לפרסום — אין צורך בתשלום נוסף. פרסמו את הדף מתוך הדף עצמו.',
        });
        return;
      }
    } catch (e) {
      // Fail OPEN to the paid flow: if the balance can't be read we must not
      // block a customer who genuinely needs to pay. publishLandingPage
      // re-checks the balance on its own path anyway.
      console.error('[PAYMENT] balance pre-check failed, continuing to paid flow:', e);
    }
    amount = SINGLE_PAGE_PRICE;
    itemName = `דף נחיתה - ${(page as { business_name?: string }).business_name ?? 'Pagey'}`;
  } else if (purpose === 'renew') {
    // Annual renewal of ONE existing page — 99₪ flat, manual, no standing
    // order. Eligibility is checked here so we never open a charge that
    // grantRenewal would later refuse to fulfil, and checked AGAIN at grant
    // time (the page can change, and the admin force-activate tool reaches the
    // grant without ever passing through this endpoint).
    if (!reference) { res.status(400).json({ error: 'reference (page id) required' }); return; }

    const eligibility = await checkRenewEligibility(email, reference);
    if (!eligibility.ok) {
      if (eligibility.reason === 'not_renewable') {
        // A draft was never published, so there is no year to extend — it needs
        // a 250₪ publish, not a 99₪ renewal. Taking the 99₪ here would leave
        // the page exactly as offline as before.
        res.status(409).json({
          error: 'ניתן לחדש רק דף שפורסם. דף בטיוטה יש לפרסם תחילה.',
        });
        return;
      }
      if (eligibility.reason === 'managed_by_subscription') {
        res.status(409).json({
          error: 'הדף הזה כלול במנוי הקידום ולכן אין צורך לחדש אותו בנפרד. הוא חוזר לאוויר כשהמנוי פעיל.',
          code: 'managed_by_subscription',
        });
        return;
      }
      // not_found and not_owner are answered identically on purpose: a probe
      // must not be able to tell "this page id exists but isn't yours" from
      // "this page id doesn't exist".
      res.status(403).json({ error: 'אין לך הרשאה לחדש דף זה.' });
      return;
    }

    // NOTE: page_credits are deliberately NOT consulted. A page credit buys the
    // right to publish a NEW page (250₪ of value); spending one on a 99₪
    // renewal would quietly overcharge the customer. Renewal is its own fee —
    // see RENEWAL_PRICE / renewalPriceFor in config/billing.ts. Discounted for
    // accounts that have bought enough pages, lifetime (2026-09-14).
    const renewalStatus = await getAccountStatus(email);
    amount = renewalPriceFor(renewalStatus.pageCreditsTotal);
    itemName = `חידוש שנתי לדף נחיתה - ${eligibility.businessName ?? 'Pagey'}`;
  } else if (purpose === 'credits') {
    const pack = reference ? CREDIT_PACKS[reference] : undefined;
    if (!pack) { res.status(400).json({ error: `pack must be one of: ${Object.keys(CREDIT_PACKS).join(', ')}` }); return; }
    amount = pack.price;
    itemName = `${pack.credits} קרדיטים - Pagey`;
  } else if (purpose === 'bundle') {
    // One-time page bundle. Replaced the yearly 'plan' subscription purpose on
    // 2026-09-01; 'plan' can no longer be STARTED (grantPaymentValue still
    // settles any row that was already in flight — see there).
    const bundle = isBundleKey(reference) ? BUNDLES[reference as BundleKey] : undefined;
    if (!bundle) {
      res.status(400).json({ error: `bundle must be one of: ${Object.keys(BUNDLES).join(', ')}` });
      return;
    }
    amount = bundle.price;
    itemName = `${bundle.label} - Pagey`;
  } else {
    res.status(400).json({ error: "purpose must be 'publish', 'renew', 'credits' or 'bundle'" });
    return;
  }

  // ─── Coupon (optional) ──────────────────────────────────────────────────
  // Applied HERE: after the list price for this purpose is settled, before the
  // payments row is written. The client may have previewed a discount through
  // /validate-coupon, but nothing it sends is trusted — every rule is checked
  // again from scratch against the database, and the price the customer is
  // actually charged is computed here and only here.
  let couponId: string | null = null;
  let discountAmount: number | null = null;
  let redeemedCoupon: CouponRow | null = null;

  if (couponCode && couponCode.trim()) {
    const check = await checkCoupon(couponCode, purpose, email);
    if (!check.ok) { res.status(400).json({ error: check.error, reason: check.reason, ...(check.fits ? { fits: check.fits } : {}) }); return; }

    // Consume one use BEFORE opening the SUMIT redirect. If this compare-and-
    // swap matches zero rows the coupon was exhausted or switched off between
    // the check above and now, and we must not open a discounted checkout.
    //
    // ── WHY THE COUNT MOVES AT CHECKOUT-OPEN, NOT AT PAYMENT-VERIFIED ───────
    // Deliberate, and load-bearing. Counting only once a payment comes back
    // verified would mean every concurrent checkout sees the same stale
    // redemptions_count, so N customers could all get the last use of a
    // one-use coupon and all be charged the discounted price — a real-money
    // race with no atomic point to defend. Claiming the use up front gives us
    // exactly one such point (this CAS), which is what makes max_redemptions
    // airtight. The accepted cost: an abandoned checkout still burns one use of
    // a tightly-limited coupon. That is a support question, not a money leak.
    // If you are about to "fix" this into count-on-paid, you are re-opening the
    // race. Release-on-failure below covers the only case where nothing was
    // opened at all.
    const claimed = await redeemCoupon(check.coupon.id);
    if (!claimed) {
      res.status(409).json({ error: 'הקופון מוצה או אינו פעיל עוד. נסו שוב ללא קופון.' });
      return;
    }
    redeemedCoupon = claimed;

    const priced = priceWithCoupon(claimed, amount);
    amount = priced.finalAmount;   // never below MIN_CHARGE — SUMIT needs a positive charge
    discountAmount = priced.discountAmount;
    couponId = claimed.id;
  }

  /** Hands back a use claimed above when the checkout it was claimed for never
   *  actually opened. Best-effort; never blocks the response. */
  const releaseCoupon = async (paymentId: string | null) => {
    if (!redeemedCoupon) return;
    await releaseRedemption(redeemedCoupon.id, redeemedCoupon.redemptions_count);
    if (paymentId) {
      const { error: delErr } = await supabase.from('coupon_redemptions').delete().eq('payment_id', paymentId);
      if (delErr) console.error('[COUPON] failed to remove audit row for an unopened checkout', delErr.message);
    }
  };

  // Persist the pending intent so the return handler knows what to grant.
  const { data: pay, error } = await supabase
    .from('payments')
    .insert({
      user_email: email, purpose, reference: reference ?? null, amount, status: 'pending',
      coupon_id: couponId, discount_amount: discountAmount,
      refund_ack: refundAck === true, refund_ack_at: refundAck === true ? new Date().toISOString() : null,
    })
    .select('id')
    .single();
  if (error || !pay) {
    await releaseCoupon(null);
    serverError(res, error ?? new Error('payments insert returned no row'), '[PAYMENT]');
    return;
  }

  const payId = (pay as { id: string }).id;

  // Audit trail, written as close to the CAS as Supabase allows (there are no
  // multi-statement transactions on this client). Non-blocking on purpose —
  // recordRedemption logs loudly and swallows its own failure, because the
  // counter above is the source of truth for the cap and refusing an already-
  // claimed checkout over a missing audit row helps nobody.
  if (redeemedCoupon) await recordRedemption(redeemedCoupon.id, email, payId);

  try {
    const { redirectUrl } = await beginRedirect({
      itemName,
      amount,
      externalIdentifier: payId,
      redirectUrl: `${API_URL}/api/payments/return?ref=${payId}`,
      cancelRedirectUrl: `${API_URL}/api/payments/return?ref=${payId}&cancel=1`,
      customerEmail: email,
      documentDescription: itemName,
    });
    res.json({ redirectUrl });
  } catch (e) {
    await supabase.from('payments').update({ status: 'failed' }).eq('id', payId);
    // The SUMIT page never opened, so this checkout consumed nothing the
    // customer could have completed — give the coupon use back.
    await releaseCoupon(payId);
    res.status(502).json({ error: e instanceof Error ? e.message : 'פתיחת התשלום נכשלה.' });
  }
}

// ─── Coupon preview (read-only) ───────────────────────────────────────────────
/**
 * The list price of `purpose` (+ `reference`, where the purpose has variants),
 * with none of startPayment's eligibility checks.
 *
 * Kept intentionally thin: this exists ONLY so the coupon preview can show a
 * real "before / after" price. Whether the customer may buy this thing at all
 * is startPayment's job, and re-implementing those checks here would mean two
 * places that could disagree about who is allowed to pay for what.
 */
async function basePriceForPurpose(purpose: string, reference: string | undefined, email: string): Promise<number | null> {
  if (purpose === 'publish') return SINGLE_PAGE_PRICE;
  if (purpose === 'renew') {
    // Same lifetime-purchase discount tier as startPayment's real renewal
    // charge (renewalPriceFor) — this preview must never quote a price the
    // real charge won't honour.
    const status = await getAccountStatus(email);
    return renewalPriceFor(status.pageCreditsTotal);
  }
  if (purpose === 'credits') return reference ? (CREDIT_PACKS[reference]?.price ?? null) : null;
  if (purpose === 'bundle') return isBundleKey(reference) ? BUNDLES[reference as BundleKey].price : null;
  // The Google-promotion subscription (README part 148): `reference` is the plan id, and it must be a plan
  // of the purpose's cycle (a monthly code is not priced against the annual plan).
  if (isSeoCouponPurpose(purpose)) {
    const plan = isSellable(reference) ? getSeoPlan(reference) : null;
    return plan && couponPurposeFor(plan) === purpose ? plan.price : null;
  }
  return null;
}

/**
 * POST /api/payments/validate-coupon — live price preview for a typed-in code.
 *
 * Read-only by design: no CAS, no increment, no audit row. A customer typing a
 * code into the box has not committed to anything, and burning a use of a
 * limited coupon on a preview would let anyone exhaust a promo without ever
 * opening a checkout. The real enforcement happens in startPayment, which
 * re-runs every one of these checks against the database and ignores whatever
 * this endpoint told the client earlier.
 */
export async function validateCoupon(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }

  const { code, purpose, reference } = req.body as { code?: string; purpose?: string; reference?: string };
  if (!code || !code.trim()) { res.status(400).json({ error: 'יש להזין קוד קופון.' }); return; }
  if (!purpose) { res.status(400).json({ error: "purpose must be 'publish', 'renew', 'credits' or 'bundle'" }); return; }

  const seo = isSeoCouponPurpose(purpose);
  // Every refusal carries a reason code and one plain Hebrew sentence (README part 151).
  const refuse = (r: ReturnType<typeof couponRefusal>) => { res.status(400).json({ valid: false, error: r.error, reason: r.reason, ...(r.fits ? { fits: r.fits } : {}) }); };
  if (seo && !seoSubscriptionEnabled()) { refuse(couponRefusal('unavailable')); return; }
  // Payment test mode: the test price wins and a code is never applied (startSubscription ignores it too).
  if (seo && seoTestPrice(email) !== null) {
    refuse(couponRefusal('test_mode'));
    return;
  }

  const baseAmount = await basePriceForPurpose(purpose, reference, email);
  if (baseAmount === null) {
    res.status(400).json({ error: 'לא ניתן לחשב את מחיר הרכישה עבור הקופון.' });
    return;
  }

  const check = await checkCoupon(code, purpose, email);
  if (!check.ok) { refuse(check); return; }

  const { finalAmount, discountAmount } = priceWithCoupon(check.coupon, baseAmount);
  // Subscription: also what the later charges will be ('first' = list price, 'forever' = discounted).
  const seoExtra = seo
    ? (() => { const p = seoCouponPricing(check.coupon, baseAmount); return { seoDuration: p.duration, recurringAmount: p.recurringAmount }; })()
    : {};
  res.json({
    ...seoExtra,
    valid: true,
    // The normalized code, so the client sends back exactly what we matched.
    code: check.coupon.code,
    discountType: check.coupon.discount_type,
    discountValue: Number(check.coupon.discount_value),
    baseAmount,
    discountAmount,
    finalAmount,
    // The price stopped at the MIN_CHARGE floor (a 100% code): the page says what the ₪1 is for.
    minCharge: hitsMinCharge(check.coupon, baseAmount),
    // `notes` is admin-internal and deliberately NOT returned here.
  });
}

// Every query-param key SUMIT (or any proxy/CDN in front of it) might use for
// the PaymentID, case- and separator-insensitive: normalize each key to
// lowercase-alnum-only and match against "paymentid"/"ogpaymentid". This
// replaced a short list of guessed exact names (kept as comments below for
// context) after a real production payment failed verification because the
// actual returned key didn't match any of them — we don't yet know the exact
// key SUMIT used without seeing that request's logs, so this widens the net
// instead of guessing another fixed string.
function extractSumitPaymentId(query: Record<string, unknown>): string | undefined {
  // Previously guessed exact names: OG-PaymentID, OGPaymentID, PaymentID,
  // paymentid, og-paymentid, OGPaymentId, PaymentId.
  for (const [key, value] of Object.entries(query)) {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if ((normalized === 'paymentid' || normalized === 'ogpaymentid') && typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

/**
 * True when this SUMIT PaymentID has already been consumed by a DIFFERENT
 * payment row.
 *
 * Why this matters: /api/payments/return is public and takes the SUMIT
 * PaymentID straight off the query string. Without this check, a user who has
 * genuinely paid once can start a second (cheaper or equal) payment, let it sit
 * as 'pending', then hand-craft
 *     /api/payments/return?ref=<second row>&OG-PaymentID=<first, real payment>
 * — SUMIT would confirm that PaymentID as valid with a sufficient amount, and
 * the second purchase would be granted for free. Binding each SUMIT PaymentID
 * to exactly one payment row closes that replay.
 *
 * A partial unique index enforces the same rule at the DB level
 * (migrations/010_payments_idempotency.sql); this check is what makes the
 * failure a clean 'needs_review' instead of a 500.
 */
async function sumitPaymentIdAlreadyConsumed(sumitPaymentId: string, exceptRowId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('payments')
    .select('id')
    .eq('sumit_payment_id', sumitPaymentId)
    .neq('id', exceptRowId)
    .in('status', ['paid', 'processing'])
    .limit(1);
  if (error) {
    // Fail CLOSED: if we cannot prove the id is unused, do not grant.
    console.error('[PAYMENT] reuse check failed:', error.message);
    return true;
  }
  if ((data ?? []).length > 0) return true;

  // The same rule across products: a SUMIT PaymentID that already moved a MONTHLY SUBSCRIPTION
  // (seo_subscription_events) cannot also settle a one-time payment. migrations/044 enforces this in
  // the database; checking here keeps it a clean 'needs_review'. A missing table (migration 030 not
  // run) means no subscription can have used it; any other error fails closed.
  const { data: ev, error: evErr } = await supabase
    .from('seo_subscription_events')
    .select('id')
    .eq('sumit_payment_id', sumitPaymentId)
    .limit(1);
  if (evErr) {
    if (evErr.code === '42P01' || /seo_subscription_events/.test(evErr.message) && /does not exist|schema cache/.test(evErr.message)) return false;
    console.error('[PAYMENT] cross-product reuse check failed:', evErr.message);
    return true;
  }
  return (ev ?? []).length > 0;
}

/** Binds a verified SUMIT payment to THIS payments row (ExternalIdentifier = payments.id). Returns a failure reason or null. */
function bindingFailure(p: { externalIdentifiers: string[] }, payId: string): string | null {
  const b = evaluateBinding(p.externalIdentifiers, payId);
  if (b.ok) {
    if (b.state === 'unverifiable') noteUnverifiable('payment', payId);
    return null;
  }
  return `binding failed (${b.state}): ${b.reason}`;
}

/** Grants the purchased value for an already-verified payment. Shared by the
 * normal return-redirect flow and the admin re-verify/force-activate tools,
 * so there's exactly one place that knows how to fulfil each purpose. */
async function grantPaymentValue(pay: PaymentRow): Promise<boolean> {
  if (pay.purpose === 'publish' && pay.reference) {
    // Re-check ownership at grant time, not just at startPayment time: the
    // grant path is also reachable from the admin tools, and the page could
    // have been deleted or (in future) transferred in between. Publishing a
    // page that is not the payer's would hand someone else's page a paid
    // publish off this payment.
    const { data: target } = await supabase
      .from('landing_pages')
      .select('owner_email')
      .eq('id', pay.reference)
      .single();
    const targetOwner = ((target as { owner_email?: string | null } | null)?.owner_email ?? '').toLowerCase();
    if (!targetOwner || targetOwner !== pay.user_email.trim().toLowerCase()) {
      console.error('[PAYMENT] refusing to publish — page owner does not match payer', {
        payment: pay.id, reference: pay.reference,
      });
      return false;
    }

    // Since 2026-09-01 a single 250₪ page purchase goes through the SAME
    // page-publish balance as a bundle: it buys one page credit, which is then
    // immediately spent on the page that was paid for. Unifying the two removes
    // the second, parallel notion of "this page is paid for".
    //
    // The order matters for the customer. Grant FIRST, publish SECOND:
    //  • grantSinglePageCredit is all-or-nothing, so `false` proves nothing was
    //    written and the row can safely be retried by the admin tools.
    //  • if the grant lands but the publish then fails, the customer keeps the
    //    credit and can simply hit Publish again — no support ticket, no
    //    'needs_review', and above all no charge without value. That is why a
    //    failed publish still returns true here: the money bought a page credit,
    //    and the page credit is in the account.
    if (!(await grantSinglePageCredit(pay.user_email))) return false;
    const { ok, reason } = await publishPageWithCredit(pay.user_email, pay.reference);
    if (!ok) {
      console.error('[PAYMENT] page credit granted but publish failed — customer holds the credit', {
        payment: pay.id, reference: pay.reference, reason,
      });
    }
    return true;
  } else if (pay.purpose === 'renew' && pay.reference) {
    // Annual renewal — another year for a page the payer already owns.
    //
    // grantRenewal re-checks ownership AND renewability at grant time (not just
    // at startPayment time) for the same reason the 'publish' branch above
    // re-checks ownership: this dispatch point is also reached from the admin
    // re-verify and force-activate tools, long after the charge was opened, by
    // which time the page could have been deleted, transferred, or already
    // renewed by a competing payment.
    //
    // It is all-or-nothing and its final write is a compare-and-swap on the
    // page's status AND renewal_count, so `false` here proves nothing was
    // written: the payment row is safely retryable, and one charge can never
    // add two years. Nothing else is touched — in particular the page-publish
    // balance is neither spent nor granted, because a renewal is a flat 99₪
    // fee and not a page credit.
    return grantRenewal(pay.user_email, pay.reference);
  } else if (pay.purpose === 'credits' && pay.reference) {
    return (await grantCreditsForPack(pay.user_email, pay.reference)) !== null;
  } else if (pay.purpose === 'bundle' && pay.reference) {
    return grantBundle(pay.user_email, pay.reference);
  } else if (pay.purpose === 'plan' && pay.reference) {
    // LEGACY: a yearly-subscription payment that was already in flight when
    // bundles shipped. The card was charged, so it must still deliver value —
    // converted to page credits on the same terms as migration 012.
    return grantLegacyPlan(pay.user_email, pay.reference);
  }
  return false;
}

// ─── SUMIT redirects the browser here after payment ───────────────────────────
export async function paymentReturn(req: Request, res: Response): Promise<void> {
  const clientUrl = (status: string) => `${APP_URL}/dashboard?payment=${status}`;
  const ref = req.query.ref as string | undefined;
  const cancel = req.query.cancel as string | undefined;

  if (!ref) { res.redirect(clientUrl('error')); return; }

  const { data: payData } = await supabase.from('payments').select('*').eq('id', ref).single();
  const pay = payData as PaymentRow | null;
  if (!pay) { res.redirect(clientUrl('error')); return; }

  if (pay.status === 'paid') { res.redirect(clientUrl('success')); return; }  // idempotent
  if (cancel) {
    // Only a checkout that is still pending: a processing / needs_review row is never rewritten by an
    // unauthenticated cancel link (it would become re-claimable).
    await supabase.from('payments').update({ status: 'failed' }).eq('id', ref).eq('status', 'pending');
    res.redirect(clientUrl('cancelled'));
    return;
  }

  // Log only the SHAPE of what came back (parameter NAMES, never values): when verification fails
  // we still need to see which key SUMIT used for the PaymentID, but the values can hold
  // customer details, card fragments or tokens and must not sit in the logs.
  console.log('[PAYMENT RETURN] query keys:', Object.keys(req.query).slice(0, 30).join(','));
  const sumitPaymentId = extractSumitPaymentId(req.query as Record<string, unknown>);

  let verified = false;
  let bindErr: string | null = null;
  let verifyDetail = 'no matching PaymentID param in query';
  if (sumitPaymentId) {
    const p = await getPayment(sumitPaymentId);
    if (!p) {
      verifyDetail = 'SUMIT getPayment lookup failed or returned no payment';
    } else if (!p.valid) {
      verifyDetail = `SUMIT reports ValidPayment=false (status: ${p.status ?? 'unknown'})`;
    } else if (p.amount + 0.001 < pay.amount) {
      verifyDetail = `amount mismatch: SUMIT reports ${p.amount}, expected >= ${pay.amount}`;
    } else if ((bindErr = bindingFailure(p, pay.id)) !== null) {
      verifyDetail = bindErr;
    } else if (await sumitPaymentIdAlreadyConsumed(sumitPaymentId, pay.id)) {
      verifyDetail = `SUMIT PaymentID ${sumitPaymentId} was already used to settle another payment row`;
    } else {
      verified = true;
    }
  }

  if (!verified) {
    console.error('[PAYMENT RETURN] verification failed', { ref, sumitPaymentId: sumitPaymentId ?? 'MISSING', reason: verifyDetail, queryKeys: Object.keys(req.query).slice(0, 30) });
    void reportFailure({ kind: bindErr || /amount mismatch|already used/.test(verifyDetail) ? 'payment_mismatch' : 'payment_failed', customer: pay.user_email, detail: `תשלום על ${pay.purpose} (₪${pay.amount}) לא אומת ונשאר "לבדיקה": ${verifyDetail}` });
    // Never grant on an unconfirmed payment — flag for review instead. An
    // admin can inspect this (GET /api/admin/payments?status=needs_review)
    // and re-verify or force-activate it once the cause is understood —
    // see admin.routes.ts.
    await supabase
      .from('payments')
      .update({ status: 'needs_review', sumit_payment_id: sumitPaymentId ? String(sumitPaymentId) : null })
      .eq('id', ref);
    res.redirect(clientUrl('review'));
    return;
  }

  // Claim the row ATOMICALLY before granting anything. The `pay.status ===
  // 'paid'` early-return above is a read-then-act check: two returns arriving
  // together (double-click on the redirect, a retry, a prefetching browser)
  // could both read 'pending' and both call grantPaymentValue, granting the
  // purchase twice off one charge. This conditional update only matches while
  // the row is still un-granted, so exactly one request wins it.
  const { data: claimed } = await supabase
    .from('payments')
    .update({ status: 'processing', sumit_payment_id: String(sumitPaymentId) })
    .eq('id', ref)
    // 'failed' is claimable too: a user who cancelled once (which marks the row
    // failed) and then completed the payment on SUMIT comes back here with a
    // genuinely verified payment. Verification and the PaymentID-reuse check
    // have already passed at this point, so refusing would strand a real
    // customer in 'review'.
    .in('status', ['pending', 'needs_review', 'failed'])
    .select('id')
    .maybeSingle();

  if (!claimed) {
    // Another request is already handling (or has handled) this payment.
    // Report whatever the authoritative row says rather than granting again.
    const { data: fresh } = await supabase.from('payments').select('status').eq('id', ref).single();
    const freshStatus = (fresh as { status?: string } | null)?.status;
    res.redirect(clientUrl(freshStatus === 'paid' ? 'success' : 'review'));
    return;
  }

  const ok = await grantPaymentValue(pay);
  if (!ok) void reportFailure({ kind: 'payment_failed', customer: pay.user_email, detail: `התשלום על ${pay.purpose} (₪${pay.amount}) אומת אבל הערך לא ניתן ללקוח; נשאר "לבדיקה"` });

  // 'processing' is deliberately NOT a terminal state: if the process dies
  // between the claim and here, the row stays visible to the admin recovery
  // tool (listReviewPayments includes it) instead of silently disappearing.
  await supabase
    .from('payments')
    .update({
      status: ok ? 'paid' : 'needs_review',
      sumit_payment_id: String(sumitPaymentId),
      paid_at: ok ? new Date().toISOString() : null,
    })
    .eq('id', ref);

  if (ok) {
    logFunnelEvent('purchase_completed', {
      userEmail: pay.user_email,
      meta: { purpose: pay.purpose, amount: pay.amount, reference: pay.reference },
    });
  }

  res.redirect(clientUrl(ok ? 'success' : 'review'));
}

// ─── Admin: inspect + manually resolve stuck payments ─────────────────────────
// Until now a 'needs_review' payment (verification failed, or grantPaymentValue
// itself failed) had NO recovery path except editing the DB by hand. These
// give an admin (requireAdmin, see admin.routes.ts) a real tool: see what's
// stuck and why, then either re-run verification (if the underlying SUMIT/
// network issue was transient) or, after manually confirming the charge in
// the SUMIT dashboard, force-grant the value without re-verification.

export async function listReviewPayments(req: Request, res: Response): Promise<void> {
  const status = (req.query.status as string) || 'needs_review';
  // A row left at 'processing' is one whose grant was interrupted mid-flight
  // (see paymentReturn). It needs exactly the same admin attention as
  // 'needs_review', so the default view shows both — otherwise it would be
  // invisible to every recovery path.
  const statuses = status === 'needs_review' ? ['needs_review', 'processing'] : [status];
  const { data, error } = await supabase
    .from('payments')
    .select('*')
    .in('status', statuses)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) { serverError(res, error, '[PAYMENT]'); return; }
  res.json(data);
}

export async function reverifyPayment(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const { data: payData } = await supabase.from('payments').select('*').eq('id', id).single();
  const pay = payData as PaymentRow | null;
  if (!pay) { res.status(404).json({ error: 'Payment not found' }); return; }
  if (pay.status === 'paid') { res.json({ status: 'paid', note: 'already granted' }); return; }
  if (!pay.sumit_payment_id) {
    res.status(400).json({ error: 'No sumit_payment_id on record — nothing to re-verify against. Use force-activate instead if you have confirmed the charge manually.' });
    return;
  }

  const p = await getPayment(pay.sumit_payment_id);
  if (!p || !p.valid || p.amount + 0.001 < pay.amount) {
    res.status(409).json({ error: 'Still not verifiable', detail: p ?? null });
    return;
  }
  const unbound = bindingFailure(p, pay.id);
  if (unbound) {
    // An admin who has confirmed the charge by hand in the SUMIT dashboard can still use force-activate.
    res.status(409).json({ error: `This SUMIT payment is not bound to this checkout (${unbound}). If you confirmed the charge manually in SUMIT, use force-activate.` });
    return;
  }
  if (await sumitPaymentIdAlreadyConsumed(pay.sumit_payment_id, pay.id)) {
    res.status(409).json({ error: 'This SUMIT PaymentID has already been used to settle another payment. Refusing to grant twice.' });
    return;
  }

  // Claim the row ATOMICALLY before granting anything — same pattern as
  // paymentReturn's claim. The `pay.status === 'paid'` check above is a
  // read-then-act check: two concurrent admin re-verify calls (or a raw HTTP
  // replay) on the same stuck payment could both read a non-'paid' status and
  // both call grantPaymentValue, double-granting credits off one charge. This
  // conditional update only matches while the row is still un-granted, so
  // exactly one request wins it.
  const { data: claimed } = await supabase
    .from('payments')
    .update({ status: 'processing' })
    .eq('id', id)
    .in('status', ['pending', 'needs_review', 'failed'])
    .select('id')
    .maybeSingle();
  if (!claimed) {
    const { data: fresh } = await supabase.from('payments').select('status').eq('id', id).single();
    res.status(409).json({ error: 'Payment is already being processed or was already resolved.', status: (fresh as { status?: string } | null)?.status });
    return;
  }

  const ok = await grantPaymentValue(pay);
  await supabase
    .from('payments')
    .update({ status: ok ? 'paid' : 'needs_review', paid_at: ok ? new Date().toISOString() : null })
    .eq('id', id);
  res.json({ status: ok ? 'paid' : 'needs_review' });
}

export async function forceActivatePayment(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const adminEmail = req.authEmail;
  const { data: payData } = await supabase.from('payments').select('*').eq('id', id).single();
  const pay = payData as PaymentRow | null;
  if (!pay) { res.status(404).json({ error: 'Payment not found' }); return; }
  if (pay.status === 'paid') { res.json({ status: 'paid', note: 'already granted' }); return; }

  // Claim the row ATOMICALLY before granting anything — same pattern as
  // paymentReturn's claim (see reverifyPayment above for the full rationale).
  // Without this, two concurrent force-activate calls on the same stuck
  // payment could both pass the stale 'paid' check and both grant.
  const { data: claimed } = await supabase
    .from('payments')
    .update({ status: 'processing' })
    .eq('id', id)
    .in('status', ['pending', 'needs_review', 'failed'])
    .select('id')
    .maybeSingle();
  if (!claimed) {
    const { data: fresh } = await supabase.from('payments').select('status').eq('id', id).single();
    res.status(409).json({ error: 'Payment is already being processed or was already resolved.', status: (fresh as { status?: string } | null)?.status });
    return;
  }

  const ok = await grantPaymentValue(pay);
  console.warn('[PAYMENT ADMIN] force-activate', { id, purpose: pay.purpose, user_email: pay.user_email, ok, by: adminEmail });
  await supabase
    .from('payments')
    .update({ status: ok ? 'paid' : 'needs_review', paid_at: ok ? new Date().toISOString() : null })
    .eq('id', id);
  res.json({ status: ok ? 'paid' : 'needs_review' });
}
