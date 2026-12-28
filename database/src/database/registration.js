'use strict';

const REGISTRATION_DISABLED_CODE = 'AUTH_CONFIGURATION_ERROR';

async function withRegistration() {
  const error = new Error(
    'Public registration is disabled until a recoverable cross-database provisioning strategy is approved'
  );

  error.code = REGISTRATION_DISABLED_CODE;

  throw error;
}

module.exports = {
  withRegistration,
  REGISTRATION_DISABLED_CODE,
};
