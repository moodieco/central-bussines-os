export type PaymentMethod =
  | "MONTHLY_FIXED"
  | "DAILY_RATE"
  | "PER_SESSION"
  | "HOURLY"
  | "PER_MINUTE"
  | "PER_UNIT";

export type OvertimeRateType = "PER_HOUR" | "PER_MINUTE";
export type OvertimeRounding = "NONE" | "NEAREST_5" | "FLOOR_15" | "CEIL_15";
export type BonusCalculationMethod =
  | "HIGHEST_TIER"
  | "PROGRESSIVE_TIER"
  | "FIXED_BONUS"
  | "CUSTOM_RULE";
export type ThresholdOperator = "GTE" | "GT" | "RANGE";

export interface SalaryConfigInput {
  payment_method: PaymentMethod;
  base_amount: number;
  overtime_eligible: boolean;
  overtime_rate_type: OvertimeRateType;
  overtime_rate: number;
  overtime_min_minutes: number;
  overtime_rounding: OvertimeRounding;
  default_allowance: number;
  default_deduction: number;
}

export interface BonusTierInput {
  sort_order: number;
  threshold_min: number;
  threshold_max: number | null;
  bonus_amount: number;
  label?: string | null;
}

export interface BonusSchemeInput {
  id: string;
  name: string;
  bonus_category: string;
  performance_indicator:
    | "SALES_AMOUNT"
    | "UNITS_SOLD"
    | "SESSION_COUNT"
    | "OVERTIME_MINUTES"
    | "CUSTOM_METRIC";
  calculation_method: BonusCalculationMethod;
  threshold_operator: ThresholdOperator;
  tiers: BonusTierInput[];
}

export interface WorkSessionInput {
  session_date: string;
  session_code: string;
  start_time?: string | null;
  end_time?: string | null;
  sales_amount: number;
  units_sold: number;
  overtime_minutes: number;
  verification_status: "PENDING" | "VERIFIED" | "REJECTED";
}

export function applyOvertimeRounding(
  minutes: number,
  rounding: OvertimeRounding
): number {
  if (minutes <= 0) return 0;
  switch (rounding) {
    case "NEAREST_5":
      return Math.round(minutes / 5) * 5;
    case "FLOOR_15":
      return Math.floor(minutes / 15) * 15;
    case "CEIL_15":
      return Math.ceil(minutes / 15) * 15;
    default:
      return minutes;
  }
}

export function calculateOvertimePay(
  totalMinutes: number,
  config: Pick<
    SalaryConfigInput,
    | "overtime_eligible"
    | "overtime_rate_type"
    | "overtime_rate"
    | "overtime_min_minutes"
    | "overtime_rounding"
  >
): { billableMinutes: number; amount: number } {
  if (!config.overtime_eligible || totalMinutes <= 0) {
    return { billableMinutes: 0, amount: 0 };
  }
  if (totalMinutes < config.overtime_min_minutes) {
    return { billableMinutes: 0, amount: 0 };
  }
  const rounded = applyOvertimeRounding(totalMinutes, config.overtime_rounding);
  const perMinuteRate =
    config.overtime_rate_type === "PER_HOUR"
      ? config.overtime_rate / 60
      : config.overtime_rate;
  const amount = Math.round(rounded * perMinuteRate * 100) / 100;
  return { billableMinutes: rounded, amount };
}

export function validateBonusTiers(
  tiers: BonusTierInput[],
  operator: ThresholdOperator
): { valid: boolean; error?: string } {
  if (tiers.length === 0) {
    return { valid: false, error: "Minimal harus ada 1 baris threshold bonus." };
  }
  const sorted = [...tiers].sort((a, b) => a.threshold_min - b.threshold_min);
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur.threshold_min < 0 || cur.bonus_amount < 0) {
      return { valid: false, error: "Threshold dan nominal bonus tidak boleh negatif." };
    }
    if (operator === "RANGE" && cur.threshold_max !== null && cur.threshold_max < cur.threshold_min) {
      return { valid: false, error: `Range tidak valid pada tier ${i + 1}: max < min.` };
    }
    if (i > 0) {
      const prev = sorted[i - 1];
      if (cur.threshold_min === prev.threshold_min) {
        return {
          valid: false,
          error: `Threshold duplikat (${cur.threshold_min}) dapat menimbulkan ambiguitas.`,
        };
      }
      if (operator === "RANGE" && prev.threshold_max !== null && cur.threshold_min <= prev.threshold_max) {
        return {
          valid: false,
          error: `Rentang tier ${i} dan ${i + 1} saling bertabrakan (${cur.threshold_min} <= ${prev.threshold_max}).`,
        };
      }
    }
  }
  return { valid: true };
}

function matchesThreshold(
  metric: number,
  tier: BonusTierInput,
  operator: ThresholdOperator
): boolean {
  if (operator === "GT") return metric > tier.threshold_min;
  if (operator === "RANGE") {
    const maxOk = tier.threshold_max === null ? true : metric <= tier.threshold_max;
    return metric >= tier.threshold_min && maxOk;
  }
  return metric >= tier.threshold_min;
}

export function evaluateBonusScheme(
  metricValue: number,
  scheme: BonusSchemeInput
): { bonusAmount: number; matchedTierLabel: string | null } {
  const sorted = [...scheme.tiers].sort((a, b) => a.threshold_min - b.threshold_min);
  if (sorted.length === 0) return { bonusAmount: 0, matchedTierLabel: null };

  if (scheme.calculation_method === "FIXED_BONUS") {
    const first = sorted[0];
    if (matchesThreshold(metricValue, first, scheme.threshold_operator)) {
      return {
        bonusAmount: first.bonus_amount,
        matchedTierLabel: first.label ?? `>= ${first.threshold_min}`,
      };
    }
    return { bonusAmount: 0, matchedTierLabel: null };
  }

  if (scheme.calculation_method === "PROGRESSIVE_TIER") {
    let total = 0;
    const labels: string[] = [];
    for (const tier of sorted) {
      if (matchesThreshold(metricValue, tier, scheme.threshold_operator)) {
        total += tier.bonus_amount;
        labels.push(tier.label ?? `${tier.threshold_min}`);
      }
    }
    return {
      bonusAmount: total,
      matchedTierLabel: labels.length > 0 ? labels.join(" + ") : null,
    };
  }

  // HIGHEST_TIER or CUSTOM_RULE
  let best: BonusTierInput | null = null;
  for (const tier of sorted) {
    if (matchesThreshold(metricValue, tier, scheme.threshold_operator)) {
      best = tier;
    }
  }
  return {
    bonusAmount: best ? best.bonus_amount : 0,
    matchedTierLabel: best ? best.label ?? `${best.threshold_min}` : null,
  };
}

function computeSessionDurationMinutes(s: WorkSessionInput): number {
  if (!s.start_time || !s.end_time) return 0;
  const [sh, sm] = s.start_time.split(":").map(Number);
  const [eh, em] = s.end_time.split(":").map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 0;
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff : 0;
}

export function calculateEmployeePayroll(params: {
  salaryConfig: SalaryConfigInput;
  sessions: WorkSessionInput[];
  bonusSchemes: BonusSchemeInput[];
  adjustmentPay?: number;
}) {
  const { salaryConfig, sessions, bonusSchemes, adjustmentPay = 0 } = params;
  const warnings: string[] = [];

  const pendingCount = sessions.filter((s) => s.verification_status === "PENDING").length;
  if (pendingCount > 0) {
    warnings.push(`${pendingCount} sesi kerja belum diverifikasi (PENDING).`);
  }

  const validSessions = sessions.filter((s) => s.verification_status !== "REJECTED");
  const sessionCount = validSessions.length;
  const uniqueDays = new Set(validSessions.map((s) => s.session_date)).size;
  const totalSalesAmount = validSessions.reduce((s, r) => s + Number(r.sales_amount || 0), 0);
  const totalUnitsSold = validSessions.reduce((s, r) => s + Number(r.units_sold || 0), 0);
  const totalOvertimeMinutes = validSessions.reduce((s, r) => s + Number(r.overtime_minutes || 0), 0);
  const totalWorkMinutes = validSessions.reduce((s, r) => s + computeSessionDurationMinutes(r), 0);

  let basePay = 0;
  let sessionPay = 0;

  switch (salaryConfig.payment_method) {
    case "MONTHLY_FIXED":
      basePay = salaryConfig.base_amount;
      break;
    case "DAILY_RATE":
      basePay = uniqueDays * salaryConfig.base_amount;
      break;
    case "PER_SESSION":
      sessionPay = sessionCount * salaryConfig.base_amount;
      break;
    case "HOURLY":
      sessionPay = Math.round((totalWorkMinutes / 60) * salaryConfig.base_amount * 100) / 100;
      break;
    case "PER_MINUTE":
      sessionPay = Math.round(totalWorkMinutes * salaryConfig.base_amount * 100) / 100;
      break;
    case "PER_UNIT":
      sessionPay = Math.round(totalUnitsSold * salaryConfig.base_amount * 100) / 100;
      break;
  }

  const ot = calculateOvertimePay(totalOvertimeMinutes, salaryConfig);

  const bonusBreakdown = bonusSchemes.map((scheme) => {
    let metric = 0;
    if (scheme.performance_indicator === "SALES_AMOUNT") metric = totalSalesAmount;
    else if (scheme.performance_indicator === "UNITS_SOLD") metric = totalUnitsSold;
    else if (scheme.performance_indicator === "SESSION_COUNT") metric = sessionCount;
    else if (scheme.performance_indicator === "OVERTIME_MINUTES") metric = totalOvertimeMinutes;
    else metric = totalUnitsSold;

    const evalRes = evaluateBonusScheme(metric, scheme);
    return {
      scheme_id: scheme.id,
      scheme_name: scheme.name,
      category: scheme.bonus_category,
      indicator: scheme.performance_indicator,
      metric_value: metric,
      matched_tier: evalRes.matchedTierLabel,
      bonus_amount: evalRes.bonusAmount,
    };
  });

  const bonusPay = bonusBreakdown.reduce((s, b) => s + b.bonus_amount, 0);
  const allowancePay = salaryConfig.default_allowance;
  const deductionAmount = salaryConfig.default_deduction;

  const grossPay = basePay + sessionPay + ot.amount + bonusPay + allowancePay + adjustmentPay;
  const netPay = Math.max(0, grossPay - deductionAmount);

  return {
    base_pay: basePay,
    session_pay: sessionPay,
    overtime_pay: ot.amount,
    billable_overtime_minutes: ot.billableMinutes,
    bonus_pay: bonusPay,
    bonus_breakdown: bonusBreakdown,
    allowance_pay: allowancePay,
    adjustment_pay: adjustmentPay,
    gross_pay: grossPay,
    deduction_amount: deductionAmount,
    net_pay: netPay,
    performance_snapshot: {
      session_count: sessionCount,
      unique_days: uniqueDays,
      total_sales_amount: totalSalesAmount,
      total_units_sold: totalUnitsSold,
      total_work_minutes: totalWorkMinutes,
      total_overtime_minutes: totalOvertimeMinutes,
    },
    warnings,
  };
}
