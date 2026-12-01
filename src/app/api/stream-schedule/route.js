import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { setFilterRuleActive, getFilterRules } from '@/lib/twitterFilter.mjs';
import { isISTWeekday, isMarketOrGraceHours, istMinuteOfDay } from '@/lib/marketHours';

export const dynamic = 'force-dynamic';

function secretEquals(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

function isAuthorized(request) {
  const url = new URL(request.url);
  const bearer = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const queryKey = url.searchParams.get('key') || request.headers.get('x-api-key');

  const cronSecret = process.env.CRON_SECRET || '';
  const webhookSecret = process.env.WEBHOOK_SECRET || '';

  if (cronSecret && secretEquals(bearer, cronSecret)) return true;
  if (webhookSecret && (secretEquals(queryKey, webhookSecret) || secretEquals(bearer, webhookSecret))) {
    return true;
  }
  return false;
}

async function handleSchedule(request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(request.url);
  const action = (url.searchParams.get('action') || 'auto').toLowerCase();

  try {
    if (action === 'status') {
      const rules = await getFilterRules();
      return NextResponse.json({ status: 'ok', rules });
    }

    const now = new Date();
    let shouldEnable;
    if (action === 'on') {
      // Allow weekday-only guard when called by cron (?weekday_only=1)
      const weekdayOnly = url.searchParams.get('weekday_only') === '1';
      shouldEnable = weekdayOnly ? isISTWeekday(now) : true;
    } else if (action === 'off') {
      shouldEnable = false;
    } else {
      // Auto mode: Mon–Fri and within 08:50–15:35 IST
      const m = istMinuteOfDay(now);
      shouldEnable = isISTWeekday(now) && (isMarketOrGraceHours(now) || (m >= 8 * 60 + 50 && m < 9 * 60));
    }

    const result = await setFilterRuleActive(shouldEnable);
    console.log(`[stream-schedule] action=${action} active=${shouldEnable} changed=${result.changed}`);

    return NextResponse.json({
      status: 'ok',
      action,
      ...result,
      timestamp: now.toISOString(),
    });
  } catch (err) {
    console.error('[stream-schedule] Failed:', err);
    return NextResponse.json({ status: 'error', error: err.message }, { status: 500 });
  }
}

export async function GET(request) {
  return handleSchedule(request);
}

export async function POST(request) {
  return handleSchedule(request);
}
