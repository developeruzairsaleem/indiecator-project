"use strict";

const prisma = require("../lib/prisma");
const {
  normalizeCurrency,
  minorToMajor,
  majorToMinor,
} = require("./currency");

const ECB_SOURCE = "ECB_EXR";
const ECB_BASE_CURRENCY = "EUR";
const ECB_LOOKBACK_DAYS = 10;

function isValidDate(value) {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function coerceValidDate(value, fallback = null) {
  if (value == null) {
    return fallback;
  }

  const candidate = value instanceof Date ? new Date(value) : new Date(value);
  if (!isValidDate(candidate)) {
    return fallback;
  }

  return candidate;
}

function getUtcStartOfDay(date) {
  const value = coerceValidDate(date);
  if (!value) {
    return new Date(NaN);
  }
  value.setUTCHours(0, 0, 0, 0);
  return value;
}

function formatDateOnly(date) {
  return getUtcStartOfDay(date).toISOString().split("T")[0];
}

function shiftUtcDate(date, days) {
  const value = getUtcStartOfDay(date);
  value.setUTCDate(value.getUTCDate() + days);
  return value;
}

function rangeIncludesWeekday(startDate, endDate) {
  const cursor = getUtcStartOfDay(startDate);
  const end = getUtcStartOfDay(endDate);

  while (cursor <= end) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      return true;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return false;
}

async function fetchEcbSeries(currency, startDate, endDate) {
  const normalized = normalizeCurrency(currency);

  if (!rangeIncludesWeekday(startDate, endDate)) {
    return { supported: true, rows: [] };
  }

  const url =
    `https://data-api.ecb.europa.eu/service/data/EXR/` +
    `D.${normalized}.${ECB_BASE_CURRENCY}.SP00.A` +
    `?startPeriod=${formatDateOnly(startDate)}` +
    `&endPeriod=${formatDateOnly(endDate)}` +
    `&format=jsondata`;

  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
    },
  });

  if (response.status === 204) {
    console.warn(
      `[FX] ECB returned 204 for ${normalized} ${formatDateOnly(startDate)}..${formatDateOnly(endDate)}`
    );
    return { supported: true, rows: [] };
  }

  if (response.status === 404 || response.status === 400) {
    return { supported: false, rows: [] };
  }

  const body = await response.text().catch(() => "");

  if (!response.ok) {
    throw new Error(
      `[FX] ECB request failed for ${normalized}: ${response.status} ${body.slice(
        0,
        200
      )}`
    );
  }

  if (!body.trim()) {
    return { supported: true, rows: [] };
  }

  let payload = null;
  try {
    payload = JSON.parse(body);
  } catch (error) {
    console.warn(
      `[FX] ECB returned invalid JSON for ${normalized} ${formatDateOnly(startDate)}..${formatDateOnly(endDate)}: ${error.message}`
    );
    return { supported: true, rows: [] };
  }

  const observationValues =
    payload?.structure?.dimensions?.observation?.[0]?.values || [];
  const series = payload?.dataSets?.[0]?.series || {};
  const seriesKeys = Object.keys(series);
  if (seriesKeys.length === 0) {
    return { supported: true, rows: [] };
  }

  const observations = series[seriesKeys[0]]?.observations || {};
  const rows = [];

  for (const [index, tuple] of Object.entries(observations)) {
    const observation = Array.isArray(tuple) ? tuple[0] : null;
    const dateValue = observationValues[Number(index)]?.id || null;
    if (!dateValue || typeof observation !== "number") continue;

    rows.push({
      date: getUtcStartOfDay(dateValue),
      quoteCurrency: normalized,
      rate: observation.toString(),
      source: ECB_SOURCE,
      publishedAt: payload?.header?.prepared
        ? new Date(payload.header.prepared)
        : null,
    });
  }

  return { supported: true, rows };
}

async function ensureFxRates(
  quoteCurrencies,
  startDate,
  endDate,
  dbClient = prisma
) {
  const normalizedCurrencies = [...new Set(
    (quoteCurrencies || [])
      .map((currency) => normalizeCurrency(currency))
      .filter((currency) => currency && currency !== ECB_BASE_CURRENCY)
  )];

  if (!normalizedCurrencies.length) {
    return { unsupportedCurrencies: [] };
  }

  const fetchStart = shiftUtcDate(startDate, -ECB_LOOKBACK_DAYS);
  const fetchEnd = getUtcStartOfDay(endDate);
  const unsupportedCurrencies = [];

  for (const currency of normalizedCurrencies) {
    const existingRange = await dbClient.fxRateDaily.aggregate({
      where: {
        quoteCurrency: currency,
        source: ECB_SOURCE,
        date: {
          gte: fetchStart,
          lte: fetchEnd,
        },
      },
      _min: { date: true },
      _max: { date: true },
    });

    const earliestExisting = existingRange?._min?.date
      ? getUtcStartOfDay(existingRange._min.date)
      : null;
    const latestExisting = existingRange?._max?.date
      ? getUtcStartOfDay(existingRange._max.date)
      : null;

    const fetchWindows = [];

    if (!earliestExisting || earliestExisting > fetchStart) {
      const missingEnd = earliestExisting
        ? shiftUtcDate(earliestExisting, -1)
        : fetchEnd;
      if (fetchStart <= missingEnd) {
        fetchWindows.push({ start: fetchStart, end: missingEnd });
      }
    }

    if (!latestExisting || latestExisting < fetchEnd) {
      const missingStart = latestExisting
        ? shiftUtcDate(latestExisting, 1)
        : fetchStart;
      if (missingStart <= fetchEnd) {
        fetchWindows.push({ start: missingStart, end: fetchEnd });
      }
    }

    for (const window of fetchWindows) {
      const result = await fetchEcbSeries(currency, window.start, window.end);
      if (!result.supported) {
        unsupportedCurrencies.push(currency);
        break;
      }

      for (const row of result.rows) {
        await dbClient.fxRateDaily.upsert({
          where: {
            date_quoteCurrency_source: {
              date: row.date,
              quoteCurrency: row.quoteCurrency,
              source: row.source,
            },
          },
          update: {
            rate: row.rate,
            publishedAt: row.publishedAt,
          },
          create: row,
        });
      }
    }
  }

  return { unsupportedCurrencies: [...new Set(unsupportedCurrencies)] };
}

async function loadFxRateIndex(
  quoteCurrencies,
  startDate,
  endDate,
  dbClient = prisma
) {
  const validStartDate = coerceValidDate(startDate, new Date());
  const validEndDate = coerceValidDate(endDate, validStartDate);
  const normalizedStartDate =
    validStartDate <= validEndDate ? validStartDate : validEndDate;
  const normalizedEndDate =
    validEndDate >= validStartDate ? validEndDate : validStartDate;

  const normalizedCurrencies = [...new Set(
    (quoteCurrencies || [])
      .map((currency) => normalizeCurrency(currency))
      .filter(Boolean)
  )];

  const { unsupportedCurrencies } = await ensureFxRates(
    normalizedCurrencies,
    normalizedStartDate,
    normalizedEndDate,
    dbClient
  );

  const rows = await dbClient.fxRateDaily.findMany({
    where: {
      source: ECB_SOURCE,
      quoteCurrency: {
        in: normalizedCurrencies.filter((currency) => currency !== ECB_BASE_CURRENCY),
      },
      date: {
        gte: shiftUtcDate(normalizedStartDate, -ECB_LOOKBACK_DAYS),
        lte: getUtcStartOfDay(normalizedEndDate),
      },
    },
    orderBy: [{ quoteCurrency: "asc" }, { date: "asc" }],
  });

  const index = new Map();
  for (const row of rows) {
    const currency = normalizeCurrency(row.quoteCurrency);
    if (!index.has(currency)) {
      index.set(currency, []);
    }
    index.get(currency).push({
      date: getUtcStartOfDay(row.date),
      rate: Number(row.rate),
    });
  }

  return { index, unsupportedCurrencies };
}

function resolveRateOnOrBefore(index, currency, date) {
  const normalized = normalizeCurrency(currency);
  if (normalized === ECB_BASE_CURRENCY) {
    return 1;
  }

  const series = index.get(normalized);
  if (!series?.length) return null;

  const targetTime = getUtcStartOfDay(date).getTime();
  let resolved = null;
  for (const row of series) {
    if (row.date.getTime() <= targetTime) {
      resolved = row.rate;
    } else {
      break;
    }
  }

  return resolved;
}

function convertMinorUnitsWithIndex(
  amount,
  sourceCurrency,
  targetCurrency,
  date,
  fxIndex
) {
  const normalizedSource = normalizeCurrency(sourceCurrency);
  const normalizedTarget = normalizeCurrency(targetCurrency);

  if (normalizedSource === normalizedTarget) {
    return {
      amount: Number(amount || 0),
      rate: 1,
      missing: false,
      sourceCurrency: normalizedSource,
      targetCurrency: normalizedTarget,
    };
  }

  const eurToSource = resolveRateOnOrBefore(fxIndex, normalizedSource, date);
  const eurToTarget = resolveRateOnOrBefore(fxIndex, normalizedTarget, date);

  if (!eurToSource || !eurToTarget) {
    return {
      amount: Number(amount || 0),
      rate: null,
      missing: true,
      sourceCurrency: normalizedSource,
      targetCurrency: normalizedTarget,
    };
  }

  const sourceMajor = minorToMajor(amount, normalizedSource);
  const eurMajor = sourceMajor / eurToSource;
  const targetMajor = eurMajor * eurToTarget;

  return {
    amount: majorToMinor(targetMajor, normalizedTarget),
    rate: eurToTarget / eurToSource,
    missing: false,
    sourceCurrency: normalizedSource,
    targetCurrency: normalizedTarget,
  };
}

module.exports = {
  ECB_BASE_CURRENCY,
  ECB_SOURCE,
  ensureFxRates,
  loadFxRateIndex,
  convertMinorUnitsWithIndex,
  resolveRateOnOrBefore,
  getUtcStartOfDay,
  coerceValidDate,
};
