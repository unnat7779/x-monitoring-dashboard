/**
 * TwitterAPI.io PAYG Tweet Filter rule management.
 * Toggles the configured filter rule ON/OFF via `is_effect` (1 = running, 0 = paused)
 * so credits are only consumed during Indian market hours (or manual overrides).
 */

const TWITTERAPI_BASE = 'https://api.twitterapi.io/oapi/tweet_filter';
const DEFAULT_RULE_TAG_PREFIX = 'equinexx-';

function getApiKey() {
  const key = process.env.TWITTERAPI_IO_KEY || '';
  if (!key) throw new Error('TWITTERAPI_IO_KEY is not configured');
  return key;
}

/** Fetch all configured tweet_filter rules from TwitterAPI.io. */
export async function getFilterRules() {
  const res = await fetch(`${TWITTERAPI_BASE}/get_rules`, {
    headers: { 'X-API-Key': getApiKey() },
    cache: 'no-store',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.msg || data.message || `get_rules failed (${res.status})`);
  }
  return Array.isArray(data.rules) ? data.rules : [];
}

function selectTargetRules(rules) {
  const activeRules = rules.filter((r) => !r.is_delete);
  const targetIds = (process.env.TWITTERAPI_FILTER_RULE_ID || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (targetIds.length > 0) {
    const idSet = new Set(targetIds);
    return activeRules.filter((r) => idSet.has(r.rule_id));
  }

  const targetTag = (process.env.TWITTERAPI_FILTER_RULE_TAG || '').trim();
  if (targetTag) {
    const exact = activeRules.filter((r) => r.tag === targetTag);
    if (exact.length > 0) return exact;
    return activeRules.filter((r) => (r.tag || '').startsWith(targetTag));
  }

  const prefixed = activeRules.filter((r) => (r.tag || '').startsWith(DEFAULT_RULE_TAG_PREFIX));
  return prefixed.length > 0 ? prefixed : activeRules;
}

async function setSingleRuleActive(rule, active) {
  const nextEffect = active ? 1 : 0;
  if (rule.is_effect === nextEffect) {
    return {
      changed: false,
      active,
      rule_id: rule.rule_id,
      tag: rule.tag,
      interval_seconds: rule.interval_seconds,
      run_status: rule.run_status,
    };
  }

  const res = await fetch(`${TWITTERAPI_BASE}/update_rule`, {
    method: 'POST',
    headers: {
      'X-API-Key': getApiKey(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      rule_id: rule.rule_id,
      tag: rule.tag,
      value: rule.value,
      interval_seconds: rule.interval_seconds,
      is_effect: nextEffect,
    }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.msg || data.message || `update_rule failed (${res.status})`);
  }

  return {
    changed: true,
    active,
    rule_id: rule.rule_id,
    tag: rule.tag,
    interval_seconds: rule.interval_seconds,
    run_status: active ? 'running' : 'off',
  };
}

/** Enable or disable all configured tweet_filter rules while preserving queries and intervals. */
export async function setFilterRuleActive(active) {
  const rules = await getFilterRules();
  const targetRules = selectTargetRules(rules);

  if (targetRules.length === 0) {
    throw new Error('No tweet_filter rule found on TwitterAPI.io account');
  }

  const results = await Promise.all(targetRules.map((rule) => setSingleRuleActive(rule, active)));

  return {
    changed: results.some((r) => r.changed),
    active,
    updatedCount: results.filter((r) => r.changed).length,
    rules: results,
  };
}
