"use strict";

const { coerceValidDate } = require("../../services/fxRates");
const { projectCustomers } = require("../../services/customerAnalytics");

function getSingleQueryValue(value) {
  return Array.isArray(value) ? value[0] : value;
}

function parseCustomerListOptions(query = {}) {
  return {
    page: parseInt(query.page || 1, 10),
    limit: parseInt(query.limit || 20, 10),
    search: query.search,
    status: query.status || "all",
    state: query.state || "all",
    paying: query.paying,
    trialing: query.trialing,
    atRisk: query.atRisk,
    country: query.country,
    minMrr: query.minMrr,
    maxMrr: query.maxMrr,
    minLtv: query.minLtv,
    maxLtv: query.maxLtv,
    sort: query.sort || "mrr_desc",
    membership: query.membership || "current",
  };
}

async function getEnrichedCustomers(integrationIds, options = {}, prisma) {
  return projectCustomers(
    {
      integrationIds,
      ...options,
    },
    prisma
  );
}

function toValidDateOrNull(value) {
  if (value == null) return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return coerceValidDate(`${value}T00:00:00.000Z`, null);
  }

  return coerceValidDate(value, null);
}

async function loadOwnedCustomer(customerId, userId, prisma) {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    include: {
      integration: {
        select: {
          id: true,
          project: { select: { userId: true } },
        },
      },
    },
  });

  if (!customer || customer.integration.project.userId !== userId) {
    return null;
  }

  return customer;
}

function buildCursorWhere(field, cursor) {
  if (!cursor) return {};
  const parsed = new Date(cursor);
  if (Number.isNaN(parsed.getTime())) return {};
  return { [field]: { lt: parsed } };
}

module.exports = {
  getSingleQueryValue,
  parseCustomerListOptions,
  getEnrichedCustomers,
  toValidDateOrNull,
  loadOwnedCustomer,
  buildCursorWhere,
};
