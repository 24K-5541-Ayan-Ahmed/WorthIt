// Value Score Engine
// Scores subscriptions from 0 to 10 based on how much you use them relative to what you pay.

// How the score is calculated:
//   1. Convert the subscription cost to a daily rate.
//   2. Convert your logged usage to a daily rate (total minutes / days active).
//   3. Determine a "break-even" threshold - how many minutes per day you need to use
//      the service to justify its cost.
//   4. Divide actual usage by the break-even usage to get a raw ratio.
//   5. Run that ratio through a logarithmic curve so extreme usage doesn't dominate.
//   6. Clamp the result to [0, 10] and round to one decimal.
//
// A log curve is used instead of linear scaling because a $1/month service used 10 min/day
// is proportionally a much better deal than a $10/month service used 10 min/day.
// Linear scoring would treat them the same.

const BILLING_DAYS = {
  daily:         1,
  weekly:        7,
  monthly:      30,
  quarterly:    90,
  'semi-annual': 182,
  annual:       365,
};

// Minutes per dollar per day that counts as "decent" value.
// At 2, a $10/month sub (~$0.33/day) needs about 0.67 minutes/day to break even.
const VALUE_FACTOR = 2;

function getBillingDays(cycle) {
  const days = BILLING_DAYS[cycle?.toLowerCase()];
  if (!days) throw new Error(`Unknown billing cycle: ${cycle}`);
  return days;
}

function getCostPerDay(cost, cycle) {
  return cost / getBillingDays(cycle);
}

// How many minutes per day you'd need to log to break even on this subscription.
function getBreakEvenMinutesPerDay(cost, cycle) {
  const cpd = getCostPerDay(cost, cycle);
  const centsPerDay = cpd * 100;
  return centsPerDay * VALUE_FACTOR;
}

/**
 * Score a subscription from 0 to 10.
 * @param {number} totalMinutes  - total lifetime minutes logged
 * @param {number} cost          - recurring cost (e.g. 9.99)
 * @param {string} cycle         - billing cycle string
 * @param {number} ageDays       - days since the subscription started
 */
function getScore(totalMinutes, cost, cycle, ageDays = 30) {
  if (totalMinutes <= 0 || cost <= 0) return 0;

  const effectiveDays   = Math.max(ageDays, 1);
  const actualMinPerDay = totalMinutes / effectiveDays;
  const neededMinPerDay = getBreakEvenMinutesPerDay(cost, cycle);

  if (neededMinPerDay <= 0) return 10;

  const ratio = actualMinPerDay / neededMinPerDay;

  // Log compression: score = 10 * log2(ratio + 1) / log2(11)
  // ratio=0 -> 0, ratio=1 -> ~3.46, ratio=10 -> 10
  const raw = (10 * Math.log2(ratio + 1)) / Math.log2(11);

  return Math.max(0, Math.min(10, Math.round(raw * 10) / 10));
}

// Returns a human-readable label and a CSS class for a given score.
function getVerdict(score) {
  if (score >= 8) return { label: 'Excellent',   cls: 'maxuse'    };
  if (score >= 5) return { label: 'Good Value',  cls: 'normaluse' };
  if (score >= 2) return { label: 'Underused',   cls: 'underused' };
  return               { label: 'Wasted',       cls: 'overdue'   };
}

module.exports = { getScore, getVerdict, getCostPerDay, getBreakEvenMinutesPerDay, getBillingDays };
