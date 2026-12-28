'use strict';

const {
  membershipSchema,
} = require('./membership.model');

const {
  sessionSchema,
} = require('./session.model');

const {
  createTenantModelRegistry,
} = require('./tenant-model-registry');

function createTenantAuthModelRegistry() {
  return createTenantModelRegistry({
    modelDefinitions: [
      {
        name: 'Membership',
        schema: membershipSchema,
      },
      {
        name: 'Session',
        schema: sessionSchema,
      },
    ],
  });
}

module.exports = {
  createTenantAuthModelRegistry,
};
