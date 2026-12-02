import Stripe from 'stripe';
import { getWorkspaceIdByStripeSub, updateWorkspacePlan } from '../db/database.js';
import type { WorkspacePlan } from '../types.js';

export function isStripeLive(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.startsWith('sk_'));
}

function getStripeClient(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error('STRIPE_SECRET_KEY is not configured');
  }
  return new Stripe(key);
}

export async function createCheckoutForPlan(
  plan: 'solo' | 'agency',
  appUrl: string,
  workspaceId = 'default'
): Promise<{
  mode: 'stripe' | 'sandbox';
  checkoutUrl?: string;
  plan: WorkspacePlan['plan'];
  maxMonitors: number;
}> {
  const priceId =
    plan === 'agency' ? process.env.STRIPE_PRICE_AGENCY_MONTHLY : process.env.STRIPE_PRICE_SOLO_MONTHLY;

  if (isStripeLive() && priceId) {
    const stripe = getStripeClient();
    const base = appUrl.replace(/\/$/, '');
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${base}/dashboard?billing=success&plan=${plan}`,
      cancel_url: `${base}/#community`,
      metadata: { tagdrift_plan: plan, workspace_id: workspaceId },
    });
    return {
      mode: 'stripe',
      checkoutUrl: session.url ?? undefined,
      plan,
      maxMonitors: plan === 'agency' ? 50 : 15,
    };
  }

  // SECURITY: Never allow unauthenticated sandbox plan escalation in production!
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Paid plans are currently in waitlist open-access mode. TagDrift is 100% free right now.');
  }

  const updated = updateWorkspacePlan({ workspaceId, plan });
  return {
    mode: 'sandbox',
    plan: updated.plan,
    maxMonitors: updated.maxMonitors,
  };
}

export function handleStripeWebhookEvent(rawBody: string, signature: string | undefined): {
  received: boolean;
  eventType: string;
} {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!isStripeLive() || !webhookSecret) {
    throw new Error('Stripe webhook secret is not configured');
  }
  if (!signature) {
    throw new Error('Missing stripe-signature header');
  }

  const stripe = getStripeClient();
  const event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;
    const planMeta = session.metadata?.tagdrift_plan === 'agency' ? 'agency' : 'solo';
    const workspaceId = session.metadata?.workspace_id || 'default';
    updateWorkspacePlan({
      workspaceId,
      plan: planMeta,
      stripeCustomerId: typeof session.customer === 'string' ? session.customer : null,
      stripeSubscriptionId: typeof session.subscription === 'string' ? session.subscription : null,
    });
  } else if (event.type === 'customer.subscription.deleted') {
    const sub = event.data.object as Stripe.Subscription;
    const workspaceId = getWorkspaceIdByStripeSub(sub.id);
    if (workspaceId) {
      updateWorkspacePlan({ workspaceId, plan: 'free' });
    }
  } else if (event.type === 'customer.subscription.updated') {
    const sub = event.data.object as Stripe.Subscription;
    if (sub.status === 'canceled' || sub.status === 'unpaid') {
      const workspaceId = getWorkspaceIdByStripeSub(sub.id);
      if (workspaceId) {
        updateWorkspacePlan({ workspaceId, plan: 'free' });
      }
    }
  }

  return { received: true, eventType: event.type };
}
