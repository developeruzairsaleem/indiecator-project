"use strict";

const { registerCustomerListRoutes } = require("./customer-list");
const { registerCustomerDetailRoutes } = require("./customer-detail");

function registerCustomerRoutes(router, deps) {
  registerCustomerListRoutes(router, deps);
  registerCustomerDetailRoutes(router, deps);
}

module.exports = {
  registerCustomerRoutes,
};
